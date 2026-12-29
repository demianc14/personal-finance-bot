"""Anotar con palabras en la Mini App. El LLM siempre es falso: ninguna prueba llama a Gemini."""

import json
import re
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from family_expense_bot.app import api, lecturas
from family_expense_bot.app.api import ServiciosApp, crear_app
from family_expense_bot.extraction.gemini import CuotaAgotada, ErrorDelLLM
from family_expense_bot.extraction.palabras import LARGO_MAXIMO_TEXTO, Propuesta, proponer
from family_expense_bot.extraction.parser import extraer
from family_expense_bot.storage.models import Extraccion
from family_expense_bot.storage.repository import (
    RepositorioExtracciones,
    RepositorioGastos,
    RepositorioIngresos,
)
from tests.test_api import AHORA, DEMIAN, HOY, MAMA, TAXONOMIA, TOKEN, _como, _gasto
from tests.test_api import engine as engine
from tests.test_api import repo as repo


class LLMFalso:
    """Responde lo que se le diga y cuenta cuántas veces lo llamaron."""

    def __init__(self) -> None:
        self.llamadas = 0
        self.falla: Exception | None = None
        self.crudo: str | None = None
        self.responde()

    def responde(self, **cambios: Any) -> None:
        self.respuesta = {
            "monto": "18",
            "categoria": "comida_fuera",
            "fecha": None,
            "quien_paga": None,
            "descripcion": "almuerzo",
            "confianza_monto": "alta",
            "confianza_categoria": "alta",
            "confianza_fecha": "alta",
            "confianza_quien_paga": "alta",
        } | cambios

    def completar_json(self, prompt: str, schema: dict[str, object]) -> str:
        self.llamadas += 1
        if self.falla:
            raise self.falla
        return self.crudo or json.dumps(self.respuesta)


@pytest.fixture
def llm() -> LLMFalso:
    return LLMFalso()


@pytest.fixture
def extracciones(engine: Engine) -> RepositorioExtracciones:
    return RepositorioExtracciones(engine)


@pytest.fixture
def armar(
    repo: RepositorioGastos, engine: Engine, llm: LLMFalso, extracciones: RepositorioExtracciones
) -> Callable[..., TestClient]:
    def _armar(**cambios: Any) -> TestClient:
        campos: dict[str, Any] = {
            "repositorio": repo,
            "ingresos_extra": RepositorioIngresos(engine),
            "taxonomia": TAXONOMIA,
            "bot_token": TOKEN,
            "usuarios": {DEMIAN: "demian", MAMA: "mama"},
            "hoy": lambda: HOY,
            "ahora": lambda: AHORA,
            "cliente": llm,
            "extracciones": extracciones,
        }
        return TestClient(crear_app(ServiciosApp(**(campos | cambios))))

    return _armar


@pytest.fixture
def cliente(armar: Callable[..., TestClient]) -> TestClient:
    return armar()


def _leer(cliente: TestClient, texto: str = "18 del almuerzo", quien: int = DEMIAN) -> Any:
    return cliente.post("/api/gastos/leer", json={"texto": texto}, headers=_como(quien))


def _guardar(cliente: TestClient, quien: int = DEMIAN, **cambios: Any) -> Any:
    cuerpo = _gasto(monto="18.00") | {"confirmado": True} | cambios
    return cliente.post("/api/gastos", json=cuerpo, headers=_como(quien))


def _medidas(extracciones: RepositorioExtracciones) -> list[tuple[bool, bool]]:
    hoy = datetime.now(UTC)
    filas: Any = extracciones.listar(hoy - timedelta(days=1), hoy + timedelta(days=1))
    assert all(isinstance(f, Extraccion) for f in filas)
    return [(f.confirmada, f.corregida) for f in filas]


# --- lo que se propone -----------------------------------------------------------


def _propuesta(llm: LLMFalso, texto: str, **respuesta: Any) -> Propuesta:
    llm.responde(**respuesta)
    return proponer(extraer(texto, llm, TAXONOMIA, "demian", HOY), TAXONOMIA, HOY)


def _campos(p: Propuesta) -> list[str]:
    return [d.campo for d in p.dudas]


def test_un_gasto_claro_no_trae_dudas(llm: LLMFalso) -> None:
    p = _propuesta(llm, "18 del almuerzo")
    assert (p.monto, p.categoria, p.fecha, p.bolsillo) == ("18.00", "comida_fuera", HOY, None)
    assert p.dudas == ()


def test_un_monto_que_nadie_escribio_queda_en_duda(llm: LLMFalso) -> None:
    assert _campos(_propuesta(llm, "almuerzo doce", monto="12")) == ["monto"]


def test_sin_monto_queda_vacio(llm: LLMFalso) -> None:
    p = _propuesta(llm, "almuerzo", monto=None)
    assert (p.monto, _campos(p)) == (None, ["monto"])


def test_un_monto_que_el_formulario_no_acepta_se_pide(llm: LLMFalso) -> None:
    p = _propuesta(llm, "12345678901 de almuerzo", monto="12345678901")
    assert (p.monto, _campos(p)) == (None, ["monto"])


def test_miles_escritos_en_el_texto_entran_como_en_el_chat(llm: LLMFalso) -> None:
    assert _propuesta(llm, "1,200 del semestre", monto="1,200").monto == "1200.00"


@pytest.mark.parametrize("fecha", ["2026-10-21", "2025-01-01"])
def test_una_fecha_imposible_se_pide(llm: LLMFalso, fecha: str) -> None:
    p = _propuesta(llm, "18 del almuerzo", fecha=fecha)
    assert (p.fecha, _campos(p)) == (None, ["fecha"])


def test_del_fondo_manda_al_fondo_y_sale_de_la_descripcion(llm: LLMFalso) -> None:
    """Si quedara en la descripción, apagar el interruptor del fondo no serviría de nada."""
    p = _propuesta(llm, "18 del almuerzo, del fondo", descripcion="almuerzo, del fondo")
    assert (p.bolsillo, p.descripcion) == ("fondo", "almuerzo")


def test_del_fondo_que_solo_dice_el_llm_no_cuenta(llm: LLMFalso) -> None:
    p = _propuesta(llm, "18 del almuerzo", descripcion="almuerzo del fondo")
    assert (p.bolsillo, p.descripcion) == (None, "almuerzo")


def test_otros_no_inventa_bolsillo(llm: LLMFalso) -> None:
    p = _propuesta(llm, "18 de algo", categoria="otros")
    assert (p.bolsillo, _campos(p)) == (None, ["categoria"])
    assert _propuesta(llm, "18 de algo, de lujos", categoria="otros").bolsillo == "lujos"


def test_una_devolucion_se_avisa_como_ingreso(llm: LLMFalso) -> None:
    assert _campos(_propuesta(llm, "me devolvieron 18 del almuerzo")) == ["ingreso"]


def test_si_paga_otro_se_avisa(llm: LLMFalso) -> None:
    p = _propuesta(llm, "mi mamá pagó 18 del almuerzo", quien_paga="mi mamá")
    assert _campos(p) == ["persona"]
    assert "Mamá" in p.dudas[0].motivo
    dudoso = _propuesta(llm, "18 del regalo para mi mamá", confianza_quien_paga="baja")
    assert _campos(dudoso) == ["persona"]


def test_una_descripcion_larguisima_se_corta(llm: LLMFalso) -> None:
    assert len(_propuesta(llm, "18 x", descripcion="x" * 900).descripcion) == 200


# --- la ruta ---------------------------------------------------------------------


def test_leer_no_guarda_el_gasto(
    cliente: TestClient, repo: RepositorioGastos, extracciones: RepositorioExtracciones
) -> None:
    r = _leer(cliente)
    assert r.status_code == 200
    assert r.json()["gasto"]["monto"] == "18.00"
    assert repo.listar() == []
    assert _medidas(extracciones) == [(False, False)]  # abandonada: también cuenta


def test_leer_exige_identidad(cliente: TestClient, llm: LLMFalso) -> None:
    assert cliente.post("/api/gastos/leer", json={"texto": "18 x"}).status_code == 401
    assert _leer(cliente, quien=99).status_code == 403
    assert llm.llamadas == 0


@pytest.mark.parametrize("texto", ["", "   ", "x" * (LARGO_MAXIMO_TEXTO + 1)])
def test_un_texto_que_no_sirve_no_gasta_una_llamada(
    cliente: TestClient, llm: LLMFalso, texto: str
) -> None:
    assert _leer(cliente, texto).status_code == 422
    assert llm.llamadas == 0


def test_cada_lectura_es_una_llamada(cliente: TestClient, llm: LLMFalso) -> None:
    _leer(cliente)
    assert llm.llamadas == 1


@pytest.mark.parametrize(
    ("falla", "codigo", "dice"),
    [(CuotaAgotada("429"), 503, "cuota"), (ErrorDelLLM("timeout"), 503, "ahora")],
)
def test_si_gemini_falla_se_dice(
    cliente: TestClient,
    llm: LLMFalso,
    extracciones: RepositorioExtracciones,
    falla: Exception,
    codigo: int,
    dice: str,
) -> None:
    llm.falla = falla
    r = _leer(cliente)
    assert r.status_code == codigo
    assert dice in r.json()["detail"] and "cuadros" in r.json()["detail"]
    assert _medidas(extracciones) == []


def test_una_respuesta_rara_no_deja_el_texto_en_el_log(
    cliente: TestClient, llm: LLMFalso, caplog: pytest.LogCaptureFixture
) -> None:
    llm.crudo = '{"descripcion": "secreto"}'
    assert _leer(cliente).status_code == 422
    assert "secreto" not in caplog.text


@pytest.mark.parametrize("falta", ["cliente", "extracciones"])
def test_sin_gemini_la_app_sigue_sin_ofrecerlo(
    armar: Callable[..., TestClient], falta: str
) -> None:
    sin = armar(**{falta: None})
    assert sin.get("/api/opciones", headers=_como(DEMIAN)).json()["lee_texto"] is False
    assert _leer(sin).status_code == 409
    assert _guardar(sin).status_code == 201


def test_la_app_dice_que_lee_texto(cliente: TestClient) -> None:
    assert cliente.get("/api/opciones", headers=_como(DEMIAN)).json()["lee_texto"] is True


# --- guardar lo leído ------------------------------------------------------------


def test_guardar_lo_leido_tal_cual_cuenta_como_acierto(
    cliente: TestClient, repo: RepositorioGastos, extracciones: RepositorioExtracciones
) -> None:
    clave = _leer(cliente).json()["lectura"]
    assert _guardar(cliente, lectura=clave).status_code == 201
    assert _medidas(extracciones) == [(True, False)]
    [gasto] = repo.listar()
    assert (gasto.origen, gasto.corregido_manualmente) == ("palabras", False)


def test_guardar_lo_corregido_cuenta_como_correccion(
    cliente: TestClient, repo: RepositorioGastos, extracciones: RepositorioExtracciones
) -> None:
    clave = _leer(cliente).json()["lectura"]
    _guardar(cliente, lectura=clave, categoria="alimentacion")
    assert _medidas(extracciones) == [(True, True)]
    assert repo.listar()[0].corregido_manualmente


def test_la_misma_lectura_no_se_mide_dos_veces(
    cliente: TestClient, repo: RepositorioGastos
) -> None:
    clave = _leer(cliente).json()["lectura"]
    _guardar(cliente, lectura=clave)
    _guardar(cliente, lectura=clave)
    assert sorted(g.origen for g in repo.listar()) == ["formulario", "palabras"]


def test_nadie_usa_la_lectura_de_otro(
    cliente: TestClient, repo: RepositorioGastos, extracciones: RepositorioExtracciones
) -> None:
    clave = _leer(cliente, quien=DEMIAN).json()["lectura"]
    assert _guardar(cliente, quien=MAMA, lectura=clave).status_code == 201
    assert _medidas(extracciones) == [(False, False)]
    assert repo.listar()[0].origen == "formulario"


def test_si_la_app_se_reinicio_el_gasto_se_guarda_igual(
    armar: Callable[..., TestClient], repo: RepositorioGastos
) -> None:
    clave = _leer(armar()).json()["lectura"]
    assert _guardar(armar(), lectura=clave).status_code == 201
    assert len(repo.listar()) == 1


def test_un_fallo_al_medir_no_tapa_lo_guardado(
    cliente: TestClient,
    repo: RepositorioGastos,
    extracciones: RepositorioExtracciones,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def falla(*_: Any, **__: Any) -> None:
        raise RuntimeError("base ocupada")

    clave = _leer(cliente).json()["lectura"]
    monkeypatch.setattr(extracciones, "confirmar", falla)
    assert _guardar(cliente, lectura=clave).status_code == 201
    monkeypatch.setattr(extracciones, "registrar", falla)
    r = _leer(cliente)
    assert (r.status_code, r.json()["lectura"]) == (200, None)
    assert len(repo.listar()) == 1


def test_las_lecturas_viejas_se_sueltan(
    cliente: TestClient, monkeypatch: pytest.MonkeyPatch, extracciones: RepositorioExtracciones
) -> None:
    monkeypatch.setattr(lecturas, "MAXIMO", 1)
    primera = _leer(cliente).json()["lectura"]
    _leer(cliente)
    assert _guardar(cliente, lectura=primera).status_code == 201
    assert _medidas(extracciones) == [(False, False), (False, False)]


def test_los_motivos_se_leen_bien_en_la_app(llm: LLMFalso) -> None:
    p = _propuesta(llm, "18 del almuerzo", confianza_monto="baja")
    assert p.dudas[0].motivo == "No estoy seguro del monto."


def test_si_gemini_demora_no_se_espera_para_siempre(
    armar: Callable[..., TestClient], extracciones: RepositorioExtracciones
) -> None:
    class Lento(LLMFalso):
        def completar_json(self, prompt: str, schema: dict[str, object]) -> str:
            time.sleep(0.3)
            return super().completar_json(prompt, schema)

    r = _leer(armar(cliente=Lento(), limite_lectura_s=0.02))
    assert r.status_code == 503
    assert "tardando" in r.json()["detail"]
    assert _medidas(extracciones) == []


def test_la_pantalla_espera_mas_que_el_servidor() -> None:
    modulo = Path(api.__file__).parent / "static" / "palabras.mjs"
    en_la_app = re.search(r"LIMITE_LECTURA = ([\d_]+);", modulo.read_text("utf-8"))
    assert en_la_app is not None
    assert int(en_la_app[1]) > api.LIMITE_LECTURA_S * 1000
