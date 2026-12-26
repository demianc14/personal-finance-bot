"""La lógica de la Mini App (`app/static/*.mjs`) se prueba con node, sin abrir la pantalla.

Las pruebas viven en `tests/js/`. Sin node se saltan, igual que la paridad con n8n.
"""

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
ESTATICOS = ROOT / "src" / "family_expense_bot" / "app" / "static"
NODE = shutil.which("node")


@pytest.mark.skipif(NODE is None, reason="node no está instalado: sin pruebas de la Mini App")
def test_logica_de_la_app() -> None:
    assert NODE is not None
    pruebas = sorted(str(p) for p in (ROOT / "tests" / "js").glob("*.test.mjs"))
    assert pruebas, "no hay pruebas en tests/js"
    resultado = subprocess.run(
        [NODE, "--test", *pruebas], capture_output=True, text=True, cwd=ROOT, check=False
    )
    assert resultado.returncode == 0, resultado.stdout + resultado.stderr


def test_la_app_no_interpreta_html() -> None:
    """Todo lo que escribió una persona entra con `textContent`, nunca como HTML."""
    for archivo in [ESTATICOS / "index.html", *sorted(ESTATICOS.glob("*.mjs"))]:
        codigo = archivo.read_text("utf-8")
        for prohibido in ("innerHTML", "outerHTML", "insertAdjacentHTML"):
            assert prohibido not in codigo, f"{archivo.name} usa {prohibido}"
