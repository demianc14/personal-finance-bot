"""Lo que se leyó con palabras y espera el sí. Vive en memoria, como los pendientes del chat.

Si la app se reinicia entre leer y guardar, el gasto se guarda igual; esa lectura
queda en el reporte de calidad como no confirmada.
"""

from threading import Lock
from typing import NamedTuple
from uuid import uuid4

from family_expense_bot.extraction.schema import GastoExtraido

MAXIMO = 100


class Lectura(NamedTuple):
    autor: int
    """ID de Telegram de quien la pidió: el único que la puede usar."""

    gasto: GastoExtraido
    id_extraccion: int


class Lecturas:
    def __init__(self) -> None:
        self._lecturas: dict[str, Lectura] = {}
        self._turno = Lock()  # FastAPI corre las rutas en varios hilos.

    def agregar(self, lectura: Lectura) -> str:
        clave = uuid4().hex
        with self._turno:
            self._lecturas[clave] = lectura
            if len(self._lecturas) > MAXIMO:
                del self._lecturas[next(iter(self._lecturas))]
        return clave

    def ver(self, clave: str | None, autor: int) -> Lectura | None:
        with self._turno:
            lectura = self._lecturas.get(clave or "")
        return lectura if lectura is not None and lectura.autor == autor else None

    def quitar(self, clave: str) -> None:
        with self._turno:
            self._lecturas.pop(clave, None)
