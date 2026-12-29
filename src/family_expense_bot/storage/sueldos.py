"""El plan de cada persona: nombre, sueldo, pagos recibidos y reparto.

Como en `repository.py`, acá no se decide nada: qué mes toca y si un reparto suma
100 lo resuelve `dashboard/plan.py`. Nada se borra: guardar de nuevo para el mismo
mes anula lo anterior y deja la historia.
"""

import json
from collections.abc import Mapping, Sequence
from datetime import UTC, date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict
from sqlalchemy import ColumnElement, Engine, func, select
from sqlalchemy.orm import Session

from family_expense_bot.storage.dinero import a_centavos, a_decimal
from family_expense_bot.storage.models import DePersona, Perfil, Reparto, Sueldo, SueldoRecibido
from family_expense_bot.storage.repository import _sesiones


class SueldoFijo(BaseModel):
    """Lo que le pagan al mes y en qué días."""

    model_config = ConfigDict(frozen=True)

    monto: Decimal
    dias: tuple[int, ...]


class Recibido(BaseModel):
    """Un pago confirmado: el `pago` de `pagos` del mes `mes` (su día 1)."""

    model_config = ConfigDict(frozen=True)

    mes: date
    pago: int
    pagos: int
    fecha: date
    monto: Decimal


class RepositorioSueldos:
    def __init__(self, engine: Engine) -> None:
        self._sesion, self._escritura = _sesiones(engine)

    def nombre(self, persona: str) -> str | None:
        with self._sesion() as sesion:
            return sesion.scalar(
                select(Perfil.nombre).where(Perfil.persona == persona, Perfil.anulado_en.is_(None))
            )

    def guardar_nombre(self, persona: str, nombre: str) -> None:
        with self._escritura.begin() as sesion:
            _anular(sesion, Perfil, Perfil.persona == persona)
            sesion.add(Perfil(persona=persona, nombre=nombre))

    def sueldo(self, persona: str, mes: date) -> SueldoFijo | None:
        """El que vale en `mes`: el último puesto para ese mes o uno anterior."""
        with self._sesion() as sesion:
            fila = sesion.scalar(
                select(Sueldo)
                .where(
                    Sueldo.persona == persona,
                    Sueldo.desde_mes <= mes,
                    Sueldo.anulado_en.is_(None),
                )
                .order_by(Sueldo.desde_mes.desc())
                .limit(1)
            )
            if fila is None:
                return None
            dias = (fila.dia_1,) if fila.dia_2 is None else (fila.dia_1, fila.dia_2)
            return SueldoFijo(monto=a_decimal(fila.monto_centavos), dias=dias)

    def configurado_desde(self, persona: str) -> date | None:
        """Cuándo puso su sueldo por primera vez, aunque después lo cambiara."""
        with self._sesion() as sesion:
            return sesion.scalar(
                select(func.min(Sueldo.configurado_el)).where(Sueldo.persona == persona)
            )

    def recibidos(self, persona: str, mes: date) -> Sequence[Recibido]:
        with self._sesion() as sesion:
            filas = sesion.scalars(
                select(SueldoRecibido)
                .where(
                    SueldoRecibido.persona == persona,
                    SueldoRecibido.mes == mes,
                    SueldoRecibido.anulado_en.is_(None),
                )
                .order_by(SueldoRecibido.pago)
            )
            return [
                Recibido(
                    mes=f.mes,
                    pago=f.pago,
                    pagos=f.pagos,
                    fecha=f.fecha,
                    monto=a_decimal(f.monto_centavos),
                )
                for f in filas
            ]

    def reparto(self, persona: str, mes: date) -> dict[str, int] | None:
        with self._sesion() as sesion:
            crudo = sesion.scalar(
                select(Reparto.porcentajes)
                .where(
                    Reparto.persona == persona,
                    Reparto.desde_mes <= mes,
                    Reparto.anulado_en.is_(None),
                )
                .order_by(Reparto.desde_mes.desc())
                .limit(1)
            )
            return None if crudo is None else dict(json.loads(crudo))

    def guardar_plan(
        self,
        persona: str,
        mes: date,
        hoy: date,
        sueldo: SueldoFijo | None = None,
        porcentajes: Mapping[str, int] | None = None,
        recibido: Recibido | None = None,
    ) -> None:
        """Lo que cambió, todo o nada. `None` deja esa parte como estaba."""
        with self._escritura.begin() as sesion:
            if sueldo is not None:
                _anular(sesion, Sueldo, Sueldo.persona == persona, Sueldo.desde_mes == mes)
                sesion.add(
                    Sueldo(
                        persona=persona,
                        monto_centavos=a_centavos(sueldo.monto),
                        dia_1=sueldo.dias[0],
                        dia_2=sueldo.dias[1] if len(sueldo.dias) > 1 else None,
                        desde_mes=mes,
                        configurado_el=hoy,
                    )
                )
            if porcentajes is not None:
                _anular(sesion, Reparto, Reparto.persona == persona, Reparto.desde_mes == mes)
                sesion.add(
                    Reparto(
                        persona=persona, porcentajes=json.dumps(dict(porcentajes)), desde_mes=mes
                    )
                )
            if recibido is not None:
                _anular(
                    sesion,
                    SueldoRecibido,
                    SueldoRecibido.persona == persona,
                    SueldoRecibido.mes == recibido.mes,
                    SueldoRecibido.pago == recibido.pago,
                    SueldoRecibido.pagos == recibido.pagos,
                )
                sesion.add(
                    SueldoRecibido(
                        persona=persona,
                        mes=recibido.mes,
                        pago=recibido.pago,
                        pagos=recibido.pagos,
                        fecha=recibido.fecha,
                        monto_centavos=a_centavos(recibido.monto),
                    )
                )


def _anular(sesion: Session, tabla: type[DePersona], *de: ColumnElement[bool]) -> None:
    ahora = datetime.now(UTC)
    for fila in sesion.scalars(select(tabla).where(*de, tabla.anulado_en.is_(None))):
        fila.anulado_en = ahora
        fila.motivo_anulacion = "reemplazado desde la Mini App"
    # Antes de agregar la nueva: el índice único solo admite una vigente.
    sesion.flush()
