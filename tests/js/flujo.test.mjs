import assert from "node:assert/strict";
import { test } from "node:test";

import {
  atras, avanzar, cuerpo, editar, grupos, nuevo,
} from "../../src/family_expense_bot/app/static/flujo.mjs";

// Con la forma de /api/opciones; datos inventados.
const categoria = (nombre, bolsillo_nombre, bolsillo) => ({
  nombre, descripcion: "", bolsillo_nombre, bolsillo,
});
const OPC = {
  hoy: "2026-12-26",
  fallback: "otros",
  categorias: [
    categoria("alimentacion", "necesarios", "Necesarios"),
    categoria("comida_fuera", "lujos", "Lujos"),
    categoria("mesada", null, null),
    categoria("personal", "fondo", "Fondo personal"),
    categoria("otros", null, null),
  ],
  categorias_ingreso: [{ nombre: "bono", descripcion: "" }, { nombre: "otros", descripcion: "" }],
  bolsillos_con_marcador: [{ nombre: "fondo", etiqueta: "Fondo personal" }],
};

const GASTO = {
  id: 7, monto: "5.00", categoria: "comida_fuera", subcategoria: null,
  descripcion: "x", fecha: "2026-10-01", bolsillo_elegido: null,
};

const pasos = (estado, ...acciones) => acciones.reduce(avanzar, estado);
const cat = (v, bolsillo) => ({ t: "categoria", v, bolsillo });
const tec = (v) => ({ t: "tecla", v });
const ir = (vista) => ({ t: "ir", vista });
const campo = (c, v) => ({ t: "campo", campo: c, v });

function recorrido(estado) {
  const vistas = [];
  for (let e = estado; e; e = atras(e)) {
    vistas.push(e.vista);
    assert.ok(vistas.length < 10, `atrás no sale: ${vistas}`);
  }
  return vistas;
}

test("dónde empieza cada camino", () => {
  assert.equal(nuevo("gasto").vista, "mapa");
  assert.equal(nuevo("puedo").vista, "mapa");
  assert.equal(nuevo("gasto", { bolsillo: "lujos" }).vista, "categorias");
  assert.equal(nuevo("gasto", { bolsillo: "" }).vista, "categorias");
  assert.equal(nuevo("ingreso").vista, "categorias");
});

test("los pasos en orden", () => {
  let e = pasos(nuevo("gasto"), { t: "bolsillo", v: "lujos" });
  assert.deepEqual([e.vista, e.bolsillo], ["categorias", "lujos"]);
  e = avanzar(e, cat("comida_fuera", "lujos"));
  assert.equal(e.vista, "monto");
  e = pasos(e, tec("1"), tec("2"), ir("detalle"), campo("descripcion", "tacos"));
  assert.deepEqual([e.vista, e.monto, e.descripcion], ["detalle", "12", "tacos"]);
});

test("avanzar no toca el estado que recibe", () => {
  const antes = Object.freeze(pasos(nuevo("gasto"), cat("comida_fuera", "lujos"), tec("9")));
  const copia = { ...antes };
  for (const accion of [{ t: "bolsillo", v: "fondo" }, cat("mesada", ""), tec("1"),
    campo("descripcion", "y"), ir("detalle")]) {
    assert.notEqual(avanzar(antes, accion), antes);
  }
  assert.deepEqual(antes, copia);
});

test("al cambiar de categoría no sobrevive el bolsillo ni el fondo ni la subcategoría", () => {
  let e = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"), tec("9"), ir("detalle"),
    campo("delFondo", true), campo("subcategoria", "Tacos"), ir("categorias"), cat("otros"));
  assert.deepEqual([e.bolsillo, e.delFondo, e.subcategoria], ["", false, ""]);
  assert.equal(cuerpo(e, OPC).bolsillo, null); // el servidor pide elegirlo
  e = avanzar(e, cat("otros", "lujos"));
  assert.equal(cuerpo(e, OPC).bolsillo, "lujos");
});

test("elegir la misma categoría conserva lo marcado", () => {
  const e = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"), tec("9"), ir("detalle"),
    campo("delFondo", true), campo("subcategoria", "Tacos"), ir("categorias"), cat("comida_fuera"));
  assert.deepEqual([e.bolsillo, e.delFondo, e.subcategoria], ["lujos", true, "Tacos"]);
});

test("cambiar de bolsillo suelta la categoría", () => {
  const e = pasos(nuevo("gasto"), { t: "bolsillo", v: "lujos" }, cat("comida_fuera", "lujos"),
    campo("delFondo", true), ir("mapa"), { t: "bolsillo", v: "necesarios" });
  assert.deepEqual([e.categoria, e.delFondo, e.bolsillo], ["", false, "necesarios"]);
});

test("atrás recorre cada camino hasta salir", () => {
  const gasto = pasos(nuevo("gasto"), { t: "bolsillo", v: "lujos" }, cat("comida_fuera", "lujos"),
    tec("9"), ir("detalle"), ir("confirmar"));
  assert.deepEqual(recorrido(gasto), ["confirmar", "detalle", "monto", "categorias", "mapa"]);
  const desdeBolsillo = pasos(nuevo("gasto", { bolsillo: "lujos" }), cat("comida_fuera"));
  assert.deepEqual(recorrido(desdeBolsillo), ["monto", "categorias"]);
  const puedo = pasos(nuevo("puedo"), { t: "bolsillo", v: "lujos" }, cat("comida_fuera", "lujos"),
    tec("9"), ir("respuesta"));
  assert.deepEqual(recorrido(puedo), ["respuesta", "monto", "categorias", "mapa"]);
  const ingreso = pasos(nuevo("ingreso"), cat("bono"), tec("9"), ir("detalle"), ir("confirmar"));
  assert.deepEqual(recorrido(ingreso), ["confirmar", "detalle", "monto", "categorias"]);
  for (const tipo of ["puedo", "gasto", "ingreso"]) {
    assert.deepEqual(recorrido(avanzar(nuevo(tipo), ir("listo"))), ["listo"]);
  }
});

test("cambiar algo desde el detalle vuelve al detalle", () => {
  const detalle = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"), tec("9"), ir("detalle"));
  const enCategorias = avanzar(detalle, ir("categorias"));
  assert.equal(atras(enCategorias).vista, "detalle");
  assert.equal(avanzar(enCategorias, cat("mesada", "")).vista, "detalle");
  assert.equal(atras(avanzar(detalle, ir("monto"))).vista, "detalle");
  // De vuelta en el detalle, atrás sigue el orden de siempre.
  assert.equal(atras(atras(enCategorias)).vista, "monto");
});

test("editar: atrás desde el detalle sale, y un cambio vuelve a él", () => {
  const e = editar("gasto", GASTO, OPC);
  assert.deepEqual(recorrido(e), ["detalle"]);
  assert.deepEqual(recorrido(avanzar(e, ir("categorias"))), ["categorias", "detalle"]);
  assert.deepEqual(recorrido(avanzar(e, ir("monto"))), ["monto", "detalle"]);
  assert.deepEqual(recorrido(avanzar(e, ir("confirmar"))), ["confirmar", "detalle"]);
});

test("editar un gasto de comida pagado del fondo", () => {
  const e = editar("gasto", { ...GASTO, bolsillo_elegido: "fondo" }, OPC);
  assert.deepEqual([e.vista, e.bolsillo, e.delFondo], ["detalle", "lujos", true]);
  assert.deepEqual(cuerpo(e, OPC), { monto: "5.00", categoria: "comida_fuera", subcategoria: "",
    descripcion: "x", fecha: "2026-10-01", bolsillo: "fondo" });
});

test("editar conserva la fecha, sea hoy, ayer u otro día", () => {
  for (const fecha of ["2026-12-26", "2026-12-25", "2026-10-01"]) {
    const e = editar("gasto", { ...GASTO, fecha }, OPC);
    assert.deepEqual([e.dia, e.otra], ["otro", fecha]);
    assert.equal(cuerpo(e, OPC).fecha, fecha);
  }
});

test("editar no mueve el gasto aunque pase la medianoche antes de guardar", () => {
  const e = editar("gasto", { ...GASTO, fecha: "2026-12-31" }, { ...OPC, hoy: "2026-12-31" });
  assert.equal(cuerpo(e, { ...OPC, hoy: "2027-01-01" }).fecha, "2026-12-31");
  // Si la persona elige otro día, vale lo que eligió.
  const hoy = avanzar(e, campo("dia", "hoy"));
  assert.equal(cuerpo(hoy, { ...OPC, hoy: "2027-01-01" }).fecha, "2027-01-01");
});

test("una descripción que salió sola se vuelve a derivar", () => {
  for (const [subcategoria, descripcion] of [[null, "Comida fuera"], ["Tacos", "Tacos"]]) {
    const e = editar("gasto", { ...GASTO, subcategoria, descripcion }, OPC);
    assert.equal(e.descripcion, "");
    assert.equal(cuerpo(e, OPC).descripcion, descripcion);
    const otra = pasos(e, ir("categorias"), cat("alimentacion", "necesarios"));
    assert.equal(cuerpo(otra, OPC).descripcion, "Alimentación");
  }
});

test("una descripción escrita se conserva al editar", () => {
  // Con subcategoría, el nombre de la categoría no es lo que saldría solo.
  for (const [subcategoria, descripcion] of [[null, "x"], ["Tacos", "Comida fuera"]]) {
    const e = editar("gasto", { ...GASTO, subcategoria, descripcion }, OPC);
    assert.equal(cuerpo(e, OPC).descripcion, descripcion);
  }
});

test("editar un otros sin bolsillo lo pide", () => {
  const e = editar("gasto", { ...GASTO, categoria: "otros" }, OPC);
  assert.deepEqual([e.vista, e.bolsillo, e.reemplaza], ["categorias", "", 7]);
  // Sin elegirlo no hay detalle al que volver.
  assert.equal(atras(e), null);
  const elegido = avanzar(e, cat("otros", "lujos"));
  assert.deepEqual([elegido.vista, elegido.descripcion], ["detalle", "x"]);
  assert.equal(cuerpo(elegido, OPC).bolsillo, "lujos");
});

test("al pedir el bolsillo, la subcategoría solo sigue con otros", () => {
  const e = editar("gasto", { ...GASTO, categoria: "otros", subcategoria: "Varios" }, OPC);
  assert.equal(avanzar(e, cat("otros", "lujos")).subcategoria, "Varios");
  assert.equal(avanzar(e, cat("comida_fuera", "lujos")).subcategoria, "");
});

test("editar un otros con bolsillo lo conserva", () => {
  const e = editar("gasto", { ...GASTO, categoria: "otros", bolsillo_elegido: "necesarios" }, OPC);
  assert.deepEqual([e.vista, e.bolsillo, e.delFondo], ["detalle", "necesarios", false]);
  assert.equal(cuerpo(e, OPC).bolsillo, "necesarios");
});

test("un ingreso de otros no pide bolsillo ni lo manda", () => {
  const e = editar("ingreso", { id: 3, monto: "40.00", categoria: "otros", subcategoria: null,
    descripcion: "venta", fecha: "2026-12-26" }, OPC);
  assert.deepEqual([e.vista, e.reemplaza], ["detalle", 3]);
  assert.deepEqual(cuerpo(e, OPC), { monto: "40.00", categoria: "otros", subcategoria: "",
    descripcion: "venta", fecha: OPC.hoy });
});

test("sin descripción se usa la categoría", () => {
  let e = nuevo("gasto", { bolsillo: "lujos" });
  e = avanzar(e, { t: "categoria", v: "comida_fuera" });
  e = avanzar(e, { t: "tecla", v: "9" });
  assert.deepEqual(cuerpo(e, OPC), { monto: "9", categoria: "comida_fuera", subcategoria: "",
    descripcion: "Comida fuera", fecha: OPC.hoy, bolsillo: null });
});

test("sin descripción va primero la subcategoría", () => {
  const e = pasos(nuevo("gasto"), cat("comida_fuera"), campo("subcategoria", "Tacos"),
    campo("descripcion", "   "));
  assert.equal(cuerpo(e, OPC).descripcion, "Tacos");
});

test("un punto suelto no llega al servidor", () => {
  const e = pasos(nuevo("gasto"), cat("comida_fuera"), tec("9"), tec("."));
  assert.equal(cuerpo(e, OPC).monto, "9");
});

test("con la app abierta pasada la medianoche, hoy es el día nuevo", () => {
  const e = pasos(nuevo("gasto"), cat("comida_fuera"), tec("9"));
  assert.equal(cuerpo(e, { ...OPC, hoy: "2026-12-27" }).fecha, "2026-12-27");
});

test("del fondo y otros mandan su bolsillo", () => {
  const e = { ...nuevo("gasto"), categoria: "comida_fuera", monto: "9", delFondo: true };
  assert.equal(cuerpo(e, OPC).bolsillo, "fondo");
  const o = avanzar(nuevo("gasto", { bolsillo: "" }), { t: "categoria", v: "otros", bolsillo: "lujos" });
  assert.equal(cuerpo(o, OPC).bolsillo, "lujos");
});

test("los grupos salen de las opciones, con lo que no tiene bolsillo al final", () => {
  assert.deepEqual(
    grupos(OPC, "gasto").map((g) => [g.bolsillo, g.etiqueta, g.categorias.map((c) => c.nombre)]),
    [
      ["necesarios", "Necesarios", ["alimentacion"]],
      ["lujos", "Lujos", ["comida_fuera"]],
      ["fondo", "Fondo personal", ["personal"]],
      ["", "Sin bolsillo fijo", ["mesada", "otros"]],
    ],
  );
});

test("el fondo va después de los demás bolsillos aunque llegue antes", () => {
  const opciones = { ...OPC, categorias: [...OPC.categorias].reverse() };
  assert.deepEqual(grupos(opciones, "gasto").map((g) => g.bolsillo), ["lujos", "necesarios", "fondo", ""]);
});

test("mesada no se pregunta en puedo", () => {
  assert.deepEqual(grupos(OPC, "puedo").at(-1).categorias.map((c) => c.nombre), ["otros"]);
});

test("un ingreso tiene sus propias categorías, en un solo grupo", () => {
  const [unico, ...resto] = grupos(OPC, "ingreso");
  assert.equal(resto.length, 0);
  assert.deepEqual([unico.bolsillo, unico.categorias.map((c) => c.nombre)], ["", ["bono", "otros"]]);
});
