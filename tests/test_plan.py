"""El plan del mes: de qué sueldo y con qué reparto sale el presupuesto."""

from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import Engine, func, select
from sqlalchemy.orm import Session

from family_expense_bot.dashboard.plan import (
    PlanCambio,
    Planes,
    PlanInvalido,
    fecha_de_pago,
    leer_dias,
    leer_nombre,
)
from family_expense_bot.dashboard.presupuesto import repartir, resumen_presupuesto
from family_expense_bot.extraction.categorias import cargar_taxonomia
from family_expense_bot.storage.models import Reparto, Sueldo
from family_expense_bot.storage.repository import crear_engine
from family_expense_bot.storage.sueldos import RepositorioSueldos, SueldoFijo

TAXONOMIA = cargar_taxonomia()
YO = "demian"
DE_SIEMPRE = {"ahorro": 30, "necesarios": 30, "fondo": 20, "lujos": 20}
PROPIO = {"ahorro": 20, "necesarios": 50, "fondo": 10, "lujos": 20}
DIC, ENE, FEB = date(2026, 12, 1), date(2027, 1, 1), date(2027, 2, 1)
D = Decimal


@pytest.fixture
def engine(tmp_path: Path) -> Engine:
    return crear_engine(f"sqlite:///{tmp_path / 'plan.db'}")


@pytest.fixture
def planes(engine: Engine) -> Planes:
    """Sin nada en `.env`."""
    return Planes(TAXONOMIA, {}, RepositorioSueldos(engine))


@pytest.fixture
def con_env(engine: Engine) -> Planes:
    return Planes(TAXONOMIA, {YO: D("1200")}, RepositorioSueldos(engine))


def _poner(planes: Planes, hoy: date, monto: str, *dias: int, mes: date | None = None) -> date:
    mes = mes or planes.mes_a_repartir(YO, hoy)
    planes.guardar(YO, hoy, mes, DE_SIEMPRE, SueldoFijo(monto=D(monto), dias=dias))
    return mes


def _fijo(planes: Planes, dia: date) -> Decimal | None:
    plan = planes.del_mes(YO, dia)
    return plan.fijo if plan else None


# --- sin nada en la base ---------------------------------------------------------


def test_sin_nada_puesto_vale_el_env_y_el_reparto_del_yaml(con_env: Planes) -> None:
    plan = con_env.del_mes(YO, date(2026, 12, 29))
    assert plan is not None
    assert (plan.fijo, dict(plan.porcentajes), plan.pagos) == (D("1200"), DE_SIEMPRE, ())
    assert con_env.pendiente(YO, date(2026, 12, 30)) is None


def test_sin_base_ni_env_no_hay_plan() -> None:
    assert Planes(TAXONOMIA, {}).del_mes(YO, DIC) is None


def test_el_presupuesto_con_el_reparto_del_yaml_es_el_mismo_de_siempre() -> None:
    args = ([], TAXONOMIA, YO, D("1000.01"), 2026, 12)
    assert resumen_presupuesto(*args) == resumen_presupuesto(*args, porcentajes=DE_SIEMPRE)


# --- desde cuándo vale -----------------------------------------------------------


def test_cambiar_el_sueldo_antes_del_25_vale_este_mes_y_no_toca_los_anteriores(
    con_env: Planes,
) -> None:
    assert _poner(con_env, date(2026, 12, 24), "900", 5) == DIC
    assert _fijo(con_env, date(2026, 11, 30)) == D("1200")
    assert _fijo(con_env, DIC) == _fijo(con_env, date(2028, 3, 9)) == D("900")


def test_desde_el_25_vale_el_mes_siguiente_tambien_al_cambiar_de_anio(con_env: Planes) -> None:
    assert _poner(con_env, date(2026, 12, 25), "900", 5) == ENE
    assert _fijo(con_env, date(2026, 12, 31)) == D("1200")
    assert _fijo(con_env, ENE) == D("900")


def test_la_primera_vez_vale_este_mes_aunque_sea_fin_de_mes(planes: Planes) -> None:
    assert _poner(planes, date(2026, 12, 29), "900", 5) == DIC
    assert _fijo(planes, DIC) == D("900")
    assert _fijo(planes, date(2026, 11, 30)) is None


def test_el_reparto_nuevo_no_cambia_los_meses_pasados(con_env: Planes) -> None:
    con_env.guardar(YO, date(2027, 1, 10), ENE, PROPIO)
    assert dict(con_env.porcentajes(YO, DIC)) == DE_SIEMPRE
    assert dict(con_env.porcentajes(YO, ENE)) == dict(con_env.porcentajes(YO, FEB)) == PROPIO


def test_si_cambio_el_mes_mientras_se_decidia_no_guarda(con_env: Planes) -> None:
    with pytest.raises(PlanCambio):
        con_env.guardar(YO, date(2026, 12, 25), DIC, PROPIO)
    assert dict(con_env.porcentajes(YO, DIC)) == DE_SIEMPRE


def test_guardar_otra_vez_deja_uno_vigente_y_la_historia(engine: Engine, planes: Planes) -> None:
    hoy = date(2026, 12, 10)
    _poner(planes, hoy, "900", 5)
    _poner(planes, hoy, "950", 5)
    _poner(planes, hoy, "950", 5)  # Lo mismo: no se escribe otra vez.
    planes.guardar(YO, hoy, DIC, PROPIO)
    with Session(engine) as sesion:
        assert sesion.scalar(select(func.count()).select_from(Sueldo)) == 2
        assert sesion.scalar(select(func.count()).select_from(Reparto)) == 1
    assert _fijo(planes, DIC) == D("950")


# --- los días de pago ------------------------------------------------------------


@pytest.mark.parametrize(
    ("dia", "para", "cae"),
    [
        (24, ENE, date(2027, 1, 24)),
        (25, ENE, date(2026, 12, 25)),
        (30, ENE, date(2026, 12, 30)),
        (31, FEB, date(2027, 1, 31)),
        (31, date(2027, 3, 1), date(2027, 2, 28)),
        (30, date(2028, 3, 1), date(2028, 2, 29)),
        (15, FEB, date(2027, 2, 15)),
    ],
)
def test_en_que_fecha_cae_un_pago(dia: int, para: date, cae: date) -> None:
    assert fecha_de_pago(dia, para) == cae


def test_dos_pagos_se_suman_en_el_mes_que_les_toca(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 10), "500.01", 15, 30)
    plan = planes.del_mes(YO, ENE)
    assert plan is not None
    assert [(p.fecha, p.monto) for p in plan.pagos] == [
        (date(2027, 1, 15), D("250.01")),
        (date(2026, 12, 30), D("250.00")),
    ]
    assert plan.fijo == D("500.01")


def test_el_pago_se_pregunta_desde_su_dia_hasta_que_se_confirma(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 10), "500", 30)
    assert planes.pendiente(YO, date(2026, 12, 29)) is None
    for hoy in (date(2026, 12, 30), date(2027, 1, 20)):
        pago = planes.pendiente(YO, hoy)
        assert pago is not None and (pago.fecha, pago.mes) == (date(2026, 12, 30), ENE)
    planes.guardar(YO, date(2027, 1, 2), ENE, DE_SIEMPRE, recibido=(1, 1, D("500")))
    assert planes.pendiente(YO, date(2027, 1, 20)) is None


def test_no_pregunta_por_pagos_de_antes_de_poner_el_sueldo(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 20), "500", 15)
    assert planes.pendiente(YO, date(2026, 12, 20)) is None
    assert planes.pendiente(YO, date(2027, 1, 15)) is not None


def test_cambiar_el_sueldo_despues_del_dia_de_pago_no_borra_la_pregunta(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 10), "500", 30)
    _poner(planes, date(2026, 12, 31), "600", 30)
    pago = planes.pendiente(YO, date(2027, 1, 2))
    assert pago is not None and pago.monto == D("600")


def test_un_pago_de_un_mes_cerrado_ya_no_se_pregunta(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 10), "500", 15)
    pago = planes.pendiente(YO, date(2027, 1, 3))
    assert pago is None


def test_otro_monto_cambia_solo_ese_mes(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 10), "500", 15, 30)
    hoy = date(2026, 12, 30)
    # Primero pregunta por el más viejo: el del 15 de diciembre.
    assert (p := planes.pendiente(YO, hoy)) is not None and p.fecha == date(2026, 12, 15)
    planes.guardar(YO, hoy, ENE, PROPIO, recibido=(2, 2, D("180")))
    assert _fijo(planes, DIC) == D("500")
    assert _fijo(planes, ENE) == D("430")
    assert _fijo(planes, FEB) == D("500")
    assert dict(planes.porcentajes(YO, DIC)) == DE_SIEMPRE


def test_un_pago_confirmado_se_puede_corregir(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 10), "500", 15)
    hoy = date(2026, 12, 15)
    planes.guardar(YO, hoy, DIC, DE_SIEMPRE, recibido=(1, 1, D("48")))
    planes.guardar(YO, hoy, DIC, DE_SIEMPRE, recibido=(1, 1, D("480")))
    assert _fijo(planes, DIC) == D("480")


def test_pasar_de_dos_pagos_a_uno_no_mezcla_lo_ya_confirmado(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 10), "500", 15, 20)
    planes.guardar(YO, date(2026, 12, 15), DIC, DE_SIEMPRE, recibido=(1, 2, D("250")))
    _poner(planes, date(2026, 12, 16), "500", 20)
    assert _fijo(planes, DIC) == D("500")


@pytest.mark.parametrize("recibido", [(1, 1, D("10")), (3, 2, D("10"))])
def test_no_confirma_un_pago_que_no_toca(
    planes: Planes, recibido: tuple[int, int, Decimal]
) -> None:
    _poner(planes, date(2026, 12, 10), "500", 30)
    with pytest.raises(PlanCambio):
        planes.guardar(YO, date(2026, 12, 29), ENE, DE_SIEMPRE, recibido=recibido)
    assert _fijo(planes, ENE) == D("500")


# --- el reparto ------------------------------------------------------------------


@pytest.mark.parametrize(
    "malo",
    [
        DE_SIEMPRE | {"ahorro": 25},
        DE_SIEMPRE | {"ahorro": 35},
        DE_SIEMPRE | {"ahorro": 27, "lujos": 23},
        DE_SIEMPRE | {"ahorro": -5, "lujos": 55},
        {"ahorro": 100},
        DE_SIEMPRE | {"viajes": 0},
    ],
)
def test_un_reparto_que_no_cuadra_no_se_guarda(con_env: Planes, malo: dict[str, int]) -> None:
    with pytest.raises(PlanInvalido):
        con_env.guardar(YO, date(2026, 12, 10), DIC, malo)
    assert dict(con_env.porcentajes(YO, DIC)) == DE_SIEMPRE


def test_sin_sueldo_no_hay_que_repartir(planes: Planes) -> None:
    with pytest.raises(PlanInvalido, match="cuánto te pagan"):
        planes.guardar(YO, date(2026, 12, 10), DIC, PROPIO)


def test_un_bolsillo_en_cero_no_recibe_ni_el_centavo_que_sobra() -> None:
    todo = {"ahorro": 0, "necesarios": 35, "fondo": 0, "lujos": 65}
    resumen = resumen_presupuesto([], TAXONOMIA, YO, D("0.99"), 2026, 12, porcentajes=todo)
    asignado = {b.nombre: b.asignado for b in resumen.bolsillos}
    assert asignado["ahorro"] == asignado["fondo"] == 0
    assert sum(asignado.values()) == D("0.99")


def test_el_reparto_del_yaml_no_cambia_sus_centavos() -> None:
    assert repartir(D("1000.01"), TAXONOMIA.bolsillos) == [
        D("300.01"),
        D("300.00"),
        D("200.00"),
        D("200.00"),
    ]


def test_si_cambian_los_bolsillos_del_yaml_un_reparto_viejo_no_rompe_nada(engine: Engine) -> None:
    repo = RepositorioSueldos(engine)
    repo.guardar_plan(YO, DIC, DIC, porcentajes={"viajes": 100})
    assert dict(Planes(TAXONOMIA, {YO: D("1")}, repo).porcentajes(YO, DIC)) == DE_SIEMPRE


def test_el_plan_de_otra_persona_no_se_mezcla(planes: Planes) -> None:
    _poner(planes, date(2026, 12, 10), "500", 30)
    assert planes.del_mes("mama", DIC) is None
    assert planes.pendiente("mama", date(2026, 12, 30)) is None


# --- lo que escribe la persona ---------------------------------------------------


def test_leer_dias() -> None:
    assert leer_dias([30, 15]) == (15, 30)
    for malo in ([], [1, 2, 3], [5, 5], [0], [32]):
        with pytest.raises(PlanInvalido):
            leer_dias(malo)


def test_leer_nombre() -> None:
    assert leer_nombre("  Ana   María ") == "Ana María"
    for malo in ("", "   ", "x" * 41, "a\u202eb", "a\x00b"):
        with pytest.raises(PlanInvalido):
            leer_nombre(malo)


def test_el_nombre_se_puede_cambiar(engine: Engine) -> None:
    repo = RepositorioSueldos(engine)
    assert repo.nombre(YO) is None
    repo.guardar_nombre(YO, "Ana")
    repo.guardar_nombre(YO, "Anita")
    assert repo.nombre(YO) == "Anita"
