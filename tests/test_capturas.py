"""El modo `--servir` de `scripts/capturas.py`: la app abierta con datos inventados."""

import importlib.util
import socket
from pathlib import Path
from types import ModuleType

import pytest
from fastapi.testclient import TestClient

RUTA = Path(__file__).resolve().parents[1] / "scripts" / "capturas.py"


@pytest.fixture(scope="module")
def capturas() -> ModuleType:
    spec = importlib.util.spec_from_file_location("capturas", RUTA)
    assert spec is not None and spec.loader is not None
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    return modulo


def test_la_demo_trae_un_telegram_falso_y_no_el_de_verdad(
    capturas: ModuleType, tmp_path: Path
) -> None:
    r = TestClient(capturas.crear_demo(tmp_path)).get("/demo/sueldo")
    assert r.status_code == 200
    assert "telegram-web-app.js" not in r.text
    assert "initDataUnsafe" in r.text


def test_un_puerto_ocupado_se_dice_claro(capturas: ModuleType) -> None:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        s.listen()
        puerto = s.getsockname()[1]
        with pytest.raises(SystemExit, match=f"El puerto {puerto} está ocupado"):
            capturas.main(["--servir", str(puerto)])


@pytest.mark.parametrize("puerto", ["0", "70000", "ocho"])
def test_un_puerto_invalido_no_arranca(capturas: ModuleType, puerto: str) -> None:
    with pytest.raises(SystemExit):
        capturas.main(["--servir", puerto])


def test_solo_se_abre_en_esta_maquina(
    capturas: ModuleType, monkeypatch: pytest.MonkeyPatch
) -> None:
    abiertas: list[str] = []
    monkeypatch.setattr(capturas._Servidor, "run", lambda self: abiertas.append(self.config.host))
    capturas.servir(capturas._puerto_libre())
    assert abiertas == ["127.0.0.1"]


def test_una_escena_que_no_existe_dice_cuales_hay(capturas: ModuleType, tmp_path: Path) -> None:
    r = TestClient(capturas.crear_demo(tmp_path)).get("/demo/registrar")
    assert r.status_code == 404
    assert "sueldo" in r.json()["detail"]


def test_lo_extremo_llega_al_limite_de_la_app(capturas: ModuleType) -> None:
    assert len(capturas.LARGA) == 200
    assert " " not in capturas.LARGA
