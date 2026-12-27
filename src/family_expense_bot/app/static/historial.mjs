// El historial: la lista por día, un movimiento y borrarlo. Editar abre el mismo
// camino que anotar.

import { editar } from "./flujo.mjs";
import {
  conDetalle, conSigno, deDonde, dondeSeAnoto, fechaLarga, historial, humano, resumen, tituloDeDia,
} from "./logica.mjs";
import {
  avisar, aviso, boton, crecer, el, fila, numero, pedir, sinToques, vibrar,
} from "./piezas.mjs";
import { alFallar, unaVez } from "./red.mjs";

const MENU = { menu: "historial" };
const RUTAS = { gasto: "/api/gastos", ingreso: "/api/ingresos" };

/** Siempre pide los movimientos de nuevo: se llega acá después de guardar o de borrar. */
export function verHistorial(ctx) {
  // Si falla uno no se muestra ninguno: una lista a medias parecería completa.
  const pedido = () => Promise.all([ctx.api(RUTAS.gasto), ctx.api(RUTAS.ingreso), ctx.refrescar()]);
  return pedir(ctx, MENU, pedido, ([{ gastos }, { ingresos }]) => {
    mostrarLista(ctx, historial(gastos, ingresos));
  });
}

function mostrarLista(ctx, tramos) {
  const vista = el("div", "vista dentro historial");
  vista.append(el("h1", "", "Historial"));
  if (!tramos.length) {
    const vacio = el("div", "bloque vacio");
    vacio.append(el("p", "", "Todavía no hay movimientos."));
    vista.append(vacio);
  }
  const titulos = [];
  for (const { aviso: texto, fecha, movimientos } of tramos) {
    if (texto) {
      vista.append(el("p", "corte", texto));
      continue;
    }
    const titulo = el("h2");
    titulos.push([titulo, fecha]);
    const lista = el("ul");
    for (const m of movimientos) {
      const renglon = el("li");
      renglon.append(filaMovimiento(m, (evento) => crecer(mostrarMovimiento(ctx, m), evento)));
      lista.append(renglon);
    }
    vista.append(titulo, lista);
  }
  // Si pasa la medianoche con la lista abierta, lo de "Hoy" pasa a "Ayer".
  const refrescado = () => {
    for (const [titulo, fecha] of titulos) titulo.textContent = tituloDeDia(fecha, ctx.opciones.hoy);
  };
  refrescado();
  ctx.mostrar(vista, { ...MENU, refrescado });
  sinToques(vista);
}

function filaMovimiento(movimiento, alTocar) {
  const nodo = boton("movimiento", undefined, alTocar);
  const texto = el("span");
  texto.append(el("strong", "", movimiento.descripcion), el("small", "", resumen(movimiento)));
  nodo.append(texto, el("b", "", conSigno(movimiento)));
  return nodo;
}

// --- Un movimiento ---

function mostrarMovimiento(ctx, movimiento) {
  const { tipo, categoria, subcategoria, fecha } = movimiento;
  const atras = () => ctx.ir("historial");
  const vista = el("div", "vista dentro paso suelto");
  const monto = el("div", "tarjeta");
  monto.append(
    numero("strong", "grande", conSigno(movimiento)),
    el("p", "", deDonde(movimiento, ctx.opciones)),
  );

  const filas = el("dl", "filas");
  fila(filas, "Categoría", humano(categoria));
  if (subcategoria) fila(filas, "Subcategoría", subcategoria);
  const dia = fila(filas, "Fecha", fechaLarga(fecha, ctx.opciones.hoy));
  fila(filas, "Lo anotaste en", dondeSeAnoto(movimiento));

  const fin = el("div", "fin");
  if (movimiento.editable === false) { // Los ingresos llegan sin este dato: siempre se editan.
    fin.append(el("p", "", "Su categoría ya no está activa: se puede borrar, pero no editar."));
  } else {
    fin.append(boton("principal", "Editar", () => {
      ctx.abrirCamino(editar(tipo, movimiento, ctx.opciones));
    }));
  }
  fin.append(boton("segundo borrar", "Borrar", () => confirmarBorrado(ctx, movimiento)));
  vista.append(
    boton("volver", "Atrás", atras), monto, el("h1", "", movimiento.descripcion), filas, fin,
  );
  const refrescado = () => { dia.textContent = fechaLarga(fecha, ctx.opciones.hoy); };
  ctx.mostrar(vista, { atras, refrescado });
  return vista;
}

// --- Borrar ---

function confirmarBorrado(ctx, movimiento) {
  const { tipo, descripcion, fecha } = movimiento;
  const paso = { borrando: false, alHistorial: false };
  const volver = () => {
    // Irse mientras borra dejaría sin saber si se borró.
    if (paso.borrando) return;
    if (paso.alHistorial) ctx.ir("historial");
    else sinToques(mostrarMovimiento(ctx, movimiento));
  };

  const vista = el("div", "vista dentro paso confirma");
  const filas = el("dl", "filas");
  fila(filas, "Qué", descripcion);
  fila(filas, "Categoría", conDetalle(movimiento));
  const dia = fila(filas, "Fecha", fechaLarga(fecha, ctx.opciones.hoy));

  const error = aviso();
  const no = boton("segundo", "No, dejarlo", volver);
  // Un solo `unaVez` por confirmación: un doble toque borra una vez.
  const si = boton("principal", "Sí, borrar", unaVez(() => borrar(ctx, movimiento, paso, { si, no, error })));
  const fin = el("div", "fin");
  fin.append(error, si, no);
  vista.append(
    el("h1", "", `¿Borro este ${tipo}?`),
    numero("strong", "grande", conSigno(movimiento)),
    el("p", "efecto", deDonde(movimiento, ctx.opciones)),
    filas,
    fin,
  );
  const refrescado = () => { dia.textContent = fechaLarga(fecha, ctx.opciones.hoy); };
  ctx.mostrar(vista, { atras: volver, refrescado });
  sinToques(vista);
  vibrar("notificationOccurred", "warning");
}

async function borrar(ctx, { tipo, id }, paso, { si, no, error }) {
  paso.borrando = true;
  error.textContent = "";
  si.setAttribute("aria-busy", "true");
  no.disabled = true;
  try {
    await ctx.api(`${RUTAS[tipo]}/${id}/anular`, { confirmado: true });
  } catch (e) {
    paso.borrando = false;
    si.removeAttribute("aria-busy");
    no.disabled = false;
    const { mensaje, repetir } = alFallar(e, "borró");
    if (!repetir) { // Ya no está, o no se sabe si se borró: se manda a mirar.
      paso.alHistorial = true;
      si.replaceWith(boton("principal", "Ver mi historial", () => ctx.ir("historial")));
      no.remove();
    }
    avisar(error, mensaje);
    vibrar("notificationOccurred", "error");
    return;
  }
  vibrar("notificationOccurred", "success");
  // Sin esperarla: lo que se hace una sola vez es borrar.
  ctx.ir("historial");
}
