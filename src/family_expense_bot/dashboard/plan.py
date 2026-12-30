"""El plan de un mes: cuánto entra y cómo se reparte. Lo usan igual el bot y la app.

Tres reglas:

- **Lo que puso la persona manda.** Sin nada en la base valen INGRESOS_MENSUALES
  de `.env` y los porcentajes de `config/categories.yaml`: el presupuesto de siempre.
- **Un cambio vale desde el mes que se reparte** y no toca los anteriores.
- **El sueldo que llega desde el día 25 es para el mes siguiente.** Con dos pagos,
  los de un mes se suman: el del 30 de diciembre y el del 15 de enero son enero.
"""

import calendar
import logging
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from family_expense_bot.extraction.categorias import Taxonomia
from family_expense_bot.storage.dinero import a_centavos, a_decimal
from family_expense_bot.storage.sueldos import Recibido, RepositorioSueldos, SueldoFijo

log = logging.getLogger(__name__)

DIA_DE_CORTE = 25
"""Desde este día, lo que llega y lo que se cambia es para el mes siguiente."""

PASO = 5
LARGO_NOMBRE = 40


class PlanInvalido(ValueError):
    """Algo del plan no cuadra. El mensaje es lo que ve la persona."""


class PlanCambio(PlanInvalido):
    """Lo que la persona vio ya no es lo que se guardaría (cambió el día o el pago)."""


@dataclass(frozen=True)
class Pago:
    """Un día de pago de un mes, haya llegado o no."""

    mes: date
    """El día 1 del mes para el que es."""
    pago: int
    pagos: int
    fecha: date
    monto: Decimal
    """Lo que llegó, o lo esperado si todavía no se confirma."""
    confirmado: bool


@dataclass(frozen=True)
class PlanDelMes:
    fijo: Decimal
    """El sueldo de ese mes, sin ingresos extra."""
    porcentajes: Mapping[str, int]
    dias: tuple[int, ...] = ()
    """Vacío si el sueldo sale de `.env`: ahí no hay día de pago."""
    pagos: tuple[Pago, ...] = ()


def primero(dia: date) -> date:
    return dia.replace(day=1)


def siguiente(mes: date) -> date:
    return date(mes.year + mes.month // 12, mes.month % 12 + 1, 1)


def _anterior(mes: date) -> date:
    return date(mes.year - (mes.month == 1), (mes.month - 2) % 12 + 1, 1)


def fecha_de_pago(dia: int, para: date) -> date:
    """Qué día cae el pago del `dia` que es para el mes `para`. Febrero usa su último día."""
    cuando = _anterior(para) if dia >= DIA_DE_CORTE else para
    return cuando.replace(day=min(dia, calendar.monthrange(cuando.year, cuando.month)[1]))


class Planes:
    def __init__(
        self,
        taxonomia: Taxonomia,
        respaldo: Mapping[str, Decimal],
        sueldos: RepositorioSueldos | None = None,
    ) -> None:
        self._taxonomia = taxonomia
        self._respaldo = respaldo
        self._sueldos = sueldos

    def del_mes(self, persona: str, dia: date) -> PlanDelMes | None:
        """El plan del mes de `dia`. None si no se sabe cuánto gana la persona."""
        mes = primero(dia)
        porcentajes = self.porcentajes(persona, mes)
        sueldo = self._sueldos.sueldo(persona, mes) if self._sueldos else None
        if self._sueldos is None or sueldo is None:
            fijo = self._respaldo.get(persona)
            return None if fijo is None else PlanDelMes(fijo, porcentajes)
        pagos = _pagos(sueldo, mes, self._sueldos.recibidos(persona, mes))
        return PlanDelMes(
            sum((p.monto for p in pagos), Decimal(0)), porcentajes, sueldo.dias, pagos
        )

    def porcentajes(self, persona: str, mes: date) -> Mapping[str, int]:
        de_siempre = {b.nombre: b.porcentaje for b in self._taxonomia.bolsillos}
        propio = self._sueldos.reparto(persona, mes) if self._sueldos else None
        if propio is None:
            return de_siempre
        if propio.keys() != de_siempre.keys():
            log.warning("Un reparto guardado no tiene los bolsillos del yaml: uso los del yaml")
            return de_siempre
        return propio

    def sueldo(self, persona: str, mes: date) -> SueldoFijo | None:
        """El puesto en la app, sin mirar `.env`."""
        return self._sueldos.sueldo(persona, mes) if self._sueldos else None

    def mes_a_repartir(self, persona: str, hoy: date) -> date:
        """El mes que cambia si la persona guarda algo hoy.

        Desde el día 25 es el siguiente, salvo que el mes en curso no tenga sueldo:
        quien lo pone por primera vez un 28 quiere ver su mes, no esperar al otro.
        """
        if hoy.day >= DIA_DE_CORTE and self.del_mes(persona, hoy) is not None:
            return siguiente(primero(hoy))
        return primero(hoy)

    def pagos(self, persona: str, hoy: date) -> list[Pago]:
        """Los que ya llegaron o debieron llegar, para este mes o el siguiente.

        No los de meses cerrados, que no se cambian, ni los de antes de poner el sueldo.
        """
        desde = self._sueldos.configurado_desde(persona) if self._sueldos else None
        if desde is None:
            return []
        actual = primero(hoy)
        planes = (self.del_mes(persona, mes) for mes in (actual, siguiente(actual)))
        return sorted(
            (p for plan in planes if plan for p in plan.pagos if desde <= p.fecha <= hoy),
            key=lambda p: p.fecha,
        )

    def pendiente(self, persona: str, hoy: date) -> Pago | None:
        """El primer pago que ya debió llegar y nadie confirmó."""
        return next((p for p in self.pagos(persona, hoy) if not p.confirmado), None)

    def guardar(
        self,
        persona: str,
        hoy: date,
        mes: date,
        porcentajes: Mapping[str, int],
        sueldo: SueldoFijo | None = None,
        recibido: tuple[int, int, Decimal] | None = None,
    ) -> PlanDelMes:
        """Guarda lo que la persona confirmó, todo o nada. `mes` es el que vio en pantalla.

        `recibido` es (pago, pagos, monto): confirma ese pago, o corrige uno ya confirmado.
        """
        assert self._sueldos is not None, "Sin repositorio no hay dónde guardar el plan"
        self._revisar_reparto(porcentajes)
        if recibido is not None and sueldo is not None:
            raise PlanInvalido("Primero guarda tu sueldo, y después confirma el pago")

        confirmado: Recibido | None = None
        if recibido is None:
            if mes != self.mes_a_repartir(persona, hoy):
                raise PlanCambio("Cambió el día y con él el mes. Vuelve a abrir Mi sueldo.")
        else:
            numero, de, monto = recibido
            pago = next(
                (
                    p
                    for p in self.pagos(persona, hoy)
                    if (p.mes, p.pago, p.pagos) == (mes, numero, de)
                ),
                None,
            )
            if pago is None:
                raise PlanCambio("Ese pago ya no está. Vuelve a abrir Mi sueldo.")
            confirmado = Recibido(mes=mes, pago=numero, pagos=de, fecha=pago.fecha, monto=monto)

        if sueldo is None and recibido is None and self.del_mes(persona, mes) is None:
            raise PlanInvalido("Primero pon cuánto te pagan")
        iguales = dict(self.porcentajes(persona, mes)) == dict(porcentajes)
        self._sueldos.guardar_plan(
            persona,
            mes,
            hoy,
            sueldo=None if sueldo == self._sueldos.sueldo(persona, mes) else sueldo,
            porcentajes=None if iguales else porcentajes,
            recibido=confirmado,
        )
        plan = self.del_mes(persona, mes)
        assert plan is not None
        return plan

    def _revisar_reparto(self, porcentajes: Mapping[str, int]) -> None:
        if porcentajes.keys() != {b.nombre for b in self._taxonomia.bolsillos}:
            raise PlanInvalido("El reparto tiene que decir cuánto va a cada bolsillo")
        if any(p < 0 or p > 100 or p % PASO for p in porcentajes.values()):
            raise PlanInvalido(f"Cada parte va de 0 a 100, de {PASO} en {PASO}")
        if (suma := sum(porcentajes.values())) != 100:
            raise PlanInvalido(f"El reparto tiene que sumar 100%, y suma {suma}%")


def leer_dias(dias: list[int]) -> tuple[int, ...]:
    ordenados = tuple(sorted(set(dias)))
    if len(ordenados) != len(dias) or len(ordenados) not in (1, 2):
        raise PlanInvalido("Elige uno o dos días de pago")
    if ordenados[0] < 1 or ordenados[-1] > 31:
        raise PlanInvalido("Los días de pago van del 1 al 31")
    return ordenados


def leer_nombre(crudo: str) -> str:
    nombre = re.sub(r"\s+", " ", crudo).strip()
    if not nombre or not nombre.isprintable():
        raise PlanInvalido("Escribe cómo quieres que te llame")
    if len(nombre) > LARGO_NOMBRE:
        raise PlanInvalido(f"El nombre va hasta {LARGO_NOMBRE} letras")
    return nombre


def _pagos(sueldo: SueldoFijo, mes: date, recibidos: Sequence[Recibido]) -> tuple[Pago, ...]:
    """Los pagos del mes. Con dos, cada uno trae la mitad, y el centavo que sobra, el primero."""
    pagos = len(sueldo.dias)
    parte, sobra = divmod(a_centavos(sueldo.monto), pagos)
    llego = {r.pago: r for r in recibidos if r.pagos == pagos}
    return tuple(
        Pago(
            mes=mes,
            pago=n,
            pagos=pagos,
            fecha=fecha_de_pago(dia, mes),
            monto=llego[n].monto if n in llego else a_decimal(parte + (n <= sobra)),
            confirmado=n in llego,
        )
        for n, dia in enumerate(sueldo.dias, start=1)
    )
