// El final de anotar: el detalle, la confirmación y lo guardado. Cada vista recibe el
// `camino` (ver `camino.mjs`) y devuelve su nodo.

import {
  comoIngreso, cuerpo, diaMarcado, diceQue, esIngreso, motivoDe, nuevo, paraGuardar, puedeSerDelFondo,
} from "./flujo.mjs";
import { conDetalle, fechaLarga, humano, monto, SE_REPARTE, SIN_BOLSILLO, sinEmoji } from "./logica.mjs";
import { avisar, aviso, boton, el, fila, numero, vibrar } from "./piezas.mjs";
import { alFallar, unaVez } from "./red.mjs";

const SUGERENCIAS = 8;
const DIAS = [["hoy", "Hoy"], ["ayer", "Ayer"], ["otro", "Otro día"]];

const ruta = (estado) => (esIngreso(estado) ? "/api/ingresos" : "/api/gastos");

// --- El detalle ---

export function verDetalle(camino) {
  const { ctx: { opciones }, estado } = camino;
  const vista = el("div", "vista dentro paso");
  const resumen = el("div", "resumen");
  const titulo = el("h1");
  titulo.append(cambiar(camino, "categorias", humano(estado.categoria), "Cambiar la categoría"));
  resumen.append(titulo, cambiar(camino, "monto", monto(estado.monto), "Cambiar el monto"));
  vista.append(boton("volver", "Atrás", camino.volver), resumen, campoSubcategoria(camino));

  const queFue = entrada(camino, "descripcion", { maxLength: 200, placeholder: "Opcional" });
  vista.append(rotulado(esIngreso(estado) ? "¿De qué fue?" : "¿Qué fue?", queFue));

  const fin = el("div", "fin");
  if (puedeSerDelFondo(estado, opciones)) fin.append(interruptorDelFondo(camino));
  const motivo = motivoDe(estado, "fecha");
  if (motivo) fin.append(el("p", "", motivo));
  const error = aviso();
  const seguir = boton("principal", "Revisar", () => previsualizar(camino, vista, seguir, error));
  fin.append(...campoDia(camino), error, seguir);
  vista.append(fin);
  return vista;
}

function cambiar(camino, vista, texto, accion) {
  const nodo = boton("cambiar", texto, () => camino.hacer({ t: "ir", vista }));
  nodo.setAttribute("aria-label", `${texto}. ${accion}`);
  return nodo;
}

export function entrada(camino, campo, propiedades) {
  const nodo = Object.assign(el("input", "entrada"), {
    type: "text", autocomplete: "off", enterKeyHint: "done", value: camino.estado[campo], ...propiedades,
  });
  nodo.addEventListener("input", () => camino.anotar({ t: "campo", campo, v: nodo.value }));
  nodo.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter") nodo.blur(); // Cierra el teclado del celular.
  });
  return nodo;
}

export function rotulado(texto, nodo) {
  const rotulo = el("label", "campo");
  rotulo.append(el("span", "", texto), nodo);
  return rotulo;
}

/** Las que ya se usaron, para tocarlas, y un campo para otra. Vale una sola. */
function campoSubcategoria(camino) {
  const { ctx: { opciones }, estado } = camino;
  const usadas = esIngreso(estado) ? opciones.subcategorias_ingreso : opciones.subcategorias;
  const sugeridas = (usadas[estado.categoria] ?? []).slice(0, SUGERENCIAS);
  const otra = entrada(camino, "subcategoria", {
    maxLength: 40,
    value: sugeridas.includes(estado.subcategoria) ? "" : estado.subcategoria,
  });
  if (!sugeridas.length) {
    otra.placeholder = "Opcional";
    return rotulado("Más detalle, si quieres", otra);
  }

  const fichas = el("div", "fichas");
  const marcar = () => {
    for (const f of fichas.children) {
      f.setAttribute("aria-pressed", String(f.textContent === camino.estado.subcategoria));
    }
  };
  for (const sub of sugeridas) {
    fichas.append(boton("ficha", sub, () => {
      const v = camino.estado.subcategoria === sub ? "" : sub;
      camino.anotar({ t: "campo", campo: "subcategoria", v });
      otra.value = "";
      marcar();
    }));
  }
  otra.addEventListener("input", marcar);
  marcar();
  const nodo = el("div", "campo");
  nodo.setAttribute("role", "group");
  nodo.setAttribute("aria-label", "Más detalle, si quieres");
  nodo.append(el("span", "", "Más detalle, si quieres"), fichas, rotulado("Otra subcategoría", otra));
  return nodo;
}

function interruptorDelFondo(camino) {
  const [fondo] = camino.ctx.opciones.bolsillos_con_marcador;
  const nodo = el("label", "interruptor");
  const casilla = Object.assign(el("input"), { type: "checkbox", checked: camino.estado.delFondo });
  casilla.addEventListener("change", () => {
    camino.anotar({ t: "campo", campo: "delFondo", v: casilla.checked });
  });
  nodo.append(el("span", "", `Sacarlo de mi ${fondo.etiqueta.toLowerCase()}`), casilla);
  return nodo;
}

function campoDia(camino) {
  const hoy = () => camino.ctx.opciones.hoy; // Puede cambiar con la pantalla abierta.
  const fecha = entrada(camino, "otra", { type: "date" });
  const rotulo = rotulado("Fecha", fecha);
  const dias = el("div", "segmentos");
  dias.setAttribute("role", "group");
  dias.setAttribute("aria-label", "Cuándo");
  const marcar = () => {
    const marcado = diaMarcado(camino.estado, hoy());
    for (const b of dias.children) b.setAttribute("aria-pressed", String(b.dataset.dia === marcado));
    rotulo.hidden = marcado !== "otro";
    fecha.max = hoy();
    fecha.value = camino.estado.otra;
  };
  for (const [v, texto] of DIAS) {
    const dia = boton("", texto, () => {
      camino.anotar({ t: "dia", v, hoy: hoy() });
      marcar();
    });
    dia.dataset.dia = v;
    dias.append(dia);
  }
  marcar();
  camino.refrescado = marcar;
  return [dias, rotulo];
}

/** Lo que se guardaría, revisado por el servidor. No guarda nada. */
export async function revisar(ctx, estado) {
  await ctx.refrescar(); // "Hoy" es el día en que se revisa, aunque la app lleve horas abierta.
  const campos = cuerpo(estado, ctx.opciones);
  if (!campos.fecha) throw new Error("Elige la fecha.");
  const r = await ctx.api(`${ruta(estado)}/previsualizar`, campos);
  return { campos, movimiento: r[estado.tipo], bolsillo: r.bolsillo };
}

/** Si algo no cuadra se queda en el detalle, con todo lo escrito. */
async function previsualizar(camino, vista, seguir, error) {
  const { ctx, estado } = camino;
  error.textContent = "";
  // Quieto mientras se revisa: lo que se confirma es lo que está escrito.
  const campos = [...vista.querySelectorAll("input, button:not(.volver)")];
  for (const campo of campos) campo.disabled = true;
  try {
    const revision = await revisar(ctx, estado);
    if (!vista.isConnected) return; // Se fue a otra pantalla.
    camino.revision = revision;
    camino.hacer({ t: "ir", vista: "confirmar" });
  } catch (e) {
    if (!vista.isConnected) return;
    for (const campo of campos) campo.disabled = false;
    seguir.focus({ preventScroll: true });
    avisar(error, e.message);
  }
}

// --- Confirmar y guardar ---

export function verConfirmar(camino) {
  const { ctx: { opciones }, estado, revision: { movimiento } } = camino;
  const vista = el("div", "vista dentro paso confirma");
  const pregunta = estado.reemplaza !== null
    ? "¿Guardo los cambios?"
    : `¿Guardo este ${estado.tipo}?`;
  vista.append(
    el("h1", "", pregunta),
    numero("strong", "grande", `${esIngreso(estado) ? "+" : ""}${monto(movimiento.monto)}`),
    el("p", "efecto", bajadaDeConfirmar(camino)),
  );

  const filas = el("dl", "filas");
  if (diceQue(estado)) fila(filas, "Qué", movimiento.descripcion);
  fila(filas, "Categoría", conDetalle(movimiento));
  // La fecha revisada no se mueve; si cambia el día, deja de llamarse "Hoy".
  const fecha = fila(filas, "Fecha", fechaLarga(movimiento.fecha, opciones.hoy));
  camino.refrescado = () => { fecha.textContent = fechaLarga(movimiento.fecha, camino.ctx.opciones.hoy); };
  vista.append(filas);
  const dudas = estado.dudas.length ? porRevisar(camino) : null;
  if (dudas) vista.append(dudas);

  const error = aviso();
  const corregir = boton("segundo", "Corregir", camino.volver);
  // Un solo `unaVez` por confirmación: un doble toque guarda una vez.
  const si = boton("principal", "Sí, guardar", unaVez(() => guardar(camino, { si, corregir, dudas, error })));
  const fin = el("div", "fin");
  fin.append(error, si, corregir);
  vista.append(fin);
  return vista;
}

// Qué se toca para resolver cada duda. "persona" solo se avisa: en la app todo es de quien la abre.
const RESOLVER = {
  monto: ["Cambiar el monto", (camino) => camino.hacer({ t: "ir", vista: "monto" })],
  categoria: ["Cambiar la categoría", (camino) => camino.hacer({ t: "ir", vista: "categorias" })],
  fecha: ["Cambiar la fecha", (camino) => camino.hacer({ t: "ir", vista: "detalle" })],
  ingreso: ["Anotar un ingreso", ({ ctx, estado }) => ctx.abrirCamino(comoIngreso(estado))],
};

/** Las dudas de un gasto leído con palabras, cada una con lo que la resuelve. */
function porRevisar(camino) {
  const nodo = el("ul", "dudas");
  nodo.setAttribute("aria-label", "Revisa antes de guardar");
  for (const { campo, motivo } of camino.estado.dudas) {
    const duda = el("li");
    duda.append(el("p", "", motivo));
    const [texto, accion] = RESOLVER[campo] ?? [];
    if (texto) {
      // Mientras se guarda no se va a ninguna parte.
      duda.append(boton("cambiar", texto, () => { if (!camino.guardando) accion(camino); }));
    }
    nodo.append(duda);
  }
  return nodo;
}

function bajadaDeConfirmar({ ctx: { opciones }, estado, revision: { bolsillo } }) {
  if (esIngreso(estado)) return opciones.tiene_presupuesto ? SE_REPARTE : "";
  if (!bolsillo) return ""; // Sin sueldo no hay bolsillos.
  // El servidor dice "ninguno" cuando no cuenta contra ningún bolsillo.
  return bolsillo === "ninguno" ? SIN_BOLSILLO : `Sale de ${bolsillo}`;
}

async function guardar(camino, { si, corregir, dudas, error }) {
  const { ctx, estado, revision } = camino;
  camino.guardando = true;
  error.textContent = "";
  si.setAttribute("aria-busy", "true");
  corregir.disabled = true;
  try {
    camino.recibo = await ctx.api(ruta(estado), paraGuardar(revision.campos, estado));
  } catch (e) {
    camino.guardando = false;
    si.removeAttribute("aria-busy");
    corregir.disabled = false;
    const { mensaje, repetir } = alFallar(e, "guardó");
    if (!repetir) { // No se sabe si se guardó, o lo que se edita ya no está: se manda a mirar.
      camino.alHistorial = true;
      si.replaceWith(boton("principal", "Ver mi historial", () => ctx.ir("historial")));
      corregir.remove();
      dudas?.remove(); // Desde ahí se podría guardar otra vez.
    }
    avisar(error, mensaje);
    vibrar("notificationOccurred", "error");
    return;
  }
  camino.guardando = false;
  camino.hacer({ t: "ir", vista: "listo" });
  vibrar("notificationOccurred", "success");
}

export function verListo(camino) {
  const { ctx, estado, recibo } = camino;
  const movimiento = recibo[estado.tipo];
  const vista = el("div", "vista dentro paso guardado");
  const centro = el("div", "centro");
  centro.append(numero("strong", "grande", monto(movimiento.monto)), el("p", "", movimiento.descripcion));
  vista.append(el("h1", "", "Guardado"), centro);
  if (recibo.linea) vista.append(el("p", "", sinEmoji(recibo.linea)));
  const desde = estado.origen ? { bolsillo: estado.origen } : {};
  const fin = el("div", "fin");
  fin.append(
    boton("principal", "Listo", camino.salir),
    boton("segundo", "Anotar otro", () => ctx.abrirCamino(nuevo(estado.tipo, desde))),
  );
  vista.append(fin);
  return vista;
}
