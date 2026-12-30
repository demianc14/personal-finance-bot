"""El bot y la Mini App arrancan juntos sobre la misma base (docker compose up)."""

import sqlite3
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

import pytest

from family_expense_bot.storage.models import Base
from family_expense_bot.storage.repository import crear_engine, migrar

VUELTAS = 15
PROCESOS = 4


def _solo_gastos(ruta: Path) -> str:
    """Una base de antes: tiene gastos, le faltan todas las tablas que vinieron después."""
    url = f"sqlite:///{ruta}"
    crear_engine(url).dispose()
    with sqlite3.connect(ruta) as base:
        for tabla in reversed(Base.metadata.sorted_tables):
            if tabla.name != "gastos":
                base.execute(f"DROP TABLE {tabla.name}")
    return url


@pytest.mark.parametrize("abrir", [crear_engine, migrar])
def test_varios_arranques_a_la_vez_crean_las_tablas_una_sola_vez(
    tmp_path: Path, abrir: Callable[[str], object]
) -> None:
    for vuelta in range(VUELTAS):
        url = _solo_gastos(tmp_path / f"{vuelta}.db")
        salida = Barrier(PROCESOS)

        def arrancar(url: str = url, salida: Barrier = salida) -> None:
            salida.wait()
            abrir(url)

        with ThreadPoolExecutor(PROCESOS) as hilos:
            for futuro in [hilos.submit(arrancar) for _ in range(PROCESOS)]:
                futuro.result()


def test_si_no_falta_nada_arrancar_no_espera_a_quien_esta_escribiendo(tmp_path: Path) -> None:
    ruta = tmp_path / "gastos.db"
    url = f"sqlite:///{ruta}"
    crear_engine(url).dispose()
    otro = sqlite3.connect(ruta, isolation_level=None)
    otro.execute("BEGIN IMMEDIATE")
    try:
        crear_engine(url).dispose()
    finally:
        otro.execute("ROLLBACK")
        otro.close()
