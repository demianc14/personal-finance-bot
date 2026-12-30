"""HTTP de la Mini App. Sin lógica de negocio: igual que `bot/handlers.py`, solo I/O.

Cada ruta valida quién llama (firma de Telegram + allowlist) y delega en las
mismas funciones que usa el bot: `resumen_presupuesto`, `evaluar_gasto` y
`RepositorioGastos.guardar`. Lo único propio de la app es el formulario, que
vive en `extraction/formulario.py` y se testea sin levantar esto.

El LLM entra en una sola ruta, `/api/gastos/leer`: lee un texto con el mismo
`extraer` del chat y devuelve una propuesta. No guarda el gasto; lo que se guarda
pasa después por el formulario y por el sí de la persona.

Editar y borrar solo tocan gastos que registró quien abre la app y que son
suyos: un gasto de la etapa familiar atribuido a otra persona no aparece.
Editar es anular y guardar otro (`RepositorioGastos.reemplazar`), así que el
historial de qué cambió queda en la base.

Los ingresos extra siguen las mismas reglas (revisar, "Sí, guardar", editar,
borrar) y se suman al sueldo del mes en el presupuesto.

El sueldo, los días de pago y el reparto se leen y se guardan en `/api/plan`. Qué
mes cambia y qué pago toca lo decide `dashboard/plan.py`, no estas rutas.

Los montos viajan como texto con dos decimales, nunca como float.

Los archivos de `/static` son código de la página, sin datos de nadie: por eso se
sirven sin identidad (un `<link>` o un `import` no pueden mandar el initData).
"""

import calendar
import logging
from collections.abc import Callable, Mapping
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import UTC, date, datetime
from decimal import Decimal
from importlib.resources import files
from pathlib import PurePosixPath
from types import MappingProxyType
from typing import Annotated, Any, Literal, NamedTuple

from fastapi import BackgroundTasks, Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from pydantic import BaseModel, ConfigDict

from family_expense_bot.app.auth import InitDataInvalido, validar_init_data
from family_expense_bot.app.lecturas import Lectura, Lecturas
from family_expense_bot.bot import mensajes
from family_expense_bot.dashboard.plan import (
    Pago,
    PlanCambio,
    Planes,
    PlanInvalido,
    leer_dias,
    leer_nombre,
)
from family_expense_bot.dashboard.presupuesto import (
    EstadoBolsillo,
    ResumenPresupuesto,
    alerta_tras_gasto,
    estado_tras_gasto,
    evaluar_gasto,
    extras_del_mes,
    resumen_presupuesto,
    ya_contaba,
)
from family_expense_bot.dashboard.report import rango_del_mes
from family_expense_bot.extraction.categorias import Taxonomia, validar_roles
from family_expense_bot.extraction.formulario import (
    CamposFormulario,
    CamposIngreso,
    FormularioInvalido,
    armar_gasto,
    armar_ingreso,
    bolsillo_destino,
    leer_categoria,
    leer_monto,
    leer_subcategoria,
)
from family_expense_bot.extraction.gemini import CuotaAgotada, ErrorDelLLM
from family_expense_bot.extraction.palabras import fue_corregido, leer_texto, proponer
from family_expense_bot.extraction.parser import ClienteLLM, ErrorDeExtraccion, extraer
from family_expense_bot.extraction.schema import GastoExtraido
from family_expense_bot.storage.repository import (
    GastoRegistrado,
    IngresoNuevo,
    IngresoRegistrado,
    RepositorioExtracciones,
    RepositorioGastos,
    RepositorioIngresos,
)
from family_expense_bot.storage.sueldos import RepositorioSueldos, SueldoFijo

log = logging.getLogger(__name__)

ORIGEN = "formulario"
ORIGEN_PALABRAS = "palabras"

LIMITE_LECTURA_S = 25.0
"""Lo que se espera a Gemini en total. El timeout del SDK no alcanza: es por cada
silencio, no por la llamada entera (visto: 36 s con el timeout en 12). Tiene que ser
menos que `LIMITE_LECTURA` en `palabras.mjs`, para que la persona lea el motivo."""

CARPETA_ESTATICA = files("family_expense_bot.app").joinpath("static")
TIPOS_ESTATICOS = {".css": "text/css", ".mjs": "text/javascript", ".woff2": "font/woff2"}
"""Lo único que `/static` entrega. El tipo se fija acá: el del sistema varía por máquina."""


def _ahora() -> datetime:
    return datetime.now(UTC)


@dataclass(frozen=True)
class ServiciosApp:
    """Todo lo que las rutas necesitan, inyectado."""

    repositorio: RepositorioGastos
    ingresos_extra: RepositorioIngresos
    taxonomia: Taxonomia
    bot_token: str
    """Con él se verifica la firma del initData. Nunca sale de este proceso."""

    usuarios: Mapping[int, str] = field(default_factory=lambda: MappingProxyType({}))
    """La misma allowlist del bot: ID de Telegram → rol."""

    ingresos: Mapping[str, Decimal] = field(default_factory=lambda: MappingProxyType({}))
    """El sueldo de `.env`: vale mientras la persona no ponga el suyo en la app."""

    sueldos: RepositorioSueldos | None = None
    """Dónde guarda la persona su nombre, sueldo y reparto. Sin él, la app no los ofrece."""

    hoy: Callable[[], date] = date.today
    ahora: Callable[[], datetime] = _ahora
    notificar: Callable[[int, str], None] | None = None
    """Manda un mensaje al chat de Telegram (ID, texto). None = la app no avisa."""

    cliente: ClienteLLM | None = None
    extracciones: RepositorioExtracciones | None = None
    """Para leer gastos escritos con palabras y medir esas lecturas. Si falta uno de
    los dos, la app no ofrece esa opción y el resto funciona igual."""

    limite_lectura_s: float = LIMITE_LECTURA_S

    def __post_init__(self) -> None:
        validar_roles(self.taxonomia, self.usuarios, self.ingresos)

    @property
    def planes(self) -> Planes:
        """Cuánto entra y cómo se reparte cada mes. El bot y la app preguntan a lo mismo."""
        return Planes(self.taxonomia, self.ingresos, self.sueldos)


class Identidad(NamedTuple):
    id: int
    rol: str


class Consulta(BaseModel):
    model_config = ConfigDict(frozen=True)

    monto: str
    categoria: str
    bolsillo: str | None = None


class Guardar(CamposFormulario):
    confirmado: Literal[True]
    """La persona vio el resumen y tocó "Sí, guardar". Sin esto no se guarda."""

    reemplaza: int | None = None
    """Si es una edición, el id del gasto que este reemplaza."""

    lectura: str | None = None
    """Si salió de `/api/gastos/leer`, la clave que devolvió. Solo sirve para medir."""


class Texto(BaseModel):
    model_config = ConfigDict(frozen=True)

    texto: str


class GuardarIngreso(CamposIngreso):
    confirmado: Literal[True]
    reemplaza: int | None = None


class Anular(BaseModel):
    model_config = ConfigDict(frozen=True)

    confirmado: Literal[True]
    """La persona tocó "Sí, borrar"."""


class Nombre(BaseModel):
    model_config = ConfigDict(frozen=True)

    nombre: str


class CamposSueldo(BaseModel):
    model_config = ConfigDict(frozen=True)

    monto: str
    dias: list[int]


class CamposRecibido(BaseModel):
    model_config = ConfigDict(frozen=True)

    pago: int
    pagos: int
    monto: str


class GuardarPlan(BaseModel):
    model_config = ConfigDict(frozen=True)

    confirmado: Literal[True]
    """La persona vio el reparto con sus montos y tocó "Usar este reparto"."""

    mes: date
    """El mes que vio en pantalla: si ya no es el que se cambiaría, no se guarda."""

    porcentajes: dict[str, int]
    sueldo: CamposSueldo | None = None
    recibido: CamposRecibido | None = None


HISTORIAL = 60
"""Cuántos gastos, y cuántos ingresos, muestra Historial. Para una persona son varias semanas."""


def _dinero(monto: Decimal) -> str:
    return f"{monto:.2f}"


def _estado(estado: EstadoBolsillo) -> dict[str, Any]:
    return {
        "nombre": estado.nombre,
        "etiqueta": estado.etiqueta,
        "porcentaje": estado.porcentaje,
        "se_gasta": estado.se_gasta,
        "asignado": _dinero(estado.asignado),
        "gastado": _dinero(estado.gastado),
        "disponible": _dinero(estado.disponible),
        "excedido": estado.excedido,
        "cantidad": estado.cantidad,
    }


def _gasto(gasto: GastoExtraido, subcategoria: str | None) -> dict[str, Any]:
    assert gasto.monto is not None and gasto.fecha is not None
    return {
        "monto": _dinero(gasto.monto),
        "categoria": gasto.categoria,
        "subcategoria": subcategoria,
        "fecha": gasto.fecha.isoformat(),
        "descripcion": gasto.descripcion,
    }


def _ingreso(ingreso: IngresoNuevo) -> dict[str, Any]:
    return {
        "monto": _dinero(ingreso.monto),
        "categoria": ingreso.categoria,
        "subcategoria": ingreso.subcategoria,
        "fecha": ingreso.fecha.isoformat(),
        "descripcion": ingreso.descripcion,
    }


def _pago(pago: Pago) -> dict[str, Any]:
    return {
        "mes": pago.mes.isoformat(),
        "pago": pago.pago,
        "pagos": pago.pagos,
        "fecha": pago.fecha.isoformat(),
        "monto": _dinero(pago.monto),
    }


def crear_app(servicios: ServiciosApp) -> FastAPI:
    app = FastAPI(title="family-expense-bot", docs_url=None, redoc_url=None, openapi_url=None)
    taxonomia = servicios.taxonomia
    etiquetas_bolsillo = {b.nombre: b.etiqueta for b in taxonomia.bolsillos}
    lecturas = Lecturas()
    lectores = ThreadPoolExecutor(max_workers=4, thread_name_prefix="lectura")

    def identidad(authorization: Annotated[str | None, Header()] = None) -> Identidad:
        if not authorization or not authorization.startswith("tma "):
            raise HTTPException(401, "Abre la app desde el bot de Telegram")
        try:
            id_telegram = validar_init_data(
                authorization.removeprefix("tma "), servicios.bot_token, servicios.ahora()
            )
        except InitDataInvalido as e:
            log.warning("initData rechazado: %s", e)
            raise HTTPException(401, str(e)) from e
        rol = servicios.usuarios.get(id_telegram)
        if rol is None:
            log.warning("La Mini App la abrió un ID no autorizado: %s", id_telegram)
            raise HTTPException(403, "Esta app es privada")
        return Identidad(id_telegram, rol)

    Quien = Annotated[Identidad, Depends(identidad)]

    def es_suyo(gasto: GastoRegistrado, quien: Identidad) -> bool:
        return (
            not gasto.anulado
            and gasto.registrado_por == quien.id
            and gasto.atribuido_a == quien.rol
        )

    def registrado(gasto: GastoRegistrado) -> dict[str, Any]:
        """Un gasto del historial, con lo necesario para mostrarlo y para editarlo."""
        propio = taxonomia.bolsillo_de(gasto.categoria, "")
        destino = taxonomia.bolsillo_de(gasto.categoria, gasto.texto_original)
        return {
            "id": gasto.id,
            "monto": _dinero(gasto.monto),
            "categoria": gasto.categoria,
            "subcategoria": gasto.subcategoria,
            "fecha": gasto.fecha.isoformat(),
            "descripcion": gasto.descripcion,
            "origen": gasto.origen,
            "bolsillo_nombre": destino,
            "bolsillo": etiquetas_bolsillo.get(destino or ""),
            # El que eligió la persona con un marcador, si no es el de la categoría.
            "bolsillo_elegido": destino if destino != propio else None,
            "editable": taxonomia.contiene(gasto.categoria),
        }

    def extra(rol: str, anio: int, mes: int) -> Decimal:
        desde, hasta = rango_del_mes(anio, mes)
        return extras_del_mes(servicios.ingresos_extra.listar(desde, hasta), rol, anio, mes)

    def resumen_del_mes(rol: str) -> ResumenPresupuesto:
        hoy = servicios.hoy()
        plan = servicios.planes.del_mes(rol, hoy)
        if plan is None:
            raise HTTPException(409, mensajes.sin_presupuesto())
        desde, hasta = rango_del_mes(hoy.year, hoy.month)
        return resumen_presupuesto(
            servicios.repositorio.listar(desde=desde, hasta=hasta),
            taxonomia,
            rol,
            plan.fijo,
            hoy.year,
            hoy.month,
            extra(rol, hoy.year, hoy.month),
            plan.porcentajes,
        )

    def ingreso_propio(ingreso: IngresoRegistrado, quien: Identidad) -> bool:
        return (
            not ingreso.anulado
            and ingreso.registrado_por == quien.id
            and ingreso.persona == quien.rol
        )

    @app.exception_handler(FormularioInvalido)
    async def _formulario_invalido(_: Request, e: FormularioInvalido) -> JSONResponse:
        return JSONResponse({"detail": str(e)}, status_code=422)

    @app.exception_handler(PlanInvalido)
    async def _plan_invalido(_: Request, e: PlanInvalido) -> JSONResponse:
        codigo = 409 if isinstance(e, PlanCambio) else 422
        return JSONResponse({"detail": str(e)}, status_code=codigo)

    @app.get("/", response_class=HTMLResponse)
    def pagina() -> HTMLResponse:
        html = CARPETA_ESTATICA.joinpath("index.html").read_text("utf-8")
        return HTMLResponse(html, headers={"Cache-Control": "no-cache"})

    @app.get("/static/{archivo}")
    def estatico(archivo: str) -> Response:
        # Se busca el nombre entre lo que hay en la carpeta; nunca se arma una
        # ruta con lo que llega, así que no hay forma de salirse de ella.
        for entrada in CARPETA_ESTATICA.iterdir():
            tipo = TIPOS_ESTATICOS.get(PurePosixPath(entrada.name).suffix)
            if entrada.name == archivo and tipo and entrada.is_file():
                # `no-cache`: tras actualizar no se mezclan módulos de dos versiones.
                return Response(
                    entrada.read_bytes(), media_type=tipo, headers={"Cache-Control": "no-cache"}
                )
        raise HTTPException(404, "No existe ese archivo")

    @app.get("/api/opciones")
    def opciones(quien: Quien) -> dict[str, Any]:
        return {
            "rol": quien.rol,
            "hoy": servicios.hoy().isoformat(),
            "tiene_presupuesto": servicios.planes.del_mes(quien.rol, servicios.hoy()) is not None,
            "guarda_plan": servicios.sueldos is not None,
            # None = todavía no abre la app por primera vez.
            "nombre": servicios.sueldos.nombre(quien.rol) if servicios.sueldos else None,
            "lee_texto": servicios.cliente is not None and servicios.extracciones is not None,
            "categorias": [
                {
                    "nombre": c.nombre,
                    "descripcion": c.descripcion,
                    # El nombre agrupa y colorea en la app; la etiqueta es lo que se lee.
                    "bolsillo_nombre": (bolsillo := taxonomia.bolsillo_de(c.nombre, "")),
                    "bolsillo": etiquetas_bolsillo.get(bolsillo or ""),
                }
                for c in taxonomia.activas
            ],
            "bolsillos_con_marcador": [
                {"nombre": b.nombre, "etiqueta": b.etiqueta}
                for b in taxonomia.bolsillos
                if b.marcadores
            ],
            # `fallback` no tiene bolsillo propio: el formulario pide uno de estos.
            "fallback": taxonomia.fallback,
            "categorias_ingreso": [
                {"nombre": c.nombre, "descripcion": c.descripcion} for c in taxonomia.ingresos
            ],
            "subcategorias_ingreso": servicios.ingresos_extra.subcategorias_usadas(quien.id),
            "bolsillos_para_fallback": [
                {"nombre": b.nombre, "etiqueta": b.etiqueta}
                for b in taxonomia.bolsillos
                if b.marcadores_otros or b.marcadores
            ],
            "subcategorias": servicios.repositorio.subcategorias_usadas(quien.id),
        }

    @app.get("/api/gastos")
    def historial(quien: Quien) -> dict[str, Any]:
        """Los últimos gastos de quien abre la app, el más reciente primero."""
        propios = [g for g in servicios.repositorio.listar() if es_suyo(g, quien)]
        return {"gastos": [registrado(g) for g in propios[:HISTORIAL]]}

    @app.post("/api/gastos/{id_gasto}/anular")
    def anular(id_gasto: int, _: Anular, quien: Quien) -> dict[str, Any]:
        gasto = servicios.repositorio.obtener(id_gasto)
        if gasto is None or not es_suyo(gasto, quien):
            raise HTTPException(404, "Ese gasto no existe o ya se borró")
        if not servicios.repositorio.anular(id_gasto, "borrado desde la Mini App"):
            raise HTTPException(404, "Ese gasto no existe o ya se borró")
        return {"id": id_gasto}

    @app.get("/api/presupuesto")
    def presupuesto(quien: Quien) -> dict[str, Any]:
        resumen = resumen_del_mes(quien.rol)
        hoy = servicios.hoy()
        return {
            "anio": resumen.anio,
            "mes": resumen.mes,
            "ingreso": _dinero(resumen.ingreso),
            "ingreso_extra": _dinero(resumen.ingreso_extra),
            "dias_restantes": calendar.monthrange(hoy.year, hoy.month)[1] - hoy.day,
            "bolsillos": [
                _estado(b)
                | {
                    "categorias": [
                        {"nombre": nombre, "gastado": _dinero(monto)}
                        for nombre, monto in b.por_categoria
                    ]
                }
                for b in resumen.bolsillos
            ],
            "sin_bolsillo": _dinero(resumen.sin_bolsillo),
            "categorias_sin_bolsillo": list(resumen.categorias_sin_bolsillo),
        }

    # --- el plan: sueldo, días de pago y reparto -------------------------------------

    def sueldos() -> RepositorioSueldos:
        if servicios.sueldos is None:
            raise HTTPException(409, "Guardar tu sueldo no está activado en esta app")
        return servicios.sueldos

    @app.post("/api/perfil")
    def perfil(cuerpo: Nombre, quien: Quien) -> dict[str, Any]:
        nombre = leer_nombre(cuerpo.nombre)
        sueldos().guardar_nombre(quien.rol, nombre)
        return {"nombre": nombre}

    @app.get("/api/plan")
    def ver_plan(quien: Quien) -> dict[str, Any]:
        """Lo que cambiaría hoy (de qué mes y cómo está) y el pago por confirmar."""
        sueldos()
        hoy, planes = servicios.hoy(), servicios.planes
        mes = planes.mes_a_repartir(quien.rol, hoy)
        plan = planes.del_mes(quien.rol, mes)
        puesto = planes.sueldo(quien.rol, mes)
        pagos = planes.pagos(quien.rol, hoy)

        def con_su_mes(pago: Pago) -> dict[str, Any]:
            suyo = planes.del_mes(quien.rol, pago.mes)
            assert suyo is not None
            return _pago(pago) | {
                # Lo demás de ese mes, para mostrar el reparto con el monto que se escriba.
                "resto": _dinero(suyo.fijo - pago.monto),
                "porcentajes": dict(suyo.porcentajes),
            }

        return {
            "mes": mes.isoformat(),
            "fijo": _dinero(plan.fijo) if plan else None,
            "sueldo": (
                {"monto": _dinero(puesto.monto), "dias": list(puesto.dias)} if puesto else None
            ),
            "porcentajes": dict(planes.porcentajes(quien.rol, mes)),
            "bolsillos": [
                {"nombre": b.nombre, "etiqueta": b.etiqueta, "se_gasta": b.se_gasta}
                for b in taxonomia.bolsillos
            ],
            "pendiente": next((con_su_mes(p) for p in pagos if not p.confirmado), None),
            "confirmado": next((con_su_mes(p) for p in reversed(pagos) if p.confirmado), None),
        }

    @app.post("/api/plan", status_code=201)
    def guardar_plan(campos: GuardarPlan, quien: Quien) -> dict[str, Any]:
        sueldos()
        sueldo = recibido = None
        if campos.sueldo:
            sueldo = SueldoFijo(
                monto=leer_monto(campos.sueldo.monto), dias=leer_dias(campos.sueldo.dias)
            )
        if campos.recibido:
            pago = campos.recibido
            recibido = (pago.pago, pago.pagos, leer_monto(pago.monto))
        try:
            plan = servicios.planes.guardar(
                quien.rol, servicios.hoy(), campos.mes, campos.porcentajes, sueldo, recibido
            )
        except PlanInvalido:
            raise
        except Exception as e:
            log.exception("Falló el guardado del plan desde la Mini App")
            raise HTTPException(500, "No pude guardarlo: no cambié nada.") from e
        return {"mes": campos.mes.isoformat(), "fijo": _dinero(plan.fijo)}

    @app.post("/api/puedo")
    def puedo(consulta: Consulta, quien: Quien) -> dict[str, Any]:
        """No guarda nada ni cuenta como intento: es la misma regla que /puedo, sin LLM."""
        monto = leer_monto(consulta.monto)
        categoria = leer_categoria(consulta.categoria, taxonomia)
        destino = bolsillo_destino(categoria, consulta.bolsillo, taxonomia)
        resultado = evaluar_gasto(
            resumen_del_mes(quien.rol), taxonomia, destino, monto, servicios.hoy()
        )
        return {
            "veredicto": resultado.veredicto.value,
            "monto": _dinero(resultado.monto),
            "bolsillo": _estado(resultado.bolsillo) if resultado.bolsillo else None,
            "disponible_despues": (
                _dinero(resultado.disponible_despues)
                if resultado.disponible_despues is not None
                else None
            ),
            "reserva": _dinero(resultado.reserva) if resultado.reserva is not None else None,
            "dias_restantes": resultado.dias_restantes,
            "alternativa": _estado(resultado.alternativa) if resultado.alternativa else None,
        }

    @app.post("/api/gastos/leer")
    def leer(cuerpo: Texto, quien: Quien) -> dict[str, Any]:
        """Lee un gasto escrito con palabras. No lo guarda: devuelve qué revisar."""
        if servicios.cliente is None or servicios.extracciones is None:
            raise HTTPException(409, "Leer texto no está activado. Usa los cuadros.")
        texto = leer_texto(cuerpo.texto)
        hoy = servicios.hoy()
        try:
            # En otro hilo, para poder dejar de esperarlo. Si contesta tarde, se ignora.
            gasto = lectores.submit(
                extraer, texto, servicios.cliente, taxonomia, quien.rol, hoy
            ).result(timeout=servicios.limite_lectura_s)
        except TimeoutError as e:
            log.warning("Gemini superó %s s al leer desde la app", servicios.limite_lectura_s)
            raise HTTPException(
                503, "Está tardando demasiado. Inténtalo de nuevo o usa los cuadros."
            ) from e
        except CuotaAgotada as e:
            log.warning("Cuota de Gemini agotada al leer desde la Mini App")
            raise HTTPException(
                503, "Se acabó la cuota de lectura por ahora. Usa los cuadros."
            ) from e
        except ErrorDelLLM as e:
            log.warning("Gemini falló al leer desde la Mini App: %s", e)
            raise HTTPException(
                503, "No pude leerlo ahora. Inténtalo de nuevo o usa los cuadros."
            ) from e
        except ErrorDeExtraccion as e:
            # Sin el detalle: puede traer lo que escribió la persona.
            log.warning("Gemini no respetó el contrato al leer desde la Mini App")
            raise HTTPException(
                422, "No entendí ese texto. Escríbelo de otra forma o usa los cuadros."
            ) from e
        clave: str | None = None
        try:
            # Se cuenta ya, sin confirmar: así las lecturas abandonadas también se miden.
            id_extraccion = servicios.extracciones.registrar(gasto, confirmada=False)
            clave = lecturas.agregar(Lectura(quien.id, gasto, id_extraccion))
        except Exception:
            log.exception("No se pudo registrar una lectura de la Mini App")
        return {
            "lectura": clave,
            "gasto": proponer(gasto, taxonomia, hoy).model_dump(mode="json"),
        }

    @app.post("/api/gastos/previsualizar")
    def previsualizar(campos: CamposFormulario, quien: Quien) -> dict[str, Any]:
        """Lo que se guardaría. No escribe nada: guardar exige el sí de la persona."""
        gasto = armar_gasto(campos, quien.rol, taxonomia, servicios.hoy())
        subcategoria = leer_subcategoria(campos.subcategoria)
        return {"gasto": _gasto(gasto, subcategoria), "bolsillo": _bolsillo(gasto)}

    @app.post("/api/gastos", status_code=201)
    def guardar(campos: Guardar, quien: Quien, tareas: BackgroundTasks) -> dict[str, Any]:
        # Se valida todo de nuevo: no se confía en lo que dijo el preview.
        gasto = armar_gasto(campos, quien.rol, taxonomia, servicios.hoy())
        subcategoria = leer_subcategoria(campos.subcategoria)
        lectura = lecturas.ver(campos.lectura, quien.id)
        corregido = lectura is not None and fue_corregido(lectura.gasto, gasto)
        viejo: GastoRegistrado | None = None
        if campos.reemplaza is not None:
            viejo = servicios.repositorio.obtener(campos.reemplaza)
            if viejo is None or not es_suyo(viejo, quien):
                raise HTTPException(404, "Ese gasto no existe o ya se borró: no cambié nada.")
        try:
            if campos.reemplaza is None:
                nuevo = servicios.repositorio.guardar(
                    gasto,
                    registrado_por=quien.id,
                    corregido_manualmente=corregido,
                    origen=ORIGEN_PALABRAS if lectura else ORIGEN,
                    subcategoria=subcategoria,
                )
            else:
                reemplazo = servicios.repositorio.reemplazar(
                    campos.reemplaza,
                    gasto,
                    registrado_por=quien.id,
                    origen=ORIGEN,
                    subcategoria=subcategoria,
                )
                if reemplazo is None:  # lo borraron entre la verificación y ahora
                    raise HTTPException(404, "Ese gasto no existe o ya se borró: no cambié nada.")
                nuevo = reemplazo
        except HTTPException:
            raise
        except Exception as e:
            log.exception("Falló el guardado de un gasto confirmado desde la Mini App")
            raise HTTPException(500, "No pude guardar el gasto: no quedó registrado.") from e
        # Sin lectura del LLM no hay nada que medir en `extracciones`.
        if campos.lectura and lectura and servicios.extracciones and campos.reemplaza is None:
            lecturas.quitar(campos.lectura)
            try:
                servicios.extracciones.confirmar(lectura.id_extraccion, corregido)
            except Exception:  # El gasto ya se guardó: eso es lo que se responde.
                log.exception("No se pudo marcar una lectura como confirmada")
        linea, alerta = _tras_guardar(nuevo, viejo)
        if alerta is not None and servicios.notificar is not None:
            # Después de responder: el 201 no espera a Telegram, y si el envío
            # falla el gasto igual quedó guardado.
            tareas.add_task(servicios.notificar, quien.id, alerta)
        return {"id": nuevo.id, "gasto": _gasto(gasto, subcategoria), "linea": linea}

    # --- ingresos extra -------------------------------------------------------------

    @app.get("/api/ingresos")
    def ingresos(quien: Quien) -> dict[str, Any]:
        propios = [i for i in servicios.ingresos_extra.listar() if ingreso_propio(i, quien)]
        return {
            "ingresos": [_ingreso(i) | {"id": i.id} for i in propios[:HISTORIAL]],
        }

    @app.post("/api/ingresos/previsualizar")
    def previsualizar_ingreso(campos: CamposIngreso, quien: Quien) -> dict[str, Any]:
        ingreso = armar_ingreso(campos, quien.rol, taxonomia, servicios.hoy())
        return {"ingreso": _ingreso(ingreso)}

    @app.post("/api/ingresos", status_code=201)
    def guardar_ingreso(campos: GuardarIngreso, quien: Quien) -> dict[str, Any]:
        ingreso = armar_ingreso(campos, quien.rol, taxonomia, servicios.hoy())
        repo = servicios.ingresos_extra
        if campos.reemplaza is not None:
            viejo = repo.obtener(campos.reemplaza)
            if viejo is None or not ingreso_propio(viejo, quien):
                raise HTTPException(404, "Ese ingreso no existe o ya se borró: no cambié nada.")
        try:
            if campos.reemplaza is None:
                nuevo: IngresoRegistrado | None = repo.guardar(ingreso, registrado_por=quien.id)
            else:
                nuevo = repo.reemplazar(campos.reemplaza, ingreso, registrado_por=quien.id)
        except Exception as e:
            log.exception("Falló el guardado de un ingreso confirmado desde la Mini App")
            raise HTTPException(500, "No pude guardar el ingreso: no quedó registrado.") from e
        if nuevo is None:  # lo borraron entre la verificación y ahora
            raise HTTPException(404, "Ese ingreso no existe o ya se borró: no cambié nada.")
        return {"id": nuevo.id, "ingreso": _ingreso(nuevo), "linea": _linea_de_ingreso(nuevo)}

    @app.post("/api/ingresos/{id_ingreso}/anular")
    def anular_ingreso(id_ingreso: int, _: Anular, quien: Quien) -> dict[str, Any]:
        ingreso = servicios.ingresos_extra.obtener(id_ingreso)
        if ingreso is None or not ingreso_propio(ingreso, quien):
            raise HTTPException(404, "Ese ingreso no existe o ya se borró")
        if not servicios.ingresos_extra.anular(id_ingreso, "borrado desde la Mini App"):
            raise HTTPException(404, "Ese ingreso no existe o ya se borró")
        return {"id": id_ingreso}

    def _linea_de_ingreso(ingreso: IngresoRegistrado) -> str | None:
        """Cuánto queda el ingreso de ese mes. None si la persona no tiene presupuesto."""
        plan = servicios.planes.del_mes(ingreso.persona, ingreso.fecha)
        if plan is None:
            return None
        total = plan.fijo + extra(ingreso.persona, ingreso.fecha.year, ingreso.fecha.month)
        mes = mensajes.MESES[ingreso.fecha.month - 1]
        return f"Tu ingreso de {mes} queda en ${total:,.2f} y se reparte en tus bolsillos."

    def _bolsillo(gasto: GastoExtraido) -> str | None:
        """Etiqueta del bolsillo contra el que cuenta, si quien lo asume tiene presupuesto."""
        dia = gasto.fecha or servicios.hoy()
        if servicios.planes.del_mes(gasto.atribuido_a, dia) is None:
            return None
        nombre = taxonomia.bolsillo_de(gasto.categoria, gasto.texto_original)
        return etiquetas_bolsillo.get(nombre or "", "ninguno")

    def _tras_guardar(
        registrado: GastoRegistrado, reemplazado: GastoRegistrado | None = None
    ) -> tuple[str | None, str | None]:
        """La línea del bolsillo y, si cruzó un umbral, la alerta. Igual que en el bot.

        Al editar, el cruce se mide contra cómo estaba el bolsillo con el gasto
        viejo: corregir una descripción no repite un aviso. Un fallo acá no tapa
        que el gasto sí se guardó.
        """
        try:
            plan = servicios.planes.del_mes(registrado.atribuido_a, registrado.fecha)
            if plan is None:
                return None, None
            desde, hasta = rango_del_mes(registrado.fecha.year, registrado.fecha.month)
            estado = estado_tras_gasto(
                servicios.repositorio.listar(desde=desde, hasta=hasta),
                taxonomia,
                registrado,
                plan.fijo,
                extra(registrado.atribuido_a, registrado.fecha.year, registrado.fecha.month),
                plan.porcentajes,
            )
            alerta = alerta_tras_gasto(
                estado,
                registrado,
                taxonomia.alertas,
                servicios.hoy(),
                ya_contaba=ya_contaba(taxonomia, reemplazado, registrado),
            )
            return (
                mensajes.linea_de_bolsillo(estado, registrado.fecha.month),
                mensajes.alerta_bolsillo(alerta, registrado.fecha.month) if alerta else None,
            )
        except Exception:
            log.exception("No se pudo calcular el presupuesto después de guardar")
            return None, None

    return app
