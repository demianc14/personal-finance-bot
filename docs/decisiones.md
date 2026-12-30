# Decisiones y limitaciones

[← README](../README.md) · [Decisiones](decisiones.md) · [Presupuesto](presupuesto.md) · [Calidad](calidad.md) · [Evaluación](evaluacion.md) · [Mini App](mini-app.md) · [n8n](../n8n/README.md)

Cómo cambió el proyecto, cómo se decide si un gasto es confiable, cómo se guarda, y lo que no resuelve.

## Cómo cambió el proyecto

| Fecha | Etapa | Qué cambió |
|---|---|---|
| 21-sep | Bot familiar | La idea: que mis papás registren gastos en Telegram como ya los escriben ("200 dólares mercado"), sin aprender una herramienta nueva. Fases 0 a 4 en dos días. |
| 25-sep | Atribución | Un gasto no es solo "en qué": también es "de quién". Aparece `atribuido_a` y la regla de que el LLM cita la frase y el código decide el parentesco. |
| 28-sep | Segunda implementación | El mismo problema con un agente en n8n, para medir qué se gana y qué se pierde cuando el LLM decide el flujo. |
| 15-oct | Presupuesto personal | El reparto 30/30/20/20 de mi propio ingreso. El bot deja de ser solo un registro de la familia y pasa a ser también mi herramienta de finanzas. |
| 16-oct | ¿Puedo gastar esto? | La consulta antes de gastar, con la regla del ritmo del mes calculada por código. |
| 20-oct | Hallazgo de adopción | Mis papás no usan Telegram, y para ellos registrar gastos así es más tedioso que lo que ya hacen: llevan sus finanzas en Excel, con plantillas propias de presupuesto y gastos. El bot no les sirve. |
| 20-oct → | App personal | El usuario real soy yo. El núcleo (verificación, presupuesto, "¿puedo?") sigue igual, con una interfaz para el celular encima. |
| 12-nov | Esquema de la conciliación | Tres tablas nuevas (`estados_cuenta`, `movimientos`, `conciliaciones`) con las reglas dentro de la base. Detalle en [Almacenamiento](#almacenamiento). |
| 14-nov | Ingesta de estados de cuenta | Un CSV del banco entra completo y verificado al centavo, o no entra. El formato de cada banco y las reglas de `tipo` son config. Detalle, límites y mensajes en [Conciliación](conciliacion.md). |
| 11-nov | Nombre nuevo | El repo pasa de `family-expense-bot` a `personal-finance-bot`, y entra la conciliación de estados de cuenta: captura verificada, conciliación en SQL y análisis en Power BI. |
| 26-dic | Pantallas nuevas | La Mini App cambia de diseño y se organiza alrededor del sueldo. Es la primera de cinco etapas; las tres primeras van antes que el resto de la conciliación. Detalle en [Pantallas de la Mini App](#pantallas-de-la-mini-app-26-dic-2026). |

**Por qué cambió el nombre, y qué no cambió.** "Family" quedó de la primera
etapa; hoy el usuario soy yo. Se renombró solo el repo de GitHub, que redirige
el nombre viejo. El paquete `family_expense_bot` y el comando
`family-expense-bot` **no** se renombran: tocaría todos los imports, el
`Dockerfile`, la imagen y el proyecto de `docker compose` que ya corre en la
Mac, y los comandos de cada doc, sin nada visible a cambio. Tampoco cambia la
versión n8n, que está congelada. El tag `v1.0-bot-familiar` conserva su nombre:
es historia.

**Por qué se cerró la etapa familiar.** No fue un problema técnico. Desde el
principio, el plan listaba como limitación que el sistema dependía de que
alguien de la familia efectivamente usara el bot. La fricción de instalar
Telegram estaba documentada desde el día uno (ver [Decisiones y
limitaciones](#plataforma-modelo-y-limitaciones)), pero el problema real era otro.
El objetivo era "no pedirles que aprendan una herramienta nueva", y para ellos
la herramienta conocida no es el chat, es su Excel. Un bot que reemplaza a una
planilla que funciona es una herramienta nueva, por muy natural que sea
escribirle.

**Qué se conserva.** Todo lo documentado acá sigue funcionando y con tests: la
verificación por campo, la confirmación humana, el reporte de calidad, el
presupuesto y la versión n8n. La taxonomía sigue teniendo a la familia,
porque la atribución ("esto lo pagó la casa") también importa en las
finanzas de una sola persona.

### Versiones: hasta dónde llegó cada una (27-dic-2026)

| Versión | Hasta dónde llegó | Su limitación |
|---|---|---|
| [1.0](https://github.com/demianc14/personal-finance-bot/releases/tag/v1.0-bot-familiar) | El bot familiar: un gasto escrito como en un chat, verificado y confirmado. | Mis papás no usan Telegram y ya tenían su Excel. |
| [1.1](https://github.com/demianc14/personal-finance-bot/releases/tag/v1.1-mini-app) | La primera Mini App personal: bolsillos, "¿puedo?" y un formulario. | Un gasto mal anotado no se corregía desde la app, y no se sabía cuánto fallaba el LLM. |
| [1.2](https://github.com/demianc14/personal-finance-bot/releases/tag/v1.2-conciliacion) | El LLM medido contra 104 mensajes, alertas, editar y borrar, ingresos extra y la base de la conciliación (CSV y el PDF de Pichincha). | Sabe cuánto queda del presupuesto, pero no cuándo cobro ni cuánto debo en la tarjeta: no responde si me alcanza hasta el próximo sueldo. La conciliación solo se usa por comandos. |
| [2.0](https://github.com/demianc14/personal-finance-bot/releases/tag/v2.0-pantallas-nuevas) | Las pantallas nuevas, organizadas alrededor del sueldo. | Las reglas y los datos son los de la 1.2: el sueldo sigue en `.env` y la tarjeta todavía no está. |
| [2.1](https://github.com/demianc14/personal-finance-bot/releases/tag/v2.1-con-tus-palabras) | Anotar con tus palabras dentro de la app, con la misma verificación del chat. | Lee un gasto por vez, y solo gastos: un ingreso lo reconoce por unas pocas frases y se anota a mano. |
| 2.2 | El sueldo, los días de pago y el reparto se ponen en la app, y el día de pago pregunta si llegó. | Todavía no sabe cuánto debes en la tarjeta. n8n sigue con el sueldo de su `.env`. |

**El alcance de la 2.** Que la app responda una pregunta: después de pagar la
tarjeta, ¿me alcanza hasta el próximo sueldo? El sueldo ya está en la app. Faltan
la tarjeta y leer el estado de cuenta de la tarjeta. El orden está en el [roadmap](../ROADMAP.md#mini-app-por-etapas).

**El alcance de la 3: fuera de Telegram.** Una web para el celular, antes que una
app de iOS. La real la abre solo su dueño, y cualquiera puede probar una demo con
datos inventados. Abrirla a otras personas con sus propios datos queda fuera: cambia
el inicio de sesión, la seguridad y la parte legal. Hoy la identidad la da Telegram y
el servidor es una Mac, así que la web pide un inicio de sesión propio y otro
hosting.

**Una posibilidad, sin decidir: un chat sobre tu dinero.** Preguntar "¿en qué se me
fue más este mes?" y recibir la respuesta con números que calcula el código. No se
construye mientras siga la regla de no hacer agentes en este repo, y no daría
consejos de inversión.

## Cómo se decide si un gasto es confiable

El LLM propone; el sistema verifica. La confianza que un modelo se asigna a
sí mismo no es evidencia: dice "alta" con la misma soltura cuando acierta que
cuando inventa. Por eso cada campo pasa por una regla determinista:

| Campo | Verificación | Si falla |
|---|---|---|
| monto | El número debe aparecer **literalmente** en el mensaje | confianza `baja` |
| monto | Debe ser positivo | se descarta |
| categoría | Debe existir en `config/categories.yaml` | cae en `otros`, confianza `baja` |
| fecha | No puede estar en el futuro ni tener más de un año | confianza `baja` |
| fecha | Si el mensaje no la menciona, se asume hoy | confianza `media` |
| atribución | Si el mensaje no dice de quién es, se asume quien escribe | confianza `media` |
| atribución | Otra persona solo se acepta si el mensaje la nombra | confianza `baja` |
| atribución | `casa` solo se acepta si el mensaje lo dice explícitamente | confianza `baja` |

Todo lo que no quede en `alta` se le muestra a la persona antes de guardar,
siempre con una nota que explica por qué. `GastoExtraido` es inmutable.

## Dos dimensiones: en qué y de quién

Cada gasto tiene una **categoría** (en qué se gastó) y una **atribución** (a
quién le corresponde el costo). Son independientes, y las dos viven en
`config/categories.yaml`, no en el código.

**La atribución es quién asume el costo**, no quién pagó en la caja ni quién
se beneficia. "Pagué la pensión de mi hija" nombra a la beneficiaria pero no
dice de qué bolsillo salió la plata, así que queda en duda. `casa` es el gasto
compartido 50/50 entre los papás, y **nunca se deduce**: ni de quién escribe,
ni del tipo de gasto. Solo cuenta si el mensaje lo dice ("gasto de la casa").

**Los parentescos dependen de quién habla.** "Mi hermana" escrito por el hijo
es la hija de la familia; escrito por la mamá es una tía, que no está en la
lista. Por eso el yaml tiene una tabla de cómo cada remitente llama a cada
persona, y el mapa de ID de Telegram → rol vive en `.env` (`TELEGRAM_USUARIOS`),
porque los IDs son datos personales.

**El LLM cita; el código resuelve.** Al principio el LLM elegía el rol
directamente. Contra `gemini-3.5-flash-lite` eso fallaba siempre en un caso:
"mi hija pagó 45 de ropa con su plata", escrito por la mamá o por el papá,
nunca llegaba al rol `hermana`. El nombre del rol contradice el parentesco,
y ni una descripción en prosa, ni una tabla explícita de parentescos en el
prompt, ni reescribir el ejemplo del prompt lo corrigieron. En cambio, "mi
esposo" → `papa` funcionó en todos los intentos, porque ahí el nombre no
contradice nada.

Ahora el LLM solo copia la frase ("mi hija"), igual que copia el monto, y el
código la resuelve con la tabla del yaml. Con ese diseño, esta batería salió
10 de 10 contra el modelo real:

| Quien escribe | Mensaje | Resultado |
|---|---|---|
| mamá | mi hija pagó 45 de ropa con su plata | `hermana`, alta |
| papá | mi hija pagó 45 de ropa con su plata | `hermana`, alta |
| mamá | mi esposo pagó 60 de zapatos con su plata | `papa`, alta |
| hijo | mi ñaña pagó 30 del cine con su plata | `hermana`, alta |
| hijo | mi hermana pagó 45 de ropa con su plata | `hermana`, alta |
| mamá | mi hermana pagó 45 de ropa con su plata | `mama`, baja (es una tía) |
| papá | 300 de la pensión de mi hija | `papa`, baja (beneficiaria, no pagadora) |
| mamá | 80 de gasolina, gasto de la casa | `casa`, alta |
| papá | 300 de pensión | `papa`, baja |
| mamá | 200 dólares supermercado | `mama`, media (asumido) |

Son 10 mensajes corridos una vez: muestran que el caso que fallaba ya no
falla, no son una tasa de acierto. La tasa real sale del reporte de calidad
con uso real. Efecto secundario bueno: al LLM ya no le llega quién escribe
ni quiénes son la familia.

**Corregir la atribución cuesta un toque.** La confirmación trae botones para
cambiar a quién corresponde el gasto sin reescribir el mensaje. Eso importa
porque el caso más común (el súper, que suele ser de la casa) es justo el que
el valor por defecto atribuye mal.

**Categorías candidatas.** `salud` y `servicios` están en el yaml marcadas
`candidata: true`: el LLM no las ve y el parser no las acepta hasta que la
familia las confirme. Así no entra ningún dato real bajo una categoría que
después podría desaparecer.

## Flujo de confirmación

1. Llega el mensaje. Si el ID de Telegram no está autorizado, se ignora en
   silencio y se loguea (nunca se llama al LLM por un desconocido).
2. El bot responde "Leyendo tu mensaje..." al instante, para que nadie se
   quede mirando un chat mudo.
3. Se extrae con un límite de 45 s impuesto por el bot (una extracción normal
   toma ~3 s). Si se pasa, si se agota la cuota del LLM o si falla cualquier
   otra cosa, se avisa con el motivo. El bot nunca muere por eso.
4. Se muestra lo entendido, con ❓ en cada campo dudoso y las notas que lo
   explican. Debajo, "Sí, guardar" / "No", y una fila para cambiar a quién
   corresponde el gasto. Cambiarlo no guarda: vuelve a mostrar el resumen,
   con ✏️ en lo corregido, y espera el sí.
5. **Solo al tocar "Sí, guardar" se escribe en la base.** Si dice que no, se
   descarta y se le pide reescribirlo. Si guardar falla después del sí (por
   ejemplo, un monto que no entra en la base), se avisa y el intento cuenta
   como no confirmado: nunca un "sí" sin respuesta.
6. **Editar un mensaje no crea otro gasto.** Telegram entrega las ediciones
   como mensajes; antes, corregir un typo pedía confirmar de nuevo y podía
   duplicar el gasto. Ahora el bot avisa que no cambia nada por ediciones.

Los botones obedecen la misma allowlist que los mensajes: en un grupo, nadie
de afuera puede confirmar ni descartar el gasto de otro. Y dentro de la
familia, cada gasto lo confirma solo quien lo escribió: si otro toca los
botones, le sale un aviso y la confirmación sigue intacta esperando a su
dueño. (Antes, ese clic la reescribía como "descartado".)

Las extracciones sin confirmar viven en memoria, nunca en disco. Si el bot se
reinicia, un botón viejo ya no guarda nada: responde como descartado.

## Almacenamiento

Solo se guardan gastos **confirmados por una persona**; las extracciones sin
confirmar viven en memoria y se descartan si se rechazan. Decisiones del
esquema (`src/family_expense_bot/storage/`):

- **Montos en centavos, como enteros.** En punto flotante, `0.1 + 0.2` no da
  `0.3`; sumar gastos de una familia durante un año arrastraría ese error.
- **Nada se borra.** `anular()` marca el gasto con fecha y motivo. El historial
  queda auditable, que es lo mínimo cuando es dinero de otras personas.
- **Se guarda cómo se extrajo cada gasto** (la confianza por campo y si hubo
  corrección manual). Es el insumo del reporte de calidad de la Fase 4.
- **Quien registra y a quien se atribuye son columnas distintas.** La mamá
  puede registrar un gasto de la hija.
- **El esquema se verifica al arrancar.** `create_all` crea tablas nuevas pero
  no agrega columnas a las existentes, así que una base vieja arrancaría normal
  y se caería en el primer insert, en medio de una conversación. Ahora el bot
  no arranca y dice qué columnas faltan. Las columnas agregadas después de
  tener datos reales (`origen` y `subcategoria`) tienen migración: `--migrar`
  las agrega con su default, y correrla dos veces no hace nada.
- **Se guarda por dónde entró cada gasto** (`origen`: `chat` o `formulario`).
  Todo lo anterior a la Mini App queda como `chat`.
- **Editar es anular y crear otro** (10-nov-2026). Sobrescribir el gasto era
  más simple, pero borraba qué decía antes. Así, el viejo queda anulado con el
  motivo `editado → #<nuevo>`, y lo que el reporte ya ignora (los anulados)
  sigue funcionando sin cambios.
- **La subcategoría es una etiqueta libre, no taxonomía** (10-nov-2026). Las
  categorías deciden el bolsillo y viven en el yaml público; dejar que la app
  cree categorías habría puesto lógica del presupuesto en la base. La
  subcategoría no decide nada, así que puede escribirse libre. Va fuera del
  contrato de extracción (`GastoExtraido`): no es algo que el LLM lea, y
  meterla ahí habría roto la paridad con n8n sin aportar nada.
- **Los ingresos extra se suman al fijo, no lo reemplazan** (10-nov-2026).
  Reemplazarlo era más fiel, pero el mes arrancaría en $0 hasta registrar el
  sueldo, y "¿puedo?" diría que no a todo. Van en su propia tabla, no en
  `gastos`: un ingreso no tiene bolsillo, atribución ni confianza del LLM.

### Esquema de la conciliación (12-nov-2026)

Tres tablas: `estados_cuenta` (un archivo importado), `movimientos` (sus
líneas) y `conciliaciones` (un movimiento unido a un gasto). Guardan lo que
dice el banco, no gastos: un movimiento solo se vuelve gasto por el flujo de
confirmación de siempre.

- **El mismo archivo no entra dos veces, salvo que el anterior esté anulado.**
  `hash_archivo` (SHA-256) es único con un índice parcial
  (`WHERE anulado_en IS NULL`). Un único estricto era más simple, pero un
  estado importado con el banco mal configurado no se podría corregir nunca:
  como nada se borra, el archivo quedaría bloqueado para siempre.
- **Cada movimiento tiene un `tipo`**: `debito`, `credito`, `comision`,
  `interes` o `pago`, con un `CHECK` sobre los valores. Lo asigna la ingesta
  con reglas por banco en `config/bancos.yaml`, nunca el LLM. Separa el costo
  del banco (comisiones e intereses) y el pago de la tarjeta de lo que sí es
  gasto, sin tener que adivinarlo después por la descripción.
- **La conciliación es uno a uno y solo contra gastos.** Dos índices únicos
  parciales: un movimiento y un gasto solo pueden estar en un par vigente, y
  anular el par libera a los dos. Queda fuera lo que no es uno a uno: los pagos
  partidos (un cargo que son varios gastos, o un gasto pagado en dos cargos) y
  los créditos del banco contra la tabla `ingresos`. Esos movimientos quedan
  como "sin registrar". Es una limitación elegida: así "ningún movimiento
  conciliado dos veces" lo garantiza la base y no el código que la usa.
- **Los centavos son enteros de verdad.** SQLite guarda `12.5` en una columna
  `INTEGER` sin quejarse, así que los montos llevan
  `CHECK (typeof(...) = 'integer')`. Los movimientos van con signo (negativo si
  sale plata) y no pueden ser cero.
- **Las llaves foráneas se activan en cada conexión.** SQLite las ignora salvo
  que cada conexión mande `PRAGMA foreign_keys=ON`; un listener lo hace al
  conectar, también en los tests de la API.
- **Las tablas nuevas se crean solas al arrancar** (`create_all`), igual que
  pasó con `ingresos`; `--migrar` también las crea. La verificación de esquema
  ahora exige, además de las columnas, los índices únicos: sin ellos la base
  aceptaría el mismo archivo o el mismo par dos veces sin avisar.
- **El invariante de saldo no vive en el esquema.** Saldo anterior + créditos
  − débitos = saldo final lo verifica la ingesta antes de guardar nada.

### Reglas de cruce (14-nov-2026)

La primera versión (PR #25) eran tres reglas en orden, cada una sobre lo que
dejó libre la anterior: `monto_y_fecha`, `monto_3_dias` y `monto_y_descripcion`
(±10 días y descripción parecida). Se congelaron en `c7694f0` y se midieron una
vez. Una revisión encontró cuatro fallos y las cambió el mismo día: lo vigente
está en la sección siguiente. De la primera versión siguen en pie:

- **Solo cruzan los débitos.** Comisión, interés, pago de tarjeta y todo lo que
  entra quedan fuera: no son un gasto registrado. Una devolución no cruza ni
  deshace el par de la compra.
- **Descripción parecida = dos palabras en común, o una si es distintiva.** Las
  palabras van sin tildes, sin números y con cuatro letras o más. "Distintiva"
  es que no está en `palabras_genericas` de `config/bancos.yaml` (compra, pago,
  débito, tienda...). La lista se escribió antes de medir y no se tocó después.
- **Empate: no se une ninguno.** Un par mal unido esconde un gasto sin
  registrar; uno sin unir solo queda pendiente. `--conciliar` dice cuántos
  movimientos quedaron así.
- **Los candidatos y el parecido salen de SQL; la decisión, de Python.** La
  consulta trae los pares posibles (monto, tipo, ventana, parecido con una
  función registrada en la conexión) y `resolver` decide. Es una función pura,
  sin base, con sus tests.

### Reglas de cruce: revisión del 14-nov-2026

Cuatro fallos reproducidos en las reglas de la PR #25. Los casos entraron al set
sintético y el criterio de éxito se escribió antes de tocar las reglas (commit
`99a42c4`); el detalle y la medición están en
[conciliacion.md](conciliacion.md#revisión-de-las-reglas-criterio-congelado).

- **El cruce mira todos los movimientos libres; el mes solo filtra lo que se
  muestra** (B8). Antes, `--conciliar 2026-03` solo veía los cargos de marzo, y
  el del 30 de marzo se llevaba el gasto del 1 de abril antes de que el cargo
  del 1 de abril pudiera competir. Ahora compiten siempre todos, y los pares de
  otros meses se guardan en la misma corrida. La alternativa era calcular todo y
  guardar solo los del mes: se descartó porque un cargo quedaría reservado para
  un gasto sin que el par esté guardado en ninguna parte.
- **`monto_y_fecha` y `monto_3_dias` se deciden juntas, por menor distancia
  total** (B6). Con el mismo gasto todos los días y el banco cobrando un día
  después, decidir primero "misma fecha" une cada cargo con el gasto del día
  siguiente y deja uno suelto. Ahora, en cada grupo de cargos y gastos del mismo
  monto a tres días o menos, se elige la asignación uno a uno que une más pares
  y, entre esas, la que suma menos días. Ya no vale "cada regla corre sobre lo
  que dejó libre la anterior" para estas dos: el nombre de la regla sale después,
  de la distancia de cada par.
- **Es un problema de asignación y se resuelve exacto, con el algoritmo
  húngaro, escrito en `reglas.py`.** Un criterio par por par (el más cercano, la
  elección mutua) no puede dar la respuesta de B6, porque lo mejor para el
  conjunto no es lo mejor para cada cargo. El algoritmo húngaro da el óptimo
  exacto, es determinista y cabe en una función de 40 líneas; no se agregó
  ninguna dependencia. Los grupos son chicos (un monto en días vecinos): un mes
  entero del mismo monto, 30 cargos, se resuelve dentro de un test normal.
- **Desempates, en orden: palabras distintivas en común y después el orden de
  las fechas.** El orden de fechas se expresa como "menor suma de días al
  cuadrado": dos gastos del lunes y martes cobrados el miércoles y jueves suman
  4 días en orden o cruzados, pero 8 contra 10 al cuadrado. Con una función
  estrictamente convexa, descruzar dos pares siempre baja la suma, así que gana
  la asignación que respeta el orden. Sin este desempate ese caso, que es de
  todos los días, quedaría sin unir.
- **Si la mejor asignación no es única, no se une nadie del grupo.** Se
  comprueba prohibiendo cada par de la mejor asignación y resolviendo de nuevo:
  si sale otra igual de buena, hay dos respuestas. Se abstiene el grupo entero y
  no solo la parte dudosa: es más simple de explicar y de verificar, y cuesta
  recall, no precisión.
- **Gemelos: solo con la misma fecha y la misma descripción** (B5). La premisa
  anterior era que dos cargos del mismo monto y fecha son intercambiables, así
  que daba igual cuál se quedaba con el gasto y bastaba el orden del archivo.
  **Es falsa cuando son de comercios distintos:** el cargo que sobra es justo el
  que se va a proponer como gasto sin registrar, y si se une el equivocado se
  propone el comercio equivocado y el par guarda una categoría que no es. Ahora
  dos cargos son gemelos solo si el banco los describe igual. Si son de
  comercios distintos, se une el que el texto del gasto nombra con una palabra
  distintiva; si no nombra a ninguno, no se une ninguno. Los gastos nunca son
  gemelos entre sí: si un cargo puede ser de dos gastos y nada los distingue, no
  se une. Tests: `test_gemelos_de_comercios_distintos_*`.
- **`monto_y_descripcion` queda apagada por defecto** (B7), con opt-in en
  `config/bancos.yaml` (`regla_descripcion: true`). Motivo: 0 pares medidos en
  la PR #25 y 3 falsos positivos reproducidos, por "quito", "para" y "compra
  online". Una regla sin ningún acierto medido y con errores conocidos no se
  deja encendida sobre dinero real. Para encenderla hace falta una medición
  nueva con pares que le toquen.
- **`palabras_genericas` no se tocó.** Agregar "para" o "quito" sería ajustar la
  lista mirando los fallos. Con la regla apagada esas palabras solo pueden
  desempatar entre dos candidatos que ya cumplen monto y fecha; queda como
  límite en `docs/conciliacion.md`.
- **El set sintético pasa a ser de desarrollo.** Las reglas se cambiaron después
  de ver la medición de la PR #25 y los cuatro casos nuevos. La cifra nueva
  (27 de 27 correctos, recall 27 de 29) dice que las reglas hacen lo pedido en
  los casos conocidos, no cómo les iría con datos sin ver. Las reglas nuevas se
  midieron una vez, en `e703909`.

### Integridad de las conciliaciones (14-nov-2026)

Una revisión adversarial encontró que nada anulaba un par cuando se anulaba su
gasto o su estado. Editar o borrar un gasto conciliado dejaba el cargo unido a
un gasto anulado (y nunca saldría como "sin registrar"); anular un estado y
reimportarlo dejaba los gastos retenidos y todos los cargos sin conciliar.

- **La anulación arrastra el par, en el repositorio y en la misma
  transacción.** `RepositorioGastos.anular` y `reemplazar`, y
  `RepositorioEstados.anular` (nuevo), anulan las conciliaciones vigentes que
  los referencian. Anular un estado anula también sus movimientos.
- **Editar no hereda el par.** El gasto nuevo queda libre y vuelve a cruzarse:
  la edición pudo cambiar el monto o la fecha, y pasarle el par sería decidir
  una conciliación sin regla.
- **Descartado: un trigger SQL.** Haría lo mismo, pero es lógica escondida en
  la base: no se lee con el resto del repositorio, `create_all` no lo crea ni
  `verificar_esquema` lo exige, y no hay cómo llevarlo igual a n8n.
- **Descartado: "vigente" derivado por JOIN** (el par vale mientras valgan su
  gasto y su estado, sin anularlo). El uno a uno lo garantizan dos índices
  únicos parciales sobre `conciliaciones.anulado_en`, y un índice no puede
  mirar otra tabla: el gasto de un estado anulado seguiría ocupado en el
  índice y no se podría volver a cruzar.
- **`auditar_integridad` revisa lo que los repositorios prometen**, y
  `--conciliar` no cruza sobre una base rota. Reparar es explícito
  (`--reparar-integridad`, simulación por defecto) y nunca automático: anular
  pares cambia qué aparece como "sin registrar".
- **Al reparar un uno a uno roto se anulan todos los pares del grupo.** Elegir
  cuál queda sería adivinar; las reglas los vuelven a cruzar.

### Carreras y huecos de la auditoría (15-nov-2026)

Una segunda revisión adversarial, sobre las PR #27 y #29, reprodujo carreras
entre leer y escribir y pares rotos que la auditoría no veía.

- **Las transacciones las abre el código, no pysqlite.** pysqlite no emite
  `BEGIN` hasta el primer INSERT o UPDATE, así que lo leído antes quedaba
  fuera de la transacción: dos ediciones del mismo gasto dejaban dos gastos
  vigentes, y un gasto borrado mientras `--conciliar` elegía pares quedaba
  unido igual. Ahora `preparar_sqlite` le quita ese manejo y emite el `BEGIN`
  en el evento `begin` de SQLAlchemy.
- **`BEGIN IMMEDIATE` solo para quien escribe** (`para_escribir(engine)`). La
  alternativa era hacerlo en toda transacción: más simple, pero las lecturas
  de la Mini App harían cola detrás de cualquier escritura. Va por evento de
  conexión y no por un `execute` explícito porque la transacción de
  `conciliar` vive en `reglas.py`, que no se tocó: la CLI le pasa el engine de
  escritura.
- **Editar hereda el par si no cambian monto ni fecha** (cambia la decisión del
  14-nov). Son los únicos dos campos que miran las reglas, así que el par
  sigue siendo el que las reglas habrían hecho, y corregir una categoría ya no
  des-concilia el gasto. Se anula el par viejo y se crea uno nuevo con la misma
  regla, en vez de cambiar `gasto_id` en la fila: es el mismo "editar = anular
  + crear" de los gastos y deja la historia.
- **La auditoría usa LEFT JOIN y revisa que el par calce.** Con JOIN, un par
  cuyo gasto o movimiento se borró a mano desaparecía de la consulta y pasaba
  por sano. La ventana de fecha es la de la regla que unió el par, leída de
  `REGLAS`; una regla desconocida usa la más ancha.
- **`--anular-par` es simulación por defecto**, como `--reparar-integridad`, y
  exige `--motivo`. Límite conocido: las reglas no recuerdan el rechazo y el
  siguiente `--conciliar` puede volver a unir el mismo par. Recordarlo exige
  cambiar `reglas.py` y queda para otra PR.
- **La auditoría y el cruce de `--conciliar` siguen en dos transacciones.**
  Unirlas exige tocar `reglas.py`. Lo que pase entre las dos lo frenan los
  índices únicos, y la CLI lo informa sin guardar nada.

### PDF de Pichincha (24-nov-2026)

El diseño del parser se aprobó el 14-nov; el 24-nov Demian decidió dos cosas más:

- **El día de corte compartido no es un solape.** El resumen de Pichincha puede contar movimientos de las dos fechas de corte, así que el periodo va de un corte al otro con los dos días adentro, y dos estados seguidos comparten un día. `verificacion.py` no lo toma como solape, sigue mirando la continuidad del saldo a través de ese día y rechaza el segundo estado si trae el mismo movimiento (fecha, monto y descripción) que el primero ese día. Alternativa descartada: no tocar la verificación, con lo que cada estado de Pichincha después del primero se rechazaría por solape.
- **`--tabla` incluye los PDF.** Se cambió solo `tabla()` de `scripts/estado_sintetico.py`; los fixtures no se tocaron.

Y lo que salió de implementarlo:

- **Columnas por encabezado, con su ancho medido.** Una columna va del fin del rótulo de la izquierda al inicio del de la derecha, y un texto tiene que caber entero en una sola. Con solo la x de inicio, la descripción (alineada a la izquierda bajo un rótulo centrado) y los montos (alineados a la derecha) caerían en la columna equivocada. El costo: una descripción muy corta puede caber en dos columnas y se rechaza.
- **Solo `Tj`, en WinAnsi, sin `TJ` ni espaciado.** Es lo que escribe el banco; cualquier otra cosa rechaza el PDF como ilegible en vez de adivinar el ancho de un texto.
- **El número de cuenta sale de `CUENTAS_LOCALES`** (`SecretStr` en `config.py`): ningún mensaje de error copia el número, ni del PDF ni del `.env`.
- **pypdf es un extra (`[pdf]`)**, no una dependencia: el bot y la Mini App no lo necesitan.

## Privacidad

El repo es público. La base de datos, los exports y el `.env` están en
`.gitignore` desde el primer commit, y `tests/test_privacy.py` verifica que
sigan excluidos. Los ejemplos y capturas usan solo datos sintéticos.

Una vez falló igual: `.env.example`, que sí se versiona, llegó a tener el
token del bot y la API key pegados. No alcanzó a publicarse, pero estaba en
seis commits. Se limpió el historial con `git filter-repo --replace-text`
antes del primer push, y desde entonces `test_privacy.py` exige que las
variables secretas de los `.env.example` vayan vacías y busca patrones de
tokens en **todos los objetos del historial de git**, no solo en la versión
actual: un push publica el historial completo.

### Estados de cuenta en el historial (22-nov-2026)

Una auditoría reprodujo el hueco: un estado que entra en un commit y se borra
en el siguiente pasaba todas las guardas. El test del historial solo preguntaba
si alguna ruta vieja estaba ignorada, y `tests/fixtures/estados/real.csv` no lo
está (la carpeta es una excepción). Tampoco veía un `marzo.csv` cambiado y
después restaurado, ni un `.txt` con el texto de un PDF. Desde esta fecha:

- **Se revisa el contenido de cada versión**, no la ruta. Toda versión de un
  archivo de datos que alguna vez entró a un commit (`git log --raw -m`, merges
  incluidos) tiene que ser lo que genera hoy `scripts/estado_sintetico.py`, o
  estar en `tests/blobs_sinteticos`, que guarda las versiones viejas. Cada línea
  de esa lista se verifica una vez, corriendo el generador del commit que la
  produjo. Al regenerar los fixtures el test falla y dice qué agregar.
- **`.gitignore` y la tupla `DATOS` del test son la misma lista**, y un test lo
  exige. Entraron `.txt`, `.tsv`, `.ods`, `.xlsm`, `.xlsb`, `.numbers`, `.ofx`,
  `.qif`, `.sql`, `.bak`, `.zip`, `.gz` y los `-wal`/`-shm` de SQLite. La única
  excepción nueva son las corridas `evals/corridas/cruce-<commit>.txt`.
- **El hook corre antes del commit y antes del push**, no solo en CI, que llega
  cuando el dato ya está publicado. Se instala una vez por clon:

  ```bash
  pre-commit install --hook-type pre-commit --hook-type pre-push
  ```

  Comprobación: `pre-commit run privacidad --all-files` dice `Passed`. El hook
  revisa el historial de `HEAD` (`PRIVACIDAD_REFS=HEAD`) para que una rama local
  de otra tarea no frene esta; CI revisa todas las ramas y tags.
- **Lista blanca de extensiones** (22-nov-2026). La tupla `DATOS` solo frena
  los formatos que alguien anotó, y un `.docx`, un `.7z` o un archivo sin
  extensión con montos pasaban. Ahora todo archivo versionado tiene que tener una
  extensión de `EXTENSIONES_VERSIONABLES`, un nombre de `NOMBRES_VERSIONABLES`
  (`Dockerfile`, `.gitignore`…) o ser uno de los sintéticos de siempre
  (`tests/fixtures/estados/*.csv|*.pdf`, `pares_verdaderos.csv`, `cruce-*.txt`).
  Agregar una extensión es editar esa lista en la PR. Solo mira el árbol actual:
  el historial lo cubre la revisión por contenido de arriba.

**Límites.** `git commit --no-verify` y `git push --no-verify` se saltan el
hook; CI lo ataja después, ya publicado. Las imágenes de `docs/img/`, las
corridas `.jsonl` de `evals/` y el contenido de `cruce-*.txt` no se comparan
con nada: no hay un generador que diga cuáles son los bytes correctos. Con
`PRIVACIDAD_REFS=HEAD`, el pre-push de una rama que no es la actual
(`git push origin otra`) no revisa esa rama.

En la versión n8n, las credenciales viven cifradas en la base de n8n
(`n8n/.datos/`, ignorada), el workflow exportado solo tiene referencias
(`id` y `name`), y los IDs de Telegram entran por el entorno. Las ejecuciones
exitosas llevan montos y el texto del mensaje, así que el workflow pide no
guardarlas. Ojo: la prueba real mostró que n8n no las borra al terminar, solo
las marca como borradas; los datos siguen en la base local hasta la purga
física, cerca de una hora después (`EXECUTIONS_DATA_HARD_DELETE_BUFFER`). Las
fallidas se guardan a propósito, para depurarlas, y se purgan a los 7 días.

## Pantallas de la Mini App (26-dic-2026)

Las pantallas se rehicieron sobre las mismas reglas: la base no cambió, y el
servidor solo agregó lo gastado por categoría y la ruta `/static`. Cómo se usa y
qué hace cada archivo está en [Mini App](mini-app.md).

- **Módulos en vez de una sola página.** Todo vivía en un `index.html` de 1.117
  líneas, y para probar una regla había que abrir la pantalla. Ahora los montos,
  los pasos y los errores de red van en módulos que no tocan la pantalla y se
  prueban con node. Las vistas solo dibujan. Son módulos del navegador, sin
  framework ni compilación: no hay dependencias nuevas ni un paso más al desplegar.
- **Los archivos se piden siempre de nuevo** (`no-cache`), para que después de
  actualizar no se mezclen módulos de dos versiones.
- **Solo tema claro.** La versión anterior seguía el tema de Telegram. El diseño
  nuevo se pensó en rosa y blanco, y un tema oscuro hay que diseñarlo aparte. Se
  pierde hasta entonces.
- **La letra va dentro de la app.** Gabarito se sirve desde `/static`, sin pedirla
  a otro servidor. Su licencia (OFL) está al lado, en `gabarito-OFL.md`.
- **El número grande resta los gastos sin bolsillo.** Sin eso, después de una
  mesada diría que queda plata que ya salió.
- **El fondo va al final, y solo en la app.** El orden de los bolsillos en
  `categories.yaml` decide a cuál le tocan los centavos que sobran al repartir, y
  n8n usa ese mismo archivo. Por eso se reordena al mostrar y el yaml no se toca.
  "Deudas y cuotas" es igual: solo cambia cómo se lee `deudas_cuotas`.
- **"No sé si se guardó" es una respuesta.** Si se corta la conexión o pasan 20
  segundos, el gasto puede haber quedado guardado. Ofrecer "Reintentar" ahí lo
  anotaría dos veces, así que la app lo dice y manda al historial.

## El sueldo en la app (29-dic-2026)

- **El sueldo pasa de `.env` a la base.** Cambiarlo pedía editar un archivo en la
  Mac y reiniciar. La base tampoco se versiona, así que sigue sin salir de ahí.
  `.env` queda como valor inicial: quien no ponga nada en la app no nota el cambio.
- **Cada cambio guarda desde qué mes vale.** Con un solo valor, subir el sueldo en
  enero habría cambiado el presupuesto de diciembre. Lo anterior queda con fecha de
  anulación, como los gastos.
- **El corte es el día 25.** Un sueldo que llega el 30 paga el mes que empieza. Es
  una regla fija y se dice en la pantalla de los días, no algo que la app deduzca.
- **El servidor vuelve a comprobar el mes y el pago.** Si la app quedó abierta desde
  el mes anterior, guardar falla y lo dice, en vez de cambiar otro mes.
- **Repetir este guardado sí es seguro.** Dejar dos veces el mismo reparto da lo
  mismo, a diferencia de un gasto. Por eso acá, si se corta la conexión, se puede
  volver a tocar el botón.
- **La app calcula los centavos solo para mostrarlos.** `reparto.mjs` repite la
  cuenta de `repartir` para que se vea mientras se mueve, con una prueba del mismo
  caso en los dos lados. Lo que vale es lo que devuelve el servidor.

## Hosting

Decidido el 2026-10-26: **los datos se quedan en la Mac.** Un VPS o PaaS
resolvería la Mac dormida, pero dejaría la base con dinero real en un servidor
ajeno, y habría que resolver respaldos, cifrado y acceso. Para una sola persona
no vale la pena.

Lo que había que arreglar era la URL. El túnel rápido de cloudflared cambiaba
de URL en cada arranque y moría cuando la Mac se dormía (error 1033, tres veces
en dos días). Un túnel con nombre necesita un dominio en Cloudflare, y no hay.
Opciones sin dominio propio:

- **ngrok gratis, descartado.** El dominio fijo viene incluido, pero antes de
  cualquier página HTML abierta en un navegador muestra un aviso
  anti-phishing. El webview de Telegram no puede mandar el header que lo salta,
  así que la Mini App abriría en ese aviso. Además tiene topes de 1 GB y 20.000
  requests al mes.
- **Tailscale Funnel, elegido.** Es gratis, la URL es fija
  (`<mac>.<tailnet>.ts.net`) y el certificado lo gestiona Tailscale. Con
  `--bg` la configuración persiste, y al despertar la Mac vuelve sola, sin
  tocar `APP_URL`. Límites: el ancho de banda tiene un tope que no se publica,
  que para una persona no importa, y Funnel sigue en beta. La app ya validaba
  `initData` y la allowlist, así que exponerla en una URL pública estable no
  cambia el modelo de acceso. El nombre de la tailnet va solo en `.env`.

La Mac dormida sigue cortando el servicio: durante ese rato no hay app.

**Lo que faltó (9-nov-2026).** La decisión quedó escrita, pero el cambio nunca
se aplicó en la Mac: `APP_URL` siguió en cloudflared hasta que el túnel murió y
la app dejó de abrir sin aviso. Arreglarlo tomó dos cosas. La puesta en marcha
ahora es una tabla con una comprobación por paso
([mini-app](mini-app.md#puesta-en-marcha-una-sola-vez-por-mac)), y el bot
verifica `APP_URL` al arrancar y avisa por Telegram si no carga. Una decisión
de operación no está hecha hasta que algo comprueba que se aplicó.

## Plataforma, modelo y limitaciones

- **Plataforma: Telegram.** Tiene API gratuita y no pide aprobación. Hoy los
  usuarios no usan Telegram, así que instalarlo es una fricción de adopción
  real: justo lo que el proyecto busca minimizar. WhatsApp se descartó
  porque la Business API exige aprobación de Meta y no apunta a uso personal.
  *Resultado:* la fricción terminó siendo decisiva. Ver [Cómo cambió el
  proyecto](#cómo-cambió-el-proyecto).
- **LLM: Gemini** (`gemini-3.5-flash-lite`), por su salida estructurada
  nativa. El modelo importa más de lo esperado. Medido con el prompt real de
  este proyecto, mismo mensaje:

  | Modelo | Tiempo | Resultado |
  |---|---|---|
  | `gemini-3.8-flash` | 109 s | HTTP 429: 20 requests/día en el plan gratuito |
  | `gemini-3.5-flash` | 15.3 s | ok |
  | `gemini-3.5-flash-lite` | **2.8 s** | ok |

  El límite de 20 requests diarios de los modelos grandes hace inviable un bot
  familiar: tres personas registrando gastos lo agotan en un día. `flash-lite`
  es además cinco veces más rápido. El parser depende de un protocolo
  `ClienteLLM`, así que cambiar de modelo o de proveedor (`GEMINI_MODELO` en
  `.env`) no toca la lógica de verificación.
- **La cuota diaria es el límite real, no la velocidad.** Con `flash-lite`
  una extracción toma ~3 s, pero el plan gratuito tiene un tope de requests
  por día que se ve en https://aistudio.google.com/rate-limit. Al agotarse,
  el bot lo dice explícitamente ("vuelve mañana") en vez de fingir que no
  entendió. Cuántos gastos diarios aguanta la familia es algo que hay que
  medir con uso real.
- **Solo dólares.** No se guarda la moneda; se asume USD (Ecuador).
- **La confianza que el modelo declara no es estable.** El mismo mensaje sin
  dueño ("200 dólares supermercado") salió una vez con confianza `alta` y otra
  con `baja` en la atribución. Los dos resultados son seguros (el gasto queda
  del remitente, con ❓), pero es ruido que la tasa sin dudas va a registrar.
- **"X se compró Y" cuenta como que X asume el costo.** Si la hija se compró
  ropa con la tarjeta de los papás, el bot la atribuye a la hija con confianza
  alta. Se ve en la confirmación ("De: Hermana") y se corrige con un toque,
  pero no lleva ❓.
- **Un gasto por mensaje.** "20 de gasolina y 8 del almuerzo" se extrae como
  uno solo y queda marcado con confianza baja para que la persona corrija.
