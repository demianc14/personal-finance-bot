# Mini App

[← README](../README.md) · [Decisiones](decisiones.md) · [Presupuesto](presupuesto.md) · [Calidad](calidad.md) · [Evaluación](evaluacion.md) · [Mini App](mini-app.md) · [n8n](../n8n/README.md)

![La Mini App pantalla por pantalla, con datos inventados](img/mini-app.gif)

![Mi sueldo, un bolsillo, ¿Puedo?, escribirlo con palabras, el monto de un gasto, la confirmación, el historial y el reparto del sueldo, lado a lado](img/mini-app.png)

Capturas generadas con `scripts/capturas.py`: la app real, sobre una base temporal con gastos inventados.

## Qué es

Una **Telegram Mini App**: una página que se abre desde el botón de menú del
mismo bot. Abajo tiene un menú con cuatro botones:

- **Mi sueldo:** la pantalla principal. El número grande es lo que queda por
  gastar en el mes. Debajo va cada bolsillo, con lo que queda y una barra que se
  vacía, y al final la meta de ahorro. Los números salen del mismo
  `resumen_presupuesto` de `/presupuesto`. Al tocar un bolsillo se ve cuánto
  llevas gastado, en cuántos gastos y en qué categorías se fue: el alto de cada una es lo que se gastó en ella. Desde ahí
  se anota un gasto o se pregunta "¿puedo?" sin volver a elegir el bolsillo.
- **¿Puedo?:** bolsillo, categoría y monto, y la respuesta de `evaluar_gasto`:
  "Sí", "Espera" o "No". Es la misma regla del ritmo que `/puedo`. Como no hay
  texto libre, **no pasa por el LLM** ni gasta cuota. No guarda nada. Si el
  bolsillo no alcanza pero el fondo sí, ofrece probar con el fondo.
- **+ (Anotar):** un paso por pantalla: de dónde sale, la categoría, el monto y el
  detalle. Mientras se escribe el monto se ve cuánto quedaría en el bolsillo,
  salvo al editar o si la fecha es de otro mes: ahí no sería exacto.
  También se puede **escribir con tus palabras** (ver abajo).
  Después vienen "Revisar" y "Sí, guardar". La **subcategoría** es opcional
  ("Tipti" dentro de Alimentación), y la app sugiere las que ya usaste en esa
  categoría. **Otros** pide de qué bolsillo sale. Si el gasto hace cruzar el
  80% o el 100% del bolsillo, llega una [alerta](presupuesto.md#alertas) al
  chat del bot.
- **Historial:** tus últimos 60 gastos y 60 ingresos, juntos y agrupados por
  día. Los ingresos llevan un "+". Si una de las dos listas llega llena, dice
  desde dónde pueden faltar. Al tocar un movimiento se ve completo, y desde ahí
  se **edita** o se **borra**. Un gasto cuya categoría ya no está activa solo se
  puede borrar.

**Tu sueldo, dentro de la app.** La primera vez pregunta cómo te llamas (propone el
nombre de Telegram) y qué quieres saber. Para repartir el sueldo pide cuánto te
pagan al mes, uno o dos días de pago, y cuánto va a cada bolsillo, de 5 en 5 y
sumando 100%. Después se cambia desde "Repartir", en Mi sueldo.

- Antes de guardar dice desde qué mes vale. Desde el día 25, un cambio es para el
  mes siguiente, igual que el sueldo que llega esos días.
- El día de pago, al abrir la app, pregunta si llegó. Se reparte tal cual, o se
  pone otro monto, que vale solo para ese mes. "Todavía no me llega" lo deja para
  la próxima vez que se abra.
- Si no pones nada, siguen valiendo el sueldo de `.env` y el reparto del yaml.

Las reglas completas están en [Presupuesto](presupuesto.md#sueldo-y-reparto-en-la-app).

**Qué dice el número grande.** Suma lo que queda en los bolsillos que se gastan
(Necesarios, Lujos y Fondo personal) y resta los gastos sin bolsillo, como la
mesada: esa plata ya salió del sueldo. Un bolsillo pasado también resta. El
ahorro no se suma, y su fila dice "Meta de ahorro" porque la app no sabe si lo
apartaste.

**Los avisos de cada bolsillo.** "Vas más rápido que el mes" sale cuando la parte
gastada del bolsillo es mayor que la parte del mes que ya pasó. "Te pasaste",
cuando se gastó más de lo asignado.

**Diseño.** Fondo rosa, un solo bloque blanco dividido en partes, un tono más
fuerte y un botón principal. La letra es Gabarito, y la sirve la propia app
([licencia](../src/family_expense_bot/app/static/gabarito-OFL.md)). Hay un solo
tema, claro, aunque Telegram esté en oscuro. Está hecha desde 360 px de ancho, y
sin animación si el celular pide reducir el movimiento.

**Con tus palabras.** En **+** hay un campo para escribir "18 del almuerzo ayer".
Es la única parte de la app que usa el LLM: `/api/gastos/leer` pasa el texto por
el mismo `extraer` del chat, así que el código verifica igual (el monto tiene que
estar escrito, la categoría tiene que existir). Lo leído llega lleno a la
confirmación, con las dudas en un bloque que se toca para cambiarlas. **Nada se
guarda sin "Sí, guardar".**

- Si falta el monto, si la fecha no puede ser o si es "otros" sin bolsillo, va
  directo a ese paso.
- Si parece una devolución o un ingreso, avisa y ofrece "Anotar un ingreso" con el
  monto ya puesto. Lee solo gastos, uno por vez.
- Si el texto dice que pagó otra persona, avisa: en la app todo queda a nombre de
  quien la abre.
- Cada "Leer" es una llamada a Gemini y el texto va a Google, igual que en el
  chat. Si falla, demora o se acaba la cuota, lo escrito se queda en el campo y
  los cuadros siguen funcionando. Sin `GEMINI_API_KEY`, el campo no aparece.

**Ingresos extra.** Un trabajo puntual, un bono o un regalo se anotan desde
**+**, con "Anotar un ingreso", y siguen el mismo flujo que un gasto: Revisar,
"Sí, guardar", y después editar o borrar desde el historial. Se **suman al
ingreso fijo** en el mes de su fecha y se reparten con los mismos porcentajes que
el sueldo, así que los bolsillos, "¿puedo?" y `/presupuesto` en el chat los
ven. Las categorías viven en `config/categories.yaml` (`ingresos:`), y no hay
"sueldo" a propósito: ya es el ingreso fijo, y registrarlo lo contaría dos
veces.

**Editar y borrar sin perder historia.** Editar abre el detalle con el gasto
cargado, y guardar pasa por "Revisar" y "Sí, guardar", como un gasto nuevo. En
la base, el gasto viejo queda anulado con el motivo `editado →
#<nuevo>` y se guarda uno nuevo, todo en una sola transacción
(`RepositorioGastos.reemplazar`): si algo falla, no cambia nada. Borrar pide "Sí,
borrar" y anula el gasto sin eliminar la fila. Solo aparecen y se pueden tocar
los gastos que registraste tú y que son tuyos: un gasto de la etapa familiar
atribuido a otra persona no está en la lista, y el servidor lo rechaza aunque
alguien mande su id.

**Si se corta la conexión al guardar o borrar.** Si no llega respuesta en 20
segundos, o se cae la red, la app no sabe si el cambio se hizo. Lo dice así y
deja un solo botón, "Ver mi historial", para no anotar lo mismo dos veces. También
manda al historial si lo que se quería editar o borrar ya no existe.

Es otra capa de I/O, igual que el bot: las rutas (`src/family_expense_bot/app/api.py`)
no tienen lógica de negocio. Lo único nuevo es `extraction/formulario.py`, que
valida el formulario con las reglas del chat:

| Regla del chat | En el formulario |
|---|---|
| Nada se guarda sin el sí | "Revisar" muestra el resumen y no guarda; solo "Sí, guardar" escribe. El servidor exige `confirmado: true` y vuelve a validar todo. Un doble toque guarda una sola vez |
| La atribución por defecto nunca es `alta` | La app es el presupuesto personal de quien la abre: todo gasto es suyo, sin "¿de quién es?". No es deducir: registrar en tu app es decirlo. Un `atribuido_a` en el cuerpo se ignora, así que no se puede cargar un gasto a otra persona |
| "Del fondo" se dice, no se deduce | Es un interruptor explícito ("Sacarlo de mi fondo personal"), que agrega el marcador del yaml al texto guardado. `bolsillo_de` lo resuelve al leer, igual que en el chat |
| `otros` no tiene bolsillo | El formulario exige elegir uno (Necesarios, Lujos o Fondo personal). Se guarda igual que "del fondo": como marcador en el texto (`marcadores_otros` del yaml, ej. "de lujos"), y se resuelve al leer |
| Solo categorías activas | La lista no trae las `candidata: true`, y el servidor las rechaza |
| Montos verificados | El teclado de la app solo deja escribir hasta seis enteros, un punto y dos decimales. El servidor vuelve a revisar el formato: dígitos y hasta dos decimales, con **coma o punto** para los centavos (`12,50` o `12.50`). Sin separador de miles: `1,200` se rechaza en vez de adivinar si son mil doscientos o uno con veinte |

**Identidad sin login.** Telegram le entrega a la Mini App un `initData`
firmado con el token del bot. El servidor verifica la firma (HMAC-SHA256,
algoritmo oficial), rechaza las de más de 24 h y pasa el ID por la misma
allowlist de `TELEGRAM_USUARIOS`. La página en sí no trae datos: abierta en
un navegador común solo dice que se abre desde el bot. Tampoco los traen los
archivos de `/static`, que se sirven sin identidad: son el código, los estilos y
la letra. Esa ruta solo entrega `.css`, `.mjs` y `.woff2` de su carpeta.

**El reporte de calidad no se infla.** Los gastos del formulario se guardan
con `origen = formulario` y **no** se registran en `extracciones`. Ahí nadie
leyó nada con el LLM, y contarlos subiría el acierto directo sin que el modelo
haya acertado nada.

Los que se escriben con palabras sí cuentan (`origen = palabras`). Cada lectura se
registra **al leer**, sin confirmar, y pasa a confirmada al guardar: una que se
abandona también queda en la medición. Si se corrigió algo lo calcula el servidor,
comparando lo leído con lo guardado. Las lecturas que esperan el sí viven en
memoria: si la app se reinicia justo ahí, el gasto se guarda igual, pero esa lectura
queda como no confirmada.

## Cómo está hecha

JavaScript sin framework ni compilación, en `src/family_expense_bot/app/static/`:

| Archivo | Qué hace |
|---|---|
| `index.html` | El esqueleto: el contenedor, el menú y el aviso de abrirla desde el bot |
| `estilos.css` | Colores, letra y piezas visuales |
| `logica.mjs` | Montos en centavos, ritmo del mes, nombres y fechas. Sin pantalla |
| `flujo.mjs` | Los pasos de ¿puedo?, de un gasto y de un ingreso. Sin pantalla |
| `palabras.mjs` | El campo para escribir un gasto con tus palabras |
| `red.mjs` | Las llamadas al servidor y qué decir cuando fallan. Sin pantalla |
| `piezas.mjs` | Botones, iconos, teclado de montos, espera y animación |
| `sueldo.mjs` | Mi sueldo y un bolsillo |
| `camino.mjs` | ¿Puedo? completo, y anotar hasta el monto |
| `detalle.mjs` | El detalle, la confirmación y lo guardado |
| `historial.mjs` | La lista, un movimiento y borrarlo |
| `app.mjs` | Arranque, menú y botón Atrás de Telegram |
| `gabarito.woff2`, `gabarito-OFL.md` | La letra y su licencia |

Los tres módulos sin pantalla se prueban con node (`tests/js/`), y `pytest` los
corre. Por qué está dividida así: [decisiones](decisiones.md#pantallas-de-la-mini-app-26-dic-2026).

### Verla sin Telegram

```bash
python scripts/capturas.py --servir 8792      # la deja abierta hasta Ctrl+C
```

Abre `http://127.0.0.1:8792/demo/sueldo` en el navegador. Es la app real con un
Telegram falso y una base temporal con gastos inventados: se puede anotar, editar
y borrar, y al cerrarla no queda nada. Solo responde en esta máquina, y no lee
`.env` ni la base real. En vez de `sueldo` se puede poner otra escena: `bolsillo`,
`puedo`, `anotar`, `confirmar`, `historial` o `reparto`.

Las capturas necesitan Pillow y Google Chrome:

```bash
python scripts/capturas.py                    # docs/img/mini-app.png y .gif
python scripts/capturas.py --extremos /tmp/x  # a 360 px, con montos y textos muy largos
```

`--extremos` prueba montos de `$123,456.78`, un texto de 200 letras sin espacios y
un bolsillo pasado. Deja las fotos en esa carpeta y falla si algo se sale de lado.

## Puesta en marcha (una sola vez por Mac)

Cada paso tiene su comprobación. Si un paso no se cumple, la app no abre, y el
síntoma es siempre el mismo: el botón del bot lleva a una página que no carga.

| # | Paso | Comprobación |
|---|---|---|
| 1 | Instalar Tailscale (`brew install --cask tailscale`), abrirlo e iniciar sesión | `tailscale status` muestra la Mac |
| 2 | OrbStack con arranque al iniciar sesión: `orb config set app.start_at_login true` | `orb status` → `Running` |
| 3 | `docker compose up -d` | `docker compose ps`: `app` en `(healthy)` y `curl 127.0.0.1:8080` → 200 |
| 4 | `tailscale funnel --bg 8080`. La primera vez pide activar HTTPS y Funnel en la consola de Tailscale | `tailscale funnel status` muestra `proxy http://127.0.0.1:8080` |
| 5 | Poner esa URL (`https://<mac>.<tailnet>.ts.net/`) en `APP_URL` del `.env` y correr `docker compose up -d bot` (con `restart` no relee el `.env`) | `docker compose logs bot` → `Mini App verificada: responde en APP_URL` |
| 6 | Que la Mac no se duerma enchufada: `sudo pmset -c sleep 0` | `pmset -g custom`, en `AC Power` → `sleep 0` |

**Al actualizar a una versión con columnas nuevas** (la última: `subcategoria`,
10-nov-2026), el bot y la app no arrancan y piden `--migrar`. Primero un
respaldo, después la migración, y recién ahí se levanta todo.

Las pantallas nuevas (26-dic-2026) no cambian la base: para ellas alcanza con
`docker compose up -d --build`, sin `--migrar`.

`--migrar` también cubre **tablas nuevas** (las últimas: `estados_cuenta`,
`movimientos` y `conciliaciones`, 12-nov-2026): las crea vacías, sin tocar las
que ya hay, e imprime sus nombres. Para una tabla nueva no es obligatoria,
porque el bot y la app la crean solos al arrancar; por eso una versión que solo
trae tablas arranca sin pedir nada. El respaldo conviene igual.

```bash
docker compose down
cp data/processed/gastos.db data/processed/gastos.respaldo-$(date +%Y%m%d-%H%M%S).db
docker compose run --rm bot --migrar          # agrega solo lo que falta (tablas y columnas); dos veces no hace nada
docker compose up -d --build
```

Sin Docker, los pasos 2 y 3 se reemplazan por `family-expense-bot --app` y el
bot en otra terminal (`family-expense-bot --migrar` antes, solo si la base es de
antes de la app).

Los pasos 2, 4 y 6 quedan guardados: después de reiniciar o despertar la Mac,
todo vuelve solo, con la misma URL. Lo único que hay que tener abierto es la
app de Tailscale.

### Si la Mini App no abre

El bot revisa `APP_URL` al arrancar y avisa por Telegram si no carga. Para
encontrar la falla, se recorre la tabla de arriba **de abajo hacia arriba**:

```bash
docker context show                                # tiene que decir orbstack
docker compose logs bot | grep "Mini App"          # qué vio el bot al arrancar
grep ^APP_URL .env                                 # ¿es la URL de ts.net? (trycloudflare = mal)
tailscale funnel status                            # ¿sigue el proxy a 8080?
docker compose ps                                  # ¿app healthy?
orb status                                         # ¿OrbStack prendido?
```

Casos ya vistos:

- **9-nov-2026: no abría.** `APP_URL` seguía en el túnel rápido de cloudflared
  de octubre, Tailscale nunca se había instalado y OrbStack estaba apagado. La
  documentación daba por hecho el paso 4. Desde entonces existe esta tabla y
  el bot marca cualquier `*.trycloudflare.com` como problema, aunque responda.
- **10-nov-2026: "el bot está apagado".** Eran tres cosas a la vez:
  - **Docker Desktop se instaló y se quedó con Docker.** Puso su contexto
    (`desktop-linux`) como el activo, y `docker` dejó de ver los contenedores de
    OrbStack: parecía que no había nada corriendo. Se arregla con `docker context
    use orbstack`. También dejó `"credsStore": "desktop"` en `~/.docker/config.json`,
    y sin Docker Desktop abierto `docker compose build` falla con
    `docker-credential-desktop not found`; se arregla cambiándolo a `osxkeychain`.
    Lo más simple es no tener los dos: este proyecto usa OrbStack.
  - **Se cortó la red** a las 11:23 y el bot quedó trabado en errores de DNS
    (`Temporary failure in name resolution`), aunque el contenedor seguía
    "Up". Reiniciarlo (`docker compose up -d`) lo destraba.
  - **Al desinstalar Docker Desktop quedaron enlaces rotos** en
    `~/.docker/cli-plugins/` (apuntan a `Docker.app`), así que `docker compose`
    dejó de existir ("unknown command"). Mientras tanto se puede usar el de
    OrbStack: `~/.orbstack/bin/docker-compose`. Y si el llavero de macOS no
    acepta la clave, el build falla en "error getting credentials"; la imagen
    base es pública, así que alcanza con `docker pull python:3.12-slim` y
    construir con `DOCKER_BUILDKIT=0 docker build -t family-expense-bot:local .`
    usando una config de Docker sin `credsStore`.
  - **Ojo con el orden al migrar:** `run` no acepta `--no-build`, y si la
    migración no corre, el bot nuevo no arranca y lo dice: "No arranco: …
    le faltan: gastos.subcategoria". Es lo esperado; se corre `--migrar` y se
    levanta de nuevo.
  - **Tailscale estaba detenido** (`tailscale status` → `Tailscale is stopped`),
    así que la URL pública no llegaba a la Mac aunque la app respondiera en
    local. Se arregla abriendo la app de Tailscale y conectándola; `funnel --bg`
    vuelve solo.

## Hosting y limitaciones

La app sale a internet por **Tailscale Funnel**: la URL es fija y no hace falta
un dominio propio. `--bg` deja la configuración guardada en Tailscale, así que
sobrevive a reinicios y a la Mac dormida sin tocar `APP_URL`. Por qué Funnel y
no otra cosa: [decisiones](decisiones.md#hosting).

Limitaciones:

- **Funciona solo con la Mac prendida.** La base vive ahí a propósito: los
  datos no salen de la máquina. La contracara es que no hay app sin Mac.
- **Con la Mac dormida no hay app**, pero al despertar vuelve sola, con la
  misma URL. Antes, con el túnel rápido de cloudflared, la URL cambiaba en cada
  arranque y moría con cada siesta de la Mac (error 1033).
- **Si `APP_URL` cambia**, con Docker hay que correr `docker compose up -d bot`:
  `restart` no vuelve a leer el `.env`.
- **Una app caída no se nota hasta tocar el botón**, así que el bot la revisa al
  arrancar: pide `APP_URL` por la URL pública (tres intentos, 10 s entre cada
  uno) y, si no carga o es un túnel rápido de cloudflared, avisa por Telegram
  a la allowlist. El chat sigue funcionando igual. En Docker, `docker compose
  ps` muestra la app como `unhealthy` si deja de responder.
- **Con batería la Mac se duerme igual**, y mientras duerme no hay app.
- **El bot y la app son dos procesos sobre el mismo SQLite.** Con una persona
  registrando a mano alcanza (SQLite serializa las escrituras), pero no es
  para muchos usuarios.
- **La versión n8n no tiene app.** La app lee y escribe la base de Python. No
  cambia ninguna regla del presupuesto, así que la paridad no se toca.
- **El historial muestra los últimos 60 gastos y los últimos 60 ingresos**, sin
  filtro por mes ni búsqueda.
- **Muestra menos números que la app anterior.** Ya no están el porcentaje
  del ingreso de cada bolsillo ni en qué día del mes vas ("día 20 de 31"). El
  porcentaje sigue en `/presupuesto`.
- **No hay tema oscuro.** La app se ve clara aunque Telegram esté en oscuro.
- **Editar crea un gasto nuevo**, con `origen = formulario` aunque el original
  haya entrado por el chat. El reporte de calidad no cambia hacia atrás: la
  lectura del LLM ya quedó medida en `extracciones` cuando se confirmó.
- **Los ingresos extra solo existen en la app y en el bot de Python.** La
  versión n8n no los ve: su presupuesto sigue saliendo solo del fijo.
- **Un ingreso no se reparte distinto.** Siempre 30/30/20/20; no hay forma de
  mandar un regalo entero al ahorro.
- **La subcategoría solo existe en la app.** El chat no la pide y el LLM nunca
  la llena; el presupuesto y el bot la ignoran. Va en el export CSV.
