// Las piezas con las que se arman las pantallas. Todo texto entra con
// `textContent`: nada de lo que escribió una persona se interpreta como HTML.

const SVG = "http://www.w3.org/2000/svg";

const ICONOS = {
  sueldo: "M4 7h15a1 1 0 0 1 1 1v11H5a1 1 0 0 1-1-1V7zM4 7l11-3v3M16 13h1",
  puedo: "M11 18a7 7 0 1 1 0-14 7 7 0 0 1 0 14zM16 16l5 5",
  anotar: "M12 5v14M5 12h14",
  menos: "M5 12h14",
  historial: "M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18zM12 7v5l3 2",
  borrar: "M9 5h13v14H9L2 12zM13 9l6 6M19 9l-6 6",
};

const TECLAS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "borrar"];

export function el(tag, clase, texto) {
  const nodo = document.createElement(tag);
  if (clase) nodo.className = clase;
  if (texto !== undefined) nodo.textContent = texto;
  return nodo;
}

export function boton(clase, texto, accion) {
  const nodo = el("button", clase, texto);
  nodo.type = "button";
  nodo.addEventListener("click", accion);
  return nodo;
}

export function icono(nombre) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "icono");
  svg.setAttribute("aria-hidden", "true");
  const trazo = document.createElementNS(SVG, "path");
  trazo.setAttribute("d", ICONOS[nombre]);
  svg.append(trazo);
  return svg;
}

/** Dónde se dice lo que falló: un lector de pantalla lo lee en cuanto aparece. */
export function aviso() {
  const nodo = el("p", "aviso");
  nodo.setAttribute("role", "alert");
  return nodo;
}

export function avisar(nodo, mensaje) {
  nodo.textContent = mensaje;
  nodo.scrollIntoView({ block: "nearest" });
}

/** Agrega un dato con su nombre a una lista `dl.filas`. Devuelve el nodo del dato. */
export function fila(filas, nombre, valor) {
  const nodo = el("div");
  const dato = el("dd", "", valor);
  nodo.append(el("dt", "", nombre), dato);
  filas.append(nodo);
  return dato;
}

/** Un monto grande que se achica para caber en su línea: `.numero` usa `--largo`. */
export function numero(tag, clase, texto) {
  const nodo = el(tag, `numero ${clase}`.trim());
  ponerNumero(nodo, texto);
  return nodo;
}

export function ponerNumero(nodo, texto) {
  nodo.textContent = texto;
  nodo.style.setProperty("--largo", texto.length);
}

/** El teclado de montos. Avisa "0" a "9", "." o "borrar", lo que espera `tecla`. */
export function teclado(alTocar) {
  const nodo = el("div", "teclado");
  for (const k of TECLAS) {
    const tecla = boton("", k === "borrar" ? undefined : k, () => alTocar(k));
    if (k === "borrar") {
      tecla.append(icono("borrar"));
      tecla.setAttribute("aria-label", "Borrar");
    }
    if (k === ".") tecla.setAttribute("aria-label", "Punto");
    nodo.append(tecla);
  }
  return nodo;
}

/** De adorno: lo que dice siempre está también escrito al lado. */
export function barra(porcentaje) {
  const nodo = el("span", "barra");
  nodo.style.setProperty("--lleno", `${porcentaje}%`);
  nodo.setAttribute("aria-hidden", "true");
  return nodo;
}

const CRECE_EN = 440;
const DOBLE_TOQUE = 300;

/**
 * Una pantalla recién mostrada no recibe toques por un momento: el segundo de un
 * doble toque caería en un botón que la persona todavía no vio.
 */
export function sinToques(nodo, ms = DOBLE_TOQUE) {
  nodo.style.pointerEvents = "none";
  setTimeout(() => { nodo.style.pointerEvents = ""; }, ms);
}

/**
 * La pantalla nueva crece desde donde se tocó. Se llama después de mostrarla.
 * Mientras tanto no recibe toques, tampoco sin animación.
 */
export function crecer(nodo, evento) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    sinToques(nodo, CRECE_EN);
    return;
  }
  const recibir = () => { nodo.style.pointerEvents = ""; };
  nodo.style.pointerEvents = "none";
  const caja = nodo.getBoundingClientRect();
  // Con el teclado no hay punto: `detail` es 0 y crece desde el centro.
  const x = evento?.detail ? evento.clientX - caja.left : caja.width / 2;
  const y = evento?.detail ? evento.clientY - caja.top : caja.height / 2;
  const radio = Math.hypot(caja.width, caja.height);
  const animacion = nodo.animate(
    [
      { clipPath: `circle(40px at ${x}px ${y}px)` },
      { clipPath: `circle(${radio}px at ${x}px ${y}px)` },
    ],
    { duration: CRECE_EN, easing: "cubic-bezier(.16,1,.3,1)" },
  );
  animacion.finished.then(recibir, recibir); // Si se cancela, también.
}

/** La vibración de Telegram, donde la haya: `vibrar("notificationOccurred", "success")`. */
export function vibrar(tipo, valor) {
  window.Telegram?.WebApp?.HapticFeedback?.[tipo]?.(valor);
}

function cargando() {
  const nodo = el("div", "vista espera");
  const texto = el("p", "", "Cargando…");
  texto.setAttribute("role", "status");
  nodo.append(texto);
  return nodo;
}

function fallo(mensaje, reintentar) {
  const nodo = el("div", "vista espera");
  nodo.append(el("h1", "", mensaje), boton("principal", "Reintentar", reintentar));
  return nodo;
}

/**
 * Una pantalla que depende del servidor: espera, dibuja con los datos o dice qué
 * falló con "Reintentar". Si mientras tanto la persona se fue a otra pantalla, la
 * respuesta que llega tarde no dibuja nada.
 */
export async function pedir(ctx, opciones, pedido, dibujar) {
  const espera = cargando();
  ctx.mostrar(espera, opciones);
  const avisar = (mensaje) => {
    if (!espera.isConnected) return;
    ctx.mostrar(fallo(mensaje, () => pedir(ctx, opciones, pedido, dibujar)), opciones);
  };
  let datos;
  try {
    datos = await pedido();
  } catch (error) {
    avisar(error.message);
    return;
  }
  if (!espera.isConnected) return;
  try {
    await dibujar(datos);
  } catch (error) { // Un error nuestro: el detalle no le sirve a la persona.
    console.error(error);
    avisar("No pude mostrar esta pantalla.");
  }
}
