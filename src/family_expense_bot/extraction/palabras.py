"""Un gasto escrito con palabras en la Mini App, llevado a los campos del formulario.

El parser ya leyó y verificó; acá no se vuelve a decidir nada. Lo que el formulario
no aceptaría (un monto fuera de rango, una fecha futura) queda vacío para que lo
ponga la persona, y cada duda viaja con su motivo.
"""

import re
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict

from family_expense_bot.extraction.categorias import Taxonomia
from family_expense_bot.extraction.formulario import (
    LARGO_MAXIMO_DESCRIPCION,
    FormularioInvalido,
    leer_monto,
)
from family_expense_bot.extraction.parser import (
    ANTIGUEDAD_MAXIMA,
    NOTA_NO_ES_GASTO,
    NOTA_SIN_FECHA,
)
from family_expense_bot.extraction.schema import Confianza, GastoExtraido

LARGO_MAXIMO_TEXTO = 300
"""Sobra para un gasto. Un texto más largo trae varios, y se lee uno por vez."""

CampoDudoso = Literal["monto", "categoria", "fecha", "persona", "ingreso"]


class Duda(BaseModel):
    model_config = ConfigDict(frozen=True)

    campo: CampoDudoso
    motivo: str


class Propuesta(BaseModel):
    """Lo leído, listo para que la persona lo revise. No es un gasto todavía."""

    model_config = ConfigDict(frozen=True)

    monto: str | None
    categoria: str
    fecha: date | None
    descripcion: str
    bolsillo: str | None
    """Solo si el texto lo dijo ("del fondo"), igual que en el formulario."""

    dudas: tuple[Duda, ...]


def leer_texto(crudo: str) -> str:
    texto = " ".join(crudo.split())
    if not texto:
        raise FormularioInvalido("Escribe qué gastaste (ej. 18 del almuerzo)")
    if len(texto) > LARGO_MAXIMO_TEXTO:
        raise FormularioInvalido(
            f"Es muy largo (máximo {LARGO_MAXIMO_TEXTO} caracteres). Escribe un gasto por vez."
        )
    return texto


def proponer(gasto: GastoExtraido, taxonomia: Taxonomia, hoy: date) -> Propuesta:
    dudas = [
        # "de el monto" es del chat, que comparte ese texto con n8n.
        Duda(campo="monto", motivo=n.texto.replace(" de el ", " del "))
        for n in gasto.notas_de("monto")
    ]
    monto: str | None = None
    if gasto.monto is None:
        dudas = [Duda(campo="monto", motivo="No encontré el monto. Escríbelo tú.")]
    else:
        try:
            monto = f"{leer_monto(str(gasto.monto)):.2f}"
        except FormularioInvalido:
            dudas = [Duda(campo="monto", motivo="No pude usar ese monto. Escríbelo tú.")]

    for nota in gasto.notas_de("categoria"):
        if nota.texto == NOTA_NO_ES_GASTO:
            motivo = "Parece una devolución o un ingreso, no un gasto."
            dudas.append(Duda(campo="ingreso", motivo=motivo))
        elif gasto.categoria == taxonomia.fallback:
            motivo = "Ninguna categoría encajó del todo."
            dudas.append(Duda(campo="categoria", motivo=motivo))
        else:
            dudas.append(Duda(campo="categoria", motivo=nota.texto))

    fecha = gasto.fecha
    if fecha is not None and (fecha > hoy or hoy - fecha > ANTIGUEDAD_MAXIMA):
        fecha = None
        motivo = "Esa fecha está en el futuro o tiene más de un año. Elige otra."
        dudas.append(Duda(campo="fecha", motivo=motivo))
    else:
        dudas += [
            Duda(campo="fecha", motivo=n.texto)
            for n in gasto.notas_de("fecha")
            if n.texto != NOTA_SIN_FECHA  # "Hoy" se ve al confirmar: avisarlo siempre es ruido.
        ]

    if gasto.atribuido_a != gasto.remitente:
        de_quien = taxonomia.etiquetas[gasto.atribuido_a]
        motivo = f"Parece un gasto de {de_quien}. En la app queda a tu nombre."
        dudas.append(Duda(campo="persona", motivo=motivo))
    elif gasto.confianza_atribuido_a is Confianza.BAJA:
        motivo = "No queda claro quién lo paga. En la app queda a tu nombre."
        dudas.append(Duda(campo="persona", motivo=motivo))

    destino = taxonomia.bolsillo_de(gasto.categoria, gasto.texto_original)
    propio = taxonomia.bolsillo_de(gasto.categoria, "")
    return Propuesta(
        monto=monto,
        categoria=gasto.categoria,
        fecha=fecha,
        descripcion=_descripcion(gasto.descripcion, taxonomia),
        bolsillo=destino if destino != propio else None,
        dudas=tuple(dudas),
    )


def fue_corregido(leido: GastoExtraido, guardado: GastoExtraido) -> bool:
    """Si la persona cambió algo de lo leído. Los mismos campos que mide el chat."""
    return any(
        getattr(leido, campo) != getattr(guardado, campo)
        for campo in ("monto", "categoria", "fecha", "atribuido_a")
    )


def _descripcion(crudo: str, taxonomia: Taxonomia) -> str:
    """Sin marcadores de bolsillo: van en su campo, y en el texto le ganarían a la persona."""
    texto = crudo
    for bolsillo in taxonomia.bolsillos:
        for marcador in (*bolsillo.marcadores, *bolsillo.marcadores_otros):
            texto = re.sub(rf"[\s,]*\b{re.escape(marcador)}\b", "", texto, flags=re.IGNORECASE)
    return " ".join(texto.split()).strip(" ,")[:LARGO_MAXIMO_DESCRIPCION].strip()
