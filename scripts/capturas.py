"""Genera las capturas de la Mini App del README, con datos sintéticos.

Levanta la app real (`crear_app`) sobre una base temporal con gastos inventados
y la abre en Chrome headless con un `Telegram.WebApp` falso, que firma su
initData con un token de prueba. Ningún dato sale de `.env` ni de la base real.

    pip install pillow
    python scripts/capturas.py            # escribe docs/img/mini-app.png y .gif
    python scripts/capturas.py --oscuro   # el tema oscuro: docs/img/mini-app-oscuro.png
    python scripts/capturas.py --servir 8792   # la deja abierta en /demo/sueldo, hasta Ctrl+C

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
from collections.abc import Sequence
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlencode

import uvicorn
from fastapi import FastAPI
from fastapi.responses import HTMLResponse

from family_expense_bot.app.api import ServiciosApp, crear_app
from family_expense_bot.extraction.categorias import cargar_taxonomia
from family_expense_bot.extraction.schema import Confianza, GastoExtraido
from family_expense_bot.storage.repository import (
    IngresoNuevo,
    RepositorioGastos,
    RepositorioIngresos,
    crear_engine,
)

RAIZ = Path(__file__).resolve().parents[1]
SALIDA = RAIZ / "docs" / "img"
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
TOKEN = "123456:token-de-prueba"
ID_DEMO = 42
HOY = date(2026, 10, 20)
ESQUEMA = "dark" if "--oscuro" in sys.argv else "light"
ANCHO, ALTO = 390, 844

GASTOS_SINTETICOS = [
    ("85.40", "alimentacion", "supermercado", 3),
    ("22.00", "transporte", "gasolina", 6),
    ("45.00", "deudas_cuotas", "cuota de la tarjeta", 10),
    ("18.50", "comida_fuera", "almuerzo", 8),
    ("35.00", "entretenimiento", "cine", 12),
    ("110.00", "ropa", "zapatos", 15),
    ("40.00", "personal", "curso de inglés", 2),
]

INGRESO_SINTETICO = IngresoNuevo(
    monto=Decimal("150.00"),
    categoria="trabajo_extra",
    subcategoria=None,
    persona="demian",
    fecha=HOY.replace(day=9),
    descripcion="diseño de un logo",
)

# Escenas: qué hace la página antes de la captura. Corre cuando la app ya cargó.
ESCENAS = {
    "sueldo": "",
    "puedo": """
        tab('puedo'); $('p-monto').value = '45'; cat('p', 'entretenimiento');
        $('form-puedo').requestSubmit();""",
    "registrar": """
        tab('registrar'); $('g-monto').value = '12.50'; $('g-descripcion').value = 'almuerzo';
        cat('g', 'comida_fuera');""",
    "confirmar": """
        tab('registrar'); $('g-monto').value = '12.50'; $('g-descripcion').value = 'almuerzo';
        cat('g', 'comida_fuera'); $('form-gasto').requestSubmit();""",
    "ingreso": """
        tab('registrar'); document.querySelector('#modo [data-modo=ingreso]').click();
        $('i-monto').value = '80,50'; $('i-descripcion').value = 'venta de una silla';
        document.querySelector('#i-cats [data-cat=venta]').click();""",
    "historial": "tab('gastos');",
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


def _stub(escena: str) -> str:
    # Sin animaciones ni transiciones: Chrome headless podría sacar la foto a mitad de una.
    return f"""<style>
*, *::before, *::after {{ animation: none !important; transition: none !important; }}
</style>
<script>
window.Telegram = {{ WebApp: {{
  initData: {json.dumps(_init_data())}, initDataUnsafe: {{ user: {{ first_name: "Demo" }} }},
  colorScheme: {json.dumps(ESQUEMA)},
  ready() {{}}, expand() {{}}, onEvent() {{}},
  MainButton: {{ setText() {{ return this; }}, show() {{ return this; }}, hide() {{ return this; }},
                 showProgress() {{}}, hideProgress() {{}}, onClick() {{}} }},
  HapticFeedback: {{ notificationOccurred() {{}}, selectionChanged() {{}} }},
}} }};
window.addEventListener("load", () => {{
  const tab = (n) => document.querySelector(`nav [data-tab=${{n}}]`).click();
  const $ = (id) => document.getElementById(id);
  const cat = (f, n) => document.querySelector(`#${{f}}-cats [data-cat=${{n}}]`).click();
  const esperar = setInterval(() => {{
    if (document.body.dataset.lista !== "1") return;
    clearInterval(esperar);
    {ESCENAS[escena]}
  }}, 50);
}});
</script>"""


def _sembrar(url: str) -> RepositorioGastos:
    repo = RepositorioGastos(crear_engine(url))
    for monto, categoria, descripcion, dia in GASTOS_SINTETICOS:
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


def crear_demo(carpeta: Path) -> FastAPI:
    """La app real sobre una base nueva en `carpeta`, con la página de prueba en `/demo/...`."""
    url = f"sqlite:///{carpeta / 'demo.db'}"
    repo = _sembrar(url)
    ingresos = RepositorioIngresos(crear_engine(url))
    ingresos.guardar(INGRESO_SINTETICO, registrado_por=ID_DEMO)
    app = crear_app(
        ServiciosApp(
            repositorio=repo,
            ingresos_extra=ingresos,
            taxonomia=cargar_taxonomia(),
            bot_token=TOKEN,
            usuarios={ID_DEMO: "demian"},
            ingresos={"demian": Decimal("1200")},
            hoy=lambda: HOY,
        )
    )
    pagina = RAIZ / "src/family_expense_bot/app/static/index.html"
    sdk = '<script src="https://telegram.org/js/telegram-web-app.js"></script>'

    @app.get("/demo/{escena}", response_class=HTMLResponse)
    def demo(escena: str) -> str:
        return pagina.read_text("utf-8").replace(sdk, _stub(escena))

    # Chrome headless no achica la ventana a menos de ~500 px: la app va en un
    # iframe del ancho de un celular y después se recorta.
    @app.get("/marco/{escena}", response_class=HTMLResponse)
    def marco(escena: str) -> str:
        return (
            '<body style="margin:0"><iframe src="/demo/' + escena + '" '
            f'style="border:0;width:{ANCHO}px;height:{ALTO}px"></iframe></body>'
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


def main(argumentos: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description="Capturas de la Mini App con datos inventados.")
    parser.add_argument("--oscuro", action="store_true", help="el tema oscuro")
    parser.add_argument("--servir", type=_puerto, metavar="PUERTO", help="solo dejarla abierta")
    opciones = parser.parse_args(argumentos)
    if opciones.servir is not None:
        servir(opciones.servir)
        return

    from PIL import Image  # solo para las capturas: `--servir` no lo necesita

    with tempfile.TemporaryDirectory() as tmp:
        app = crear_demo(Path(tmp))
        puerto = _puerto_libre()
        servidor = uvicorn.Server(uvicorn.Config(app, port=puerto, log_level="warning"))
        threading.Thread(target=servidor.run, daemon=True).start()
        while not servidor.started:
            time.sleep(0.05)

        SALIDA.mkdir(parents=True, exist_ok=True)
        cuadros = []
        for escena in ESCENAS:
            ruta = Path(tmp) / f"{escena}.png"
            subprocess.run(
                [
                    CHROME,
                    "--headless=new",
                    "--hide-scrollbars",
                    f"--window-size={ANCHO + 400},{ALTO}",
                    "--force-device-scale-factor=2",
                    "--virtual-time-budget=4000",
                    f"--screenshot={ruta}",
                    f"http://127.0.0.1:{puerto}/marco/{escena}",
                ],
                check=True,
                capture_output=True,
            )
            cuadros.append(Image.open(ruta).convert("RGB").crop((0, 0, 2 * ANCHO, 2 * ALTO)))
        servidor.should_exit = True

    # PNG: las pantallas lado a lado. GIF: las mismas, una tras otra.
    margen = 24
    mosaico = Image.new(
        "RGB",
        (len(cuadros) * (cuadros[0].width + margen) + margen, cuadros[0].height + 2 * margen),
        "#1f211c" if ESQUEMA == "dark" else "#d5d8cf",
    )
    for i, c in enumerate(cuadros):
        mosaico.paste(c, (margen + i * (c.width + margen), margen))
    if ESQUEMA == "dark":
        mosaico.save(SALIDA / "mini-app-oscuro.png", optimize=True)
        print(f"Listo: {SALIDA / 'mini-app-oscuro.png'}")
        return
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
