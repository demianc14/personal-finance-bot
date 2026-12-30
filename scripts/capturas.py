"""Genera las capturas de la Mini App del README, con datos sintéticos.

Levanta la app real (`crear_app`) sobre una base temporal con gastos inventados
y la abre en Chrome headless con un `Telegram.WebApp` falso, que firma su
initData con un token de prueba. Ningún dato sale de `.env` ni de la base real.

    pip install pillow
    python scripts/capturas.py            # escribe docs/img/mini-app.png y .gif
    python scripts/capturas.py --extremos CARPETA   # a 360 px, con montos y textos muy largos
    python scripts/capturas.py --servir 8792   # la deja abierta en /demo/sueldo, hasta Ctrl+C

Cada foto espera a llegar a su pantalla; si una escena se queda a medio camino,
el script falla. `--extremos` falla si algo se sale de lado, y no toca `docs/img/`.
`--servir` no necesita Pillow ni Chrome. Las capturas requieren Google Chrome
instalado (la ruta de macOS es el default; `CHROME=...` la cambia).
"""

import argparse
import contextlib
import hashlib
import hmac
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from typing import TYPE_CHECKING, Any
from urllib.parse import urlencode

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse

from family_expense_bot.app.api import ServiciosApp, crear_app
from family_expense_bot.dashboard.plan import Planes
from family_expense_bot.extraction.categorias import cargar_taxonomia
from family_expense_bot.extraction.schema import Confianza, GastoExtraido
from family_expense_bot.storage.repository import (
    IngresoNuevo,
    RepositorioExtracciones,
    RepositorioGastos,
    RepositorioIngresos,
    crear_engine,
)
from family_expense_bot.storage.sueldos import RepositorioSueldos, SueldoFijo

if TYPE_CHECKING:
    from PIL.Image import Image as Foto

RAIZ = Path(__file__).resolve().parents[1]
SALIDA = RAIZ / "docs" / "img"
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
TOKEN = "123456:token-de-prueba"
ID_DEMO = 42
HOY = date(2026, 10, 20)
ANCHO, ALTO = 390, 844
ANCHO_MINIMO = 360
"""El celular más angosto en el que nada se puede salir: a este ancho van los extremos."""


@dataclass(frozen=True)
class Datos:
    """Lo que hay en la base de la demo. Todo inventado."""

    sueldo: Decimal
    gastos: Sequence[tuple[str, str, str, int]]
    """Monto, categoría, descripción y día del mes."""

    ingreso: IngresoNuevo
    leido: Mapping[str, str | None] = field(default_factory=dict)
    """Lo que "lee" la IA falsa, siempre lo mismo. Las capturas nunca llaman a Gemini."""

    nombre: str | None = "Demo"
    """None = la app se abre por primera vez, sin nombre ni sueldo puestos."""

    dia_de_pago: int = HOY.day - 5
    """Antes de hoy no hay pago por confirmar; si es hoy, la app pregunta."""


class IAFalsa:
    def __init__(self, leido: Mapping[str, str | None]) -> None:
        self._respuesta = {
            "monto": "18",
            "categoria": "comida_fuera",
            "fecha": HOY.replace(day=HOY.day - 1).isoformat(),
            "quien_paga": None,
            "descripcion": "almuerzo",
            "confianza_monto": "alta",
            "confianza_categoria": "alta",
            "confianza_fecha": "alta",
            "confianza_quien_paga": "alta",
        } | dict(leido)

    def completar_json(self, prompt: str, schema: dict[str, object]) -> str:
        return json.dumps(self._respuesta)


SINTETICOS = Datos(
    sueldo=Decimal("1200"),
    gastos=[
        ("85.40", "alimentacion", "supermercado", 3),
        ("22.00", "transporte", "gasolina", 6),
        ("45.00", "deudas_cuotas", "cuota del préstamo", 10),
        ("18.50", "comida_fuera", "almuerzo", 8),
        ("35.00", "entretenimiento", "cine", 12),
        ("110.00", "ropa", "zapatos", 15),
        ("40.00", "personal", "curso de inglés", 2),
    ],
    ingreso=IngresoNuevo(
        monto=Decimal("150.00"),
        categoria="trabajo_extra",
        subcategoria=None,
        persona="demian",
        fecha=HOY.replace(day=9),
        descripcion="diseño de un logo",
    ),
)

LARGA = "supercalifragilistico" * 9 + "supercalifr"  # 200 letras sin un espacio
EXTREMOS = Datos(
    sueldo=Decimal("500000"),
    gastos=[
        ("123456.78", "ropa", LARGA, 20),
        ("98765.43", "entretenimiento", "concierto", 20),  # deja pasado el bolsillo de Lujos
        ("123456.78", "deudas_cuotas", "cuota del préstamo", 19),
        ("9876.54", "alimentacion", "supermercado", 18),
        ("9876.54", "transporte", "gasolina", 18),
        ("9876.54", "educacion", "matrícula", 17),
        ("9876.54", "mascotas", "veterinario", 17),
        ("9876.54", "hogar", "licuadora", 16),
        ("12345.67", "mesada", "mesada", 15),
    ],
    ingreso=IngresoNuevo(
        monto=Decimal("123456.78"),
        categoria="trabajo_extra",
        subcategoria="s" * 40,
        persona="demian",
        fecha=HOY,
        descripcion=LARGA[::-1],
    ),
    leido={
        "monto": "123456.78",
        "descripcion": LARGA,
        "confianza_monto": "baja",
        "confianza_categoria": "baja",
        "confianza_fecha": "baja",
        "confianza_quien_paga": "baja",
    },
)

# Escenas: qué se toca antes de la captura, y el título que confirma que se llegó.
_A_ANOTAR = """
    await toca("Anotar"); await toca("Lujos"); await toca("Comida fuera"); await teclea("12.50");"""
_CON_PALABRAS = """
    await toca("Anotar"); await escribe("Escríbelo con tus palabras", "18 del almuerzo ayer");"""
ESCENAS = {
    "sueldo": ("", "Hola, Demo"),
    "bolsillo": ('await toca("Lujos");', "Lujos"),
    "puedo": (
        """
    await toca("¿Puedo?"); await toca("Lujos"); await toca("Entretenimiento");
    await teclea("45"); await toca("Ver si puedo");""",
        "Espera",
    ),
    "palabras": (_CON_PALABRAS, "¿Qué gastaste?"),
    "anotar": (_A_ANOTAR, "Comida fuera"),
    "confirmar": (
        _A_ANOTAR
        + """
    await toca("Seguir"); await escribe("¿Qué fue?", "almuerzo"); await toca("Revisar");""",
        "¿Guardo este gasto?",
    ),
    "historial": ('await toca("Historial");', "Historial"),
    "reparto": ('await toca("Repartir");', "Reparte tu sueldo de $1,200"),
}

# Van aparte, con los datos de `EXTREMOS` y fuera del README.
_AL_MOVIMIENTO = f'await toca("Historial"); await toca("{LARGA}");'
ESCENAS_EXTREMAS = {
    "sueldo": ("", "Hola, Demo"),
    "bolsillo": ('await toca("Necesarios");', "Necesarios"),
    "pasado": ('await toca("Lujos");', "Lujos"),
    "historial": ('await toca("Historial");', "Historial"),
    "movimiento": (_AL_MOVIMIENTO, LARGA),
    "detalle": (_AL_MOVIMIENTO + 'await toca("Editar");', "Ropa"),
    "confirmar": (
        _AL_MOVIMIENTO + 'await toca("Editar"); await toca("Revisar");',
        "¿Guardo los cambios?",
    ),
    "palabras": (_CON_PALABRAS, "¿Qué gastaste?"),
    "leido": (
        f"""
    await toca("Anotar");
    await escribe("Escríbelo con tus palabras", "me devolvieron 123456.78 {"x" * 250}");
    await toca("Leer");""",
        "¿Guardo este gasto?",
    ),
}

_NOMBRE_LARGO = "W" * 40
_A_LOS_DIAS = """
    await toca("Me llamo así"); await toca("Cómo repartir"); await teclea("999999.99");
    await toca("Seguir"); await toca("30"); await toca("31");"""
PRIMERA_VEZ = replace(EXTREMOS, nombre=None)
ESCENAS_PRIMERA_VEZ = {
    "nombre": ("", "¿Cómo te llamas?"),
    "preguntas": (
        f"""
    await escribe("Tu nombre", "{_NOMBRE_LARGO}"); await toca("Me llamo así");""",
        f"Hola, {_NOMBRE_LARGO}. ¿Qué quieres saber?",
    ),
    "cuanto": (
        """
    await toca("Me llamo así"); await toca("Cómo repartir"); await teclea("999999.99");""",
        "¿Cuánto te pagan al mes?",
    ),
    "dias": (_A_LOS_DIAS, "¿Qué día te pagan?"),
    "reparto_nuevo": (
        _A_LOS_DIAS + 'await toca("Seguir"); await toca("Más Lujos");',
        "Reparte tu sueldo de $999,999.99",
    ),
}
DIA_DE_PAGO = replace(EXTREMOS, nombre=_NOMBRE_LARGO, dia_de_pago=HOY.day)
ESCENAS_DE_PAGO = {
    "pago": ("", f"{_NOMBRE_LARGO}, llegó tu sueldo"),
    "otro_monto": ('await toca("Me pagaron otro monto");', "¿Cuánto te pagaron?"),
    "pospuesto": ('await toca("Todavía no me llega");', f"Hola, {_NOMBRE_LARGO}"),
    "listo": ('await toca("Repartirlo"); await toca("Usar este reparto");', "Listo"),
}


def _init_data() -> str:
    """Firmado como lo firmaría Telegram, con el token de prueba."""
    campos = {
        "auth_date": str(int(datetime.now(UTC).timestamp())),
        "user": json.dumps({"id": ID_DEMO, "first_name": "Demo"}),
    }
    data_check_string = "\n".join(f"{k}={campos[k]}" for k in sorted(campos))
    clave = hmac.new(b"WebAppData", TOKEN.encode(), hashlib.sha256).digest()
    firma = hmac.new(clave, data_check_string.encode(), hashlib.sha256).hexdigest()
    return urlencode({**campos, "hash": firma})


def _stub(toques: str, titulo: str) -> str:
    # Sin animaciones ni transiciones: Chrome headless podría sacar la foto a mitad de una.
    return f"""<style>
*, *::before, *::after {{ animation: none !important; transition: none !important; }}
</style>
<script>
window.Telegram = {{ WebApp: {{
  initData: {json.dumps(_init_data())}, initDataUnsafe: {{ user: {{ first_name: "Demo" }} }},
  ready() {{}}, expand() {{}}, onEvent() {{}},
  HapticFeedback: {{ notificationOccurred() {{}} }},
}} }};
window.addEventListener("load", async () => {{
  const espera = async (buscar) => {{
    for (;;) {{
      const nodo = buscar();
      if (nodo) return nodo;
      await new Promise((listo) => setTimeout(listo, 20));
    }}
  }};
  const texto = (nodo) => nodo.getAttribute("aria-label") ?? nodo.textContent;
  const toca = async (dice) => (await espera(() => {{
    const botones = [...document.querySelectorAll("button:enabled")];
    return botones.find((b) => texto(b) === dice) ?? botones.find((b) => texto(b).startsWith(dice));
  }})).click();
  const teclea = async (monto) => {{
    for (const tecla of monto) await toca(tecla === "." ? "Punto" : tecla);
  }};
  const escribe = async (rotulo, valor) => {{
    const campo = await espera(() => [...document.querySelectorAll("label")]
      .find((l) => l.textContent === rotulo)?.querySelector("input"));
    campo.value = valor;
    campo.dispatchEvent(new Event("input"));
  }};
  await espera(() => document.body.dataset.lista === "1");
  {toques}
  await espera(() => document.querySelector("h1")?.textContent === {json.dumps(titulo)});
  await document.fonts.ready;
  // Lo que se sale de lado puede quedar escondido por un `overflow`: se busca pieza por pieza.
  // (Un campo de texto se desplaza por dentro: no cuenta.)
  const seSale = [...document.querySelectorAll("body :not(input)")]
    .filter((n) => n.clientWidth && n.scrollWidth > n.clientWidth)
    .map((n) => `${{n.tagName.toLowerCase()}}.${{n.className}}`);
  const ancho = document.documentElement.scrollWidth;
  const body = JSON.stringify({{ ancho, seSale }});
  await fetch("/llego" + location.pathname, {{ method: "POST", body }});
}});
</script>"""


def _sembrar(url: str, gastos: Sequence[tuple[str, str, str, int]]) -> RepositorioGastos:
    repo = RepositorioGastos(crear_engine(url))
    for monto, categoria, descripcion, dia in gastos:
        repo.guardar(
            GastoExtraido(
                monto=Decimal(monto),
                categoria=categoria,
                fecha=HOY.replace(day=dia),
                atribuido_a="demian",
                descripcion=descripcion,
                texto_original=descripcion,
                remitente="demian",
                confianza_monto=Confianza.ALTA,
                confianza_categoria=Confianza.ALTA,
                confianza_fecha=Confianza.ALTA,
                confianza_atribuido_a=Confianza.ALTA,
            ),
            registrado_por=ID_DEMO,
        )
    return repo


def _puerto_libre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def crear_demo(
    carpeta: Path,
    datos: Datos = SINTETICOS,
    escenas: Mapping[str, tuple[str, str]] = ESCENAS,
    ancho: int = ANCHO,
) -> FastAPI:
    """La app real sobre una base nueva en `carpeta`, con la página de prueba en `/demo/...`.

    En `app.state.medidas` queda lo que midió cada escena al llegar a su pantalla.
    """
    url = f"sqlite:///{carpeta / 'demo.db'}"
    repo = _sembrar(url, datos.gastos)
    ingresos = RepositorioIngresos(crear_engine(url))
    ingresos.guardar(datos.ingreso, registrado_por=ID_DEMO)
    taxonomia = cargar_taxonomia()
    sueldos = RepositorioSueldos(crear_engine(url))
    if datos.nombre is not None:
        sueldos.guardar_nombre("demian", datos.nombre)
        Planes(taxonomia, {}, sueldos).guardar(
            "demian",
            HOY,
            HOY.replace(day=1),
            {b.nombre: b.porcentaje for b in taxonomia.bolsillos},
            SueldoFijo(monto=datos.sueldo, dias=(datos.dia_de_pago,)),
        )
    app = crear_app(
        ServiciosApp(
            repositorio=repo,
            ingresos_extra=ingresos,
            taxonomia=taxonomia,
            bot_token=TOKEN,
            usuarios={ID_DEMO: "demian"},
            sueldos=sueldos,
            hoy=lambda: HOY,
            cliente=IAFalsa(datos.leido),
            extracciones=RepositorioExtracciones(crear_engine(url)),
        )
    )
    app.state.medidas = {}
    pagina = RAIZ / "src/family_expense_bot/app/static/index.html"
    sdk = '<script src="https://telegram.org/js/telegram-web-app.js"></script>'

    @app.get("/demo/{escena}", response_class=HTMLResponse)
    def demo(escena: str) -> str:
        if escena not in escenas:
            raise HTTPException(404, f"No existe esa escena. Hay: {', '.join(escenas)}")
        return pagina.read_text("utf-8").replace(sdk, _stub(*escenas[escena]))

    @app.post("/llego/demo/{escena}")
    async def llego(escena: str, peticion: Request) -> None:
        app.state.medidas[escena] = await peticion.json()

    # Chrome headless no achica la ventana a menos de ~500 px: la app va en un
    # iframe del ancho de un celular y después se recorta.
    @app.get("/marco/{escena}", response_class=HTMLResponse)
    def marco(escena: str) -> str:
        return (
            '<body style="margin:0"><iframe src="/demo/' + escena + '" '
            f'style="border:0;width:{ancho}px;height:{ALTO}px"></iframe></body>'
        )

    return app


def _puerto(texto: str) -> int:
    if not texto.isdecimal() or not 1 <= int(texto) <= 65535:
        raise argparse.ArgumentTypeError("el puerto es un número de 1 a 65535")
    return int(texto)


class _Servidor(uvicorn.Server):
    """Avisa cuando el puerto ya es suyo, no antes."""

    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        await super().startup(sockets)
        if self.started:
            url = f"http://127.0.0.1:{self.config.port}/demo/sueldo"
            print(f"Abierta en {url} (Ctrl+C para cerrar)", flush=True)


def servir(puerto: int) -> None:
    """Deja la app abierta con datos inventados, solo en esta máquina, hasta Ctrl+C."""
    with socket.socket() as s:
        if s.connect_ex(("127.0.0.1", puerto)) == 0:
            sys.exit(f"El puerto {puerto} está ocupado: prueba con otro.")
    with tempfile.TemporaryDirectory() as tmp, contextlib.suppress(KeyboardInterrupt):
        app = crear_demo(Path(tmp))
        _Servidor(uvicorn.Config(app, host="127.0.0.1", port=puerto, log_level="warning")).run()


def _fotografiar(
    datos: Datos, escenas: Mapping[str, tuple[str, str]], ancho: int
) -> tuple[dict[str, "Foto"], dict[str, Any]]:
    """Una foto por escena, todas a la vez, y lo que midió cada una."""
    from PIL import Image  # solo para las capturas: `--servir` no lo necesita

    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        carpeta = Path(tmp)
        app = crear_demo(carpeta, datos, escenas, ancho)
        puerto = _puerto_libre()
        servidor = uvicorn.Server(uvicorn.Config(app, port=puerto, log_level="warning"))
        threading.Thread(target=servidor.run, daemon=True).start()
        while not servidor.started:
            time.sleep(0.05)

        def foto(escena: str) -> "Foto":
            ruta = carpeta / f"{escena}.png"
            subprocess.run(
                [
                    CHROME,
                    "--headless=new",
                    "--hide-scrollbars",
                    "--force-prefers-reduced-motion",
                    f"--user-data-dir={carpeta / escena}",  # sin esto no corren varios a la vez
                    f"--window-size={ancho + 400},{ALTO}",
                    "--force-device-scale-factor=2",
                    "--virtual-time-budget=4000",
                    f"--screenshot={ruta}",
                    f"http://127.0.0.1:{puerto}/marco/{escena}",
                ],
                check=True,
                capture_output=True,
                timeout=60,
            )
            return Image.open(ruta).convert("RGB").crop((0, 0, 2 * ancho, 2 * ALTO))

        try:
            with ThreadPoolExecutor(len(escenas)) as hilos:
                fotos = dict(zip(escenas, hilos.map(foto, escenas), strict=True))
        finally:
            servidor.should_exit = True
        # Sin esto, una escena que se quedó a medio camino saldría como si nada.
        if faltan := escenas.keys() - app.state.medidas.keys():
            sys.exit(f"No llegaron a su pantalla: {', '.join(sorted(faltan))}")
        return fotos, app.state.medidas


def medir_extremos(carpeta: Path) -> None:
    """Montos y textos muy largos en el celular más angosto. Falla si algo se sale de lado."""
    # Las del plan guardan algo en el camino: cada una va con su propia base.
    tandas = [
        (EXTREMOS, ESCENAS_EXTREMAS),
        *((PRIMERA_VEZ, {n: e}) for n, e in ESCENAS_PRIMERA_VEZ.items()),
        *((DIA_DE_PAGO, {n: e}) for n, e in ESCENAS_DE_PAGO.items()),
    ]
    fotos: dict[str, Foto] = {}
    medidas: dict[str, Any] = {}
    with ThreadPoolExecutor(4) as hilos:
        for nuevas, medido in hilos.map(lambda t: _fotografiar(*t, ANCHO_MINIMO), tandas):
            fotos |= nuevas
            medidas |= medido
    carpeta.mkdir(parents=True, exist_ok=True)
    for escena, foto in fotos.items():
        foto.save(carpeta / f"{escena}.png")
        medida = medidas[escena]
        print(f"{escena}: {medida['ancho']} px", *medida["seSale"])
    if any(m["ancho"] != ANCHO_MINIMO or m["seSale"] for m in medidas.values()):
        sys.exit(f"Algo se sale a {ANCHO_MINIMO} px.")


def main(argumentos: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Capturas de la Mini App con datos inventados.")
    modo = parser.add_mutually_exclusive_group()
    modo.add_argument("--servir", type=_puerto, metavar="PUERTO", help="solo dejarla abierta")
    modo.add_argument(
        "--extremos",
        type=Path,
        metavar="CARPETA",
        help=f"medir a {ANCHO_MINIMO} px con montos y textos muy largos; deja las fotos ahí",
    )
    opciones = parser.parse_args(argumentos)
    if opciones.servir is not None:
        servir(opciones.servir)
        return
    if opciones.extremos is not None:
        medir_extremos(opciones.extremos)
        return

    from PIL import Image

    fotos, _ = _fotografiar(SINTETICOS, ESCENAS, ANCHO)
    cuadros = list(fotos.values())
    SALIDA.mkdir(parents=True, exist_ok=True)

    # PNG: las pantallas lado a lado. GIF: las mismas, una tras otra.
    margen = 24
    mosaico = Image.new(
        "RGB",
        (len(cuadros) * (cuadros[0].width + margen) + margen, cuadros[0].height + 2 * margen),
        "#f4bfcf",
    )
    for i, c in enumerate(cuadros):
        mosaico.paste(c, (margen + i * (c.width + margen), margen))
    mosaico.save(SALIDA / "mini-app.png", optimize=True)

    chicos = [c.resize((ANCHO, ALTO), Image.Resampling.LANCZOS) for c in cuadros]
    chicos[0].save(
        SALIDA / "mini-app.gif",
        save_all=True,
        append_images=chicos[1:],
        duration=2200,
        loop=0,
        optimize=True,
    )
    print(f"Listo: {SALIDA / 'mini-app.png'} y {SALIDA / 'mini-app.gif'}")


if __name__ == "__main__":
    main()
