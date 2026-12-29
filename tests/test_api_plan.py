"""Sueldo, días de pago y reparto desde la Mini App, y que el bot diga lo mismo."""

from collections.abc import Callable
from datetime import date
from decimal import Decimal
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from family_expense_bot.app.api import ServiciosApp, crear_app
from family_expense_bot.bot.handlers import Servicios
from family_expense_bot.storage.repository import (
    RepositorioExtracciones,
    RepositorioGastos,
    RepositorioIngresos,
)
from family_expense_bot.storage.sueldos import RepositorioSueldos
from tests.test_api import AHORA, DEMIAN, EXTRANO, MAMA, TAXONOMIA, TOKEN, _como, _gasto, engine

__all__ = ["engine"]  # el fixture

DE_SIEMPRE = {"ahorro": 30, "necesarios": 30, "fondo": 20, "lujos": 20}
PROPIO = {"ahorro": 20, "necesarios": 50, "fondo": 10, "lujos": 20}
SUELDO = {"monto": "500", "dias": [30]}
Abrir = Callable[..., TestClient]


@pytest.fixture
def abrir(engine: Engine) -> Abrir:
    """La app en el día que se pida, siempre sobre la misma base."""

    def _abrir(hoy: date, ingresos: dict[str, Decimal] | None = None) -> TestClient:
        return TestClient(
            crear_app(
                ServiciosApp(
                    repositorio=RepositorioGastos(engine),
                    ingresos_extra=RepositorioIngresos(engine),
                    taxonomia=TAXONOMIA,
                    bot_token=TOKEN,
                    usuarios={DEMIAN: "demian", MAMA: "mama"},
                    ingresos=ingresos or {},
                    sueldos=RepositorioSueldos(engine),
                    hoy=lambda: hoy,
                    ahora=lambda: AHORA,
                )
            )
        )

    return _abrir


def _plan(cliente: TestClient, quien: int = DEMIAN) -> dict[str, Any]:
    r = cliente.get("/api/plan", headers=_como(quien))
    assert r.status_code == 200, r.text
    return dict(r.json())


def _guardar(cliente: TestClient, mes: str, /, quien: int = DEMIAN, **cambios: Any) -> Any:
    cuerpo = {"confirmado": True, "mes": mes, "porcentajes": DE_SIEMPRE} | cambios
    return cliente.post("/api/plan", json=cuerpo, headers=_como(quien))


def _bolsillos(cliente: TestClient) -> dict[str, str]:
    r = cliente.get("/api/presupuesto", headers=_como(DEMIAN)).json()
    return {b["nombre"]: b["asignado"] for b in r["bolsillos"]}


def test_la_primera_vez_de_punta_a_punta(abrir: Abrir) -> None:
    app = abrir(date(2026, 12, 29))
    opciones = app.get("/api/opciones", headers=_como(DEMIAN)).json()
    assert (opciones["nombre"], opciones["tiene_presupuesto"]) == (None, False)
    r = app.post("/api/perfil", json={"nombre": " Demi "}, headers=_como(DEMIAN))
    assert r.json() == {"nombre": "Demi"}

    plan = _plan(app)
    assert (plan["mes"], plan["fijo"], plan["sueldo"]) == ("2026-12-01", None, None)
    r = _guardar(app, plan["mes"], sueldo=SUELDO, porcentajes=PROPIO)
    assert (r.status_code, r.json()) == (201, {"mes": "2026-12-01", "fijo": "500.00"})

    opciones = app.get("/api/opciones", headers=_como(DEMIAN)).json()
    assert (opciones["nombre"], opciones["tiene_presupuesto"]) == ("Demi", True)
    assert _bolsillos(app) == {
        "ahorro": "100.00",
        "necesarios": "250.00",
        "fondo": "50.00",
        "lujos": "100.00",
    }


def test_el_dia_de_pago_con_otro_monto(abrir: Abrir) -> None:
    _guardar(abrir(date(2026, 12, 10)), "2026-12-01", sueldo=SUELDO)
    assert _plan(abrir(date(2026, 12, 29)))["pendiente"] is None

    app = abrir(date(2026, 12, 30))
    pago = _plan(app)["pendiente"]
    assert pago == {
        "mes": "2027-01-01",
        "pago": 1,
        "pagos": 1,
        "fecha": "2026-12-30",
        "monto": "500.00",
        "resto": "0.00",
        "porcentajes": DE_SIEMPRE,
    }
    r = _guardar(app, pago["mes"], recibido={"pago": 1, "pagos": 1, "monto": "480,50"})
    assert r.json()["fijo"] == "480.50"
    assert _bolsillos(app)["lujos"] == "100.00"  # diciembre sigue igual
    assert _bolsillos(abrir(date(2027, 1, 2)))["lujos"] == "96.10"
    assert _bolsillos(abrir(date(2027, 2, 2)))["lujos"] == "100.00"

    despues = _plan(app)
    assert despues["pendiente"] is None
    assert despues["confirmado"]["monto"] == "480.50"


def test_con_env_y_sin_tocar_nada_todo_sigue_igual(abrir: Abrir) -> None:
    app = abrir(date(2026, 12, 10), {"demian": Decimal("1200")})
    assert _bolsillos(app) == {
        "ahorro": "360.00",
        "necesarios": "360.00",
        "fondo": "240.00",
        "lujos": "240.00",
    }
    plan = _plan(app)
    assert (plan["fijo"], plan["sueldo"], plan["pendiente"]) == ("1200.00", None, None)
    # Y se puede cambiar solo el reparto, sin poner el sueldo.
    assert _guardar(app, "2026-12-01", porcentajes=PROPIO).status_code == 201
    assert _bolsillos(app)["necesarios"] == "600.00"


def test_puedo_y_la_linea_del_gasto_usan_el_mismo_plan(abrir: Abrir) -> None:
    app = abrir(date(2026, 12, 20))
    _guardar(app, "2026-12-01", sueldo=SUELDO, porcentajes=PROPIO)
    r = app.post(
        "/api/puedo", json={"monto": "10", "categoria": "comida_fuera"}, headers=_como(DEMIAN)
    )
    assert r.json()["bolsillo"]["asignado"] == "100.00"
    cuerpo = _gasto(fecha="2026-12-20", confirmado=True)
    r = app.post("/api/gastos", json=cuerpo, headers=_como(DEMIAN))
    assert "$87.50" in r.json()["linea"]


def test_el_bot_y_la_app_dan_el_mismo_plan(abrir: Abrir, engine: Engine) -> None:
    _guardar(abrir(date(2026, 12, 10)), "2026-12-01", sueldo=SUELDO, porcentajes=PROPIO)
    comunes: dict[str, Any] = {
        "repositorio": RepositorioGastos(engine),
        "taxonomia": TAXONOMIA,
        "ingresos": {"demian": Decimal("1200")},
        "sueldos": RepositorioSueldos(engine),
    }
    bot = Servicios(
        extracciones=RepositorioExtracciones(engine),
        cliente=None,  # type: ignore[arg-type]
        **comunes,
    )
    app = ServiciosApp(ingresos_extra=RepositorioIngresos(engine), bot_token=TOKEN, **comunes)
    for mes in (date(2026, 11, 5), date(2026, 12, 5), date(2027, 1, 5)):
        assert bot.planes.del_mes("demian", mes) == app.planes.del_mes("demian", mes)
    plan = bot.planes.del_mes("demian", date(2026, 12, 5))
    assert plan is not None and plan.fijo == Decimal("500")


@pytest.mark.parametrize(
    ("cambios", "codigo"),
    [
        ({"porcentajes": DE_SIEMPRE | {"lujos": 25}}, 422),
        ({"mes": "2026-11-01"}, 409),
        ({"mes": "2027-01-01"}, 409),
        ({"confirmado": False}, 422),
        ({"sueldo": {"monto": "0", "dias": [30]}}, 422),
        ({"sueldo": {"monto": "1,200", "dias": [30]}}, 422),
        ({"sueldo": {"monto": "500", "dias": []}}, 422),
        ({"sueldo": {"monto": "500", "dias": [32]}}, 422),
        ({"sueldo": None}, 422),
        ({"sueldo": None, "recibido": {"pago": 1, "pagos": 1, "monto": "5"}}, 409),
    ],
)
def test_lo_que_no_cuadra_no_guarda_nada(
    abrir: Abrir, cambios: dict[str, Any], codigo: int
) -> None:
    app = abrir(date(2026, 12, 10))
    r = _guardar(app, "2026-12-01", **({"sueldo": SUELDO} | cambios))
    assert r.status_code == codigo, r.text
    assert _plan(app)["fijo"] is None


def test_cada_quien_ve_lo_suyo(abrir: Abrir) -> None:
    app = abrir(date(2026, 12, 10))
    _guardar(app, "2026-12-01", sueldo=SUELDO)
    app.post("/api/perfil", json={"nombre": "Demi"}, headers=_como(DEMIAN))
    assert _plan(app, MAMA)["fijo"] is None
    assert app.get("/api/opciones", headers=_como(MAMA)).json()["nombre"] is None
    for quien, codigo in ((None, 401), (EXTRANO, 403)):
        cabeza = _como(quien) if quien else {}
        assert app.get("/api/plan", headers=cabeza).status_code == codigo
        cuerpo = {"confirmado": True, "mes": "2026-12-01", "porcentajes": PROPIO}
        assert app.post("/api/plan", json=cuerpo, headers=cabeza).status_code == codigo
        r = app.post("/api/perfil", json={"nombre": "x"}, headers=cabeza)
        assert r.status_code == codigo
