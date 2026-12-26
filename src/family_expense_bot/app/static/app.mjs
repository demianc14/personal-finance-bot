// Arranque, menú y botón Atrás de Telegram. Las pantallas viven en sus módulos y
// reciben `ctx`, lo único que comparten.

import { nuevo } from "./flujo.mjs";
import { boton, el, icono, pedir } from "./piezas.mjs";
import { crearApi } from "./red.mjs";
import { verBolsillo, verSueldo } from "./sueldo.mjs";

const COLOR_BARRAS = "#fbe6ec"; // El mismo de --fondo.

const MENU = [
  ["sueldo", "Mi sueldo"],
  ["puedo", "¿Puedo?"],
  ["anotar", "Anotar"],
  ["historial", "Historial"],
];

const tg = window.Telegram?.WebApp;
const pantalla = document.getElementById("pantalla");
const menu = document.getElementById("menu");

let volver = null;
let ultimoPedido = 0;

const SECCIONES = {
  sueldo: () => verSueldo(ctx),
  puedo: () => ctx.abrirCamino(nuevo("puedo")),
  anotar: () => ctx.abrirCamino(nuevo("gasto")),
  historial: () => pendiente("Historial", { menu: "historial" }),
};

const ctx = {
  api: null,
  opciones: null,
  nombre: "",

  /**
   * Cambia de pantalla. `menu` es la sección que se marca abajo (sin ella, el menú
   * se esconde) y `atras`, lo que hace el botón Atrás de Telegram.
   */
  mostrar(nodo, { menu: seccion = null, atras = null } = {}) {
    pantalla.replaceChildren(nodo);
    pantalla.scrollTop = 0;
    marcarMenu(seccion);
    volver = atras;
    if (atras) tg.BackButton?.show();
    else tg.BackButton?.hide();
    // Para que un lector de pantalla lea dónde quedó.
    const titulo = nodo.querySelector("h1");
    if (titulo) {
      titulo.tabIndex = -1;
      titulo.focus({ preventScroll: true });
    }
  },

  /** "sueldo", "puedo", "anotar" o "historial". */
  async ir(seccion) {
    await SECCIONES[seccion]();
  },

  // PROVISIONAL (tarea 5): acá va `camino.mjs`, que dibuja `estado.vista`.
  abrirCamino(estado) {
    const titulo = estado.tipo === "puedo" ? "¿Puedo?" : "Anotar un gasto";
    if (estado.origen) {
      pendiente(titulo, { atras: () => verBolsillo(ctx, estado.origen) });
    } else if (estado.tipo === "puedo") {
      pendiente(titulo, { menu: "puedo" });
    } else {
      pendiente(titulo, { atras: () => ctx.ir("sueldo") });
    }
  },

  /** Vuelve a pedir `/api/opciones`: subcategorías nuevas, o el "hoy" tras la medianoche. */
  async refrescar() {
    ultimoPedido += 1;
    const pedido = ultimoPedido;
    const opciones = await ctx.api("/api/opciones");
    // Si después se pidieron otras, estas ya son viejas.
    if (pedido === ultimoPedido) ctx.opciones = opciones;
  },
};

// PROVISIONAL (tareas 5 y 6): se borra cuando estén las pantallas de verdad.
function pendiente(titulo, opciones) {
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  if (opciones.atras) cabeza.append(boton("volver", "Atrás", opciones.atras));
  cabeza.append(el("h1", "", titulo), el("p", "", "Esta pantalla todavía no está lista."));
  vista.append(cabeza);
  ctx.mostrar(vista, opciones);
}

function armarMenu() {
  for (const [seccion, texto] of MENU) {
    const nodo = boton("", undefined, () => ctx.ir(seccion));
    nodo.dataset.ir = seccion;
    nodo.append(icono(seccion));
    if (seccion === "anotar") nodo.setAttribute("aria-label", texto);
    else nodo.append(el("span", "", texto));
    menu.append(nodo);
  }
}

function marcarMenu(seccion) {
  menu.hidden = !seccion;
  for (const nodo of menu.children) {
    if (nodo.dataset.ir === seccion) nodo.setAttribute("aria-current", "page");
    else nodo.removeAttribute("aria-current");
  }
}

function pintarBarras() {
  for (const poner of ["setHeaderColor", "setBackgroundColor", "setBottomBarColor"]) {
    try {
      tg[poner]?.(COLOR_BARRAS);
    } catch {
      // Versiones viejas de Telegram: se queda con sus colores.
    }
  }
}

async function iniciar() {
  if (!tg?.initData) { // Abierta en un navegador común: no hay identidad.
    document.getElementById("fuera").hidden = false;
    pantalla.hidden = true;
    return;
  }
  tg.ready();
  tg.expand();
  pintarBarras();
  tg.BackButton?.onClick(() => volver?.());
  ctx.api = crearApi(tg.initData, (...args) => fetch(...args));
  ctx.nombre = tg.initDataUnsafe?.user?.first_name ?? ""; // Solo para mostrar.
  armarMenu();
  await pedir(ctx, {}, ctx.refrescar, async () => {
    await ctx.ir("sueldo");
    document.body.dataset.lista = "1";
  });
}

iniciar();
