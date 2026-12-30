// Arranque, menú y botón Atrás de Telegram. Las pantallas viven en sus módulos y
// reciben `ctx`, lo único que comparten.

import { abrirCamino } from "./camino.mjs";
import { nuevo } from "./flujo.mjs";
import { verHistorial } from "./historial.mjs";
import { boton, el, icono, pedir } from "./piezas.mjs";
import { verNombre } from "./plan.mjs";
import { crearApi } from "./red.mjs";
import { verSueldo } from "./sueldo.mjs";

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
let alRefrescar = null;
let ultimoPedido = 0;
let ultimoAplicado = 0;

const SECCIONES = {
  sueldo: () => verSueldo(ctx),
  puedo: () => ctx.abrirCamino(nuevo("puedo")),
  anotar: () => ctx.abrirCamino(nuevo("gasto")),
  historial: () => verHistorial(ctx),
};

const ctx = {
  api: null,
  opciones: null,
  nombre: "", // El que eligió la persona o, antes de elegirlo, el de Telegram.
  pospuestos: new Set(), // Pagos con "Todavía no me llega": se pregunta otra vez al abrir la app.

  /**
   * Cambia de pantalla. `menu` es la sección que se marca abajo (sin ella, el menú
   * se esconde) y `atras`, lo que hace el botón Atrás de Telegram. `refrescado` avisa
   * que las opciones son nuevas (puede ser otro día) mientras la pantalla sigue ahí.
   */
  mostrar(nodo, { menu: seccion = null, atras = null, refrescado = null } = {}) {
    pantalla.replaceChildren(nodo);
    pantalla.scrollTop = 0;
    marcarMenu(seccion);
    volver = atras;
    alRefrescar = refrescado;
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

  /** ¿Puedo?, un gasto o un ingreso: un estado de `nuevo(...)` o de `editar(...)`. */
  abrirCamino(estado) {
    return abrirCamino(ctx, estado);
  },

  /** Vuelve a pedir `/api/opciones`: subcategorías nuevas, o el "hoy" tras la medianoche. */
  async refrescar() {
    ultimoPedido += 1;
    const pedido = ultimoPedido;
    const opciones = await ctx.api("/api/opciones");
    // Si ya llegó la respuesta de un pedido posterior, estas son viejas.
    if (pedido < ultimoAplicado) return;
    ultimoAplicado = pedido;
    ctx.opciones = opciones;
    ctx.nombre = opciones.nombre ?? ctx.nombre;
    alRefrescar?.();
  },
};

/** La app volvió a la vista: pudo pasar la medianoche. */
async function despertar() {
  if (document.hidden || !ctx.opciones) return;
  try {
    await ctx.refrescar();
  } catch {
    // Nadie pidió nada: se sigue con lo que había, y "Revisar" vuelve a pedirlas.
  }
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

/** Al desplazarse o escribir, deslizar hacia abajo minimizaría la app. */
function sinMinimizarAlDeslizar() {
  // Antes de la 7.7 no existe, y el SDK llenaría la consola de avisos.
  if (tg.isVersionAtLeast?.("7.7")) tg.disableVerticalSwipes?.();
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
  sinMinimizarAlDeslizar();
  tg.BackButton?.onClick(() => volver?.());
  document.addEventListener("visibilitychange", despertar);
  tg.onEvent?.("activated", despertar);
  ctx.api = crearApi(tg.initData, (...args) => fetch(...args));
  ctx.nombre = tg.initDataUnsafe?.user?.first_name ?? ""; // Solo para mostrar.
  armarMenu();
  await pedir(ctx, {}, ctx.refrescar, async () => {
    if (ctx.opciones.guarda_plan && ctx.opciones.nombre === null) verNombre(ctx);
    else await ctx.ir("sueldo");
    document.body.dataset.lista = "1";
  });
}

iniciar();
