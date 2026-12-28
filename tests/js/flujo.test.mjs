import assert from "node:assert/strict";
import { test } from "node:test";

import {
  atras, avanzar, casillas, comoIngreso, cuerpo, deLectura, destino, diaMarcado, diceQue, editar,
  efectoDelMonto, grupos, motivoDe, nuevo, paraGuardar, puedeSerDelFondo,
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
  bolsillos_para_fallback: [
    { nombre: "necesarios", etiqueta: "Necesarios" },
    { nombre: "fondo", etiqueta: "Fondo personal" },
    { nombre: "lujos", etiqueta: "Lujos" },
  ],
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

test("al confirmar una edición siempre se dice qué se guarda", () => {
  const sola = editar("gasto", { ...GASTO, descripcion: "Comida fuera", subcategoria: null }, OPC);
  assert.equal(sola.descripcion, "");
  assert.equal(diceQue(sola), true);
  assert.equal(diceQue(pasos(sola, campo("descripcion", "almuerzo"))), true);
  // En uno nuevo sin descripción repetiría la categoría, que va en la fila de abajo.
  assert.equal(diceQue(nuevo("gasto")), false);
  assert.equal(diceQue(avanzar(nuevo("gasto"), campo("descripcion", "  "))), false);
  assert.equal(diceQue(avanzar(nuevo("gasto"), campo("descripcion", "almuerzo"))), true);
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

const teclear = (estado, teclas) => pasos(estado, ...[...teclas].map(tec));

test("al volver a un monto escrito, el primer dígito lo reemplaza y borrar lo edita", () => {
  const enDetalle = pasos(teclear(pasos(nuevo("gasto"), cat("comida_fuera", "lujos")), "12"), ir("detalle"));
  const entradas = [
    avanzar(enDetalle, ir("monto")), // Tocó el monto en el detalle.
    atras(enDetalle),
    avanzar(editar("gasto", { ...GASTO, monto: "12" }, OPC), ir("monto")),
    avanzar(atras(atras(enDetalle)), cat("mesada", "")), // Cambió la categoría y vuelve al monto.
  ];
  for (const e of entradas) {
    assert.deepEqual([e.vista, e.monto], ["monto", "12"]);
    assert.equal(teclear(e, "45").monto, "45"); // Solo el primero reemplaza.
    assert.equal(teclear(e, ".5").monto, "12.5"); // El punto agrega centavos.
    assert.equal(pasos(e, tec("borrar"), tec("5")).monto, "15");
  }
});

test("un monto cargado con centavos se puede cambiar", () => {
  const e = avanzar(editar("gasto", GASTO, OPC), ir("monto"));
  assert.equal(teclear(e, "73").monto, "73");
  assert.equal(teclear(e, ".7").monto, "7"); // El punto no hace nada: ya tiene uno.
  assert.equal(pasos(e, tec("borrar"), tec("9")).monto, "5.09");
});

test("escribir de corrido no pierde dígitos", () => {
  const e = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"));
  assert.equal(teclear(e, "123456.78").monto, "123456.78");
  assert.equal(pasos(teclear(e, "9"), tec("borrar"), tec("4"), tec("2")).monto, "42");
});

test("atrás desde el monto de otros vuelve al grupo en que estaba", () => {
  const e = atras(pasos(nuevo("gasto"), { t: "bolsillo", v: "" }, cat("otros", "lujos")));
  assert.deepEqual([e.vista, e.grupo], ["categorias", ""]);
  // Y al pasar a Lujos por los cuadros ya no queda "otros" elegido.
  const enLujos = avanzar(atras(e), { t: "bolsillo", v: "lujos" });
  assert.deepEqual([enLujos.grupo, enLujos.categoria], ["lujos", ""]);
});

test("al cambiar a una categoría de otro grupo, atrás abre ese grupo", () => {
  const detalle = pasos(nuevo("gasto", { bolsillo: "lujos" }), cat("comida_fuera", "lujos"), tec("9"),
    ir("detalle"), ir("categorias"), { ...cat("alimentacion", "necesarios"), grupo: "necesarios" });
  assert.deepEqual([atras(atras(detalle)).vista, atras(atras(detalle)).grupo], ["categorias", "necesarios"]);
});

test("probar con el fondo dura hasta volver atrás", () => {
  for (const [categoria, bolsillo] of [["comida_fuera", "lujos"], ["otros", "necesarios"]]) {
    const e = pasos(nuevo("puedo"), cat(categoria, bolsillo), tec("9"), ir("respuesta"),
      campo("prueba", "fondo"));
    assert.deepEqual([cuerpo(e, OPC).bolsillo, destino(e, OPC)], ["fondo", "fondo"]);
    assert.equal(destino(atras(e), OPC), bolsillo);
    assert.equal(cuerpo(atras(e), OPC).bolsillo, categoria === "otros" ? "necesarios" : null);
  }
});

test("de qué bolsillo sale", () => {
  const e = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"));
  assert.equal(destino(e, OPC), "lujos");
  assert.equal(destino(avanzar(e, campo("delFondo", true)), OPC), "fondo");
  assert.equal(destino(avanzar(e, cat("mesada", "")), OPC), "");
  assert.equal(destino(avanzar(nuevo("ingreso"), cat("bono", "")), OPC), "");
});

test("sacarlo del fondo solo se ofrece si la categoría tiene otro bolsillo", () => {
  const con = (v, bolsillo) => puedeSerDelFondo(avanzar(nuevo("gasto"), cat(v, bolsillo)), OPC);
  assert.equal(con("comida_fuera", "lujos"), true);
  assert.equal(con("personal", "fondo"), false);
  assert.equal(con("mesada", ""), false);
  assert.equal(con("otros", "lujos"), false);
  assert.equal(puedeSerDelFondo(avanzar(nuevo("ingreso"), cat("bono", "")), OPC), false);
  // Una mesada que el chat mandó al fondo: se tiene que poder ver y quitar.
  const chat = editar("gasto", { ...GASTO, categoria: "mesada", bolsillo_elegido: "fondo" }, OPC);
  assert.equal(puedeSerDelFondo(chat, OPC), true);
  assert.equal(puedeSerDelFondo(chat, { ...OPC, bolsillos_con_marcador: [] }), false);
});

test("el día marcado sale de la fecha, también al editar", () => {
  const marcado = (fecha) => diaMarcado(editar("gasto", { ...GASTO, fecha }, OPC), OPC.hoy);
  assert.deepEqual(["2026-12-26", "2026-12-25", "2026-12-24"].map(marcado), ["hoy", "ayer", "otro"]);
  assert.equal(diaMarcado(nuevo("gasto"), OPC.hoy), "hoy");
});

test("otro día empieza en anteayer y recuerda la fecha elegida", () => {
  const dia = (v) => ({ t: "dia", v, hoy: OPC.hoy });
  let e = avanzar(nuevo("gasto"), dia("otro"));
  assert.deepEqual([e.dia, e.otra, diaMarcado(e, OPC.hoy)], ["otro", "2026-12-24", "otro"]);
  e = pasos(e, campo("otra", "2026-12-01"), dia("ayer"), dia("otro"));
  assert.equal(e.otra, "2026-12-01");
  // Uno guardado hoy: "Otro día" tiene que cambiar de día.
  const editado = editar("gasto", { ...GASTO, fecha: OPC.hoy }, OPC);
  assert.equal(avanzar(editado, dia("otro")).otra, "2026-12-24");
});

test("otros se abre en una casilla por bolsillo, con el fondo al final", () => {
  const sueltas = grupos(OPC, "gasto").at(-1);
  assert.deepEqual(casillas(sueltas, OPC, "gasto"), [
    { v: "otros", bolsillo: "necesarios", grupo: "", texto: "Otros: de necesarios" },
    { v: "otros", bolsillo: "lujos", grupo: "", texto: "Otros: de lujos" },
    { v: "otros", bolsillo: "fondo", grupo: "", texto: "Otros: de mi fondo personal" },
    { v: "mesada", bolsillo: "", grupo: "", texto: "Mesada" },
  ]);
  assert.deepEqual(casillas(grupos(OPC, "gasto")[1], OPC, "gasto"),
    [{ v: "comida_fuera", bolsillo: "lujos", grupo: "lujos", texto: "Comida fuera" }]);
});

test("el otros de un ingreso no pregunta por bolsillos", () => {
  const [unico] = grupos(OPC, "ingreso");
  assert.deepEqual(casillas(unico, OPC, "ingreso").map((c) => c.texto), ["Bono", "Otros"]);
});

test("atrás al cambiar algo desde el detalle deja lo que había", () => {
  const nuevoGasto = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"), tec("1"), tec("2"),
    ir("detalle"), campo("descripcion", "tacos"), campo("delFondo", true));
  for (const detalle of [nuevoGasto, editar("gasto", GASTO, OPC)]) {
    const borrado = pasos(detalle, ir("monto"), ...Array(5).fill(tec("borrar")));
    assert.equal(borrado.monto, "");
    assert.deepEqual(atras(borrado), detalle);
    assert.deepEqual(atras(pasos(detalle, ir("monto"), tec("7"))), detalle);
    assert.deepEqual(atras(avanzar(detalle, ir("categorias"))), detalle);
    // Seguir sí lo cambia, y después atrás ya no lo deshace.
    const seguido = pasos(detalle, ir("monto"), tec("7"), ir("detalle"));
    assert.equal(seguido.monto, "7");
    assert.notEqual(atras(seguido)?.monto, detalle.monto);
  }
});

const MES = {
  anio: 2026, mes: 12, bolsillos: [
    { nombre: "lujos", etiqueta: "Lujos", disponible: "16.00" },
    { nombre: "fondo", etiqueta: "Fondo personal", disponible: "65.00" },
  ],
};

test("el monto dice cómo queda el bolsillo del que sale", () => {
  const dice = (e, mes = MES) => efectoDelMonto(e, OPC, mes);
  const e = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"), tec("9"));
  assert.equal(dice(e), "En Lujos quedarían $7");
  assert.equal(dice(avanzar(e, campo("delFondo", true))), "En Fondo personal quedarían $56");
  assert.equal(dice(avanzar(e, cat("mesada", ""))), "No cuenta en ningún bolsillo");
  assert.equal(dice(e, { bolsillos: [] }), ""); // Sin sueldo.
});

test("si no puede ser exacto, el monto no dice nada", () => {
  const dice = (e, opciones = OPC) => efectoDelMonto(e, opciones, MES);
  // Al editar, el monto viejo ya está contado.
  assert.equal(dice(avanzar(editar("gasto", GASTO, OPC), ir("monto"))), "");
  // Un gasto de otro mes no sale de lo que queda este.
  const e = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"), tec("9"), ir("detalle"));
  const viejo = pasos(e, campo("dia", "otro"), campo("otra", "2026-11-30"), ir("monto"));
  assert.equal(dice(viejo), "");
  // Cambió el mes con la app abierta: lo que queda es del anterior.
  assert.equal(dice(e, { ...OPC, hoy: "2027-01-01" }), "");
});

test("un ingreso se reparte, si hay sueldo", () => {
  const e = pasos(nuevo("ingreso"), cat("bono", ""), tec("9"));
  assert.equal(efectoDelMonto(e, { ...OPC, tiene_presupuesto: true }, MES), "Se reparte entre tus bolsillos");
  assert.equal(efectoDelMonto(e, { ...OPC, tiene_presupuesto: false }, { bolsillos: [] }), "");
});

test("al guardar va el sí de la persona y a cuál reemplaza", () => {
  const deNuevo = pasos(nuevo("gasto"), cat("comida_fuera", "lujos"), tec("9"));
  const campos = cuerpo(deNuevo, OPC);
  assert.deepEqual(paraGuardar(campos, deNuevo), { ...campos, confirmado: true, reemplaza: null });
  // Sigue siendo el mismo gasto aunque se le cambie todo.
  const editado = pasos(editar("gasto", GASTO, OPC), ir("categorias"), cat("alimentacion", "necesarios"),
    ir("monto"), tec("8"), ir("detalle"), ir("confirmar"));
  assert.equal(paraGuardar(cuerpo(editado, OPC), editado).reemplaza, 7);
});

// --- con palabras ---

const leida = (cambios = {}) => ({
  lectura: "clave",
  gasto: {
    monto: "18.00", categoria: "comida_fuera", fecha: "2026-12-25", descripcion: "almuerzo",
    bolsillo: null, dudas: [], ...cambios,
  },
});
const leer = (cambios) => deLectura(leida(cambios), "18 del almuerzo ayer", OPC);
const duda = (c) => ({ campo: c, motivo: `duda de ${c}` });

test("un texto claro llega lleno a confirmar", () => {
  const e = leer();
  assert.equal(e.vista, "confirmar");
  assert.equal(diaMarcado(e, OPC.hoy), "ayer");
  assert.deepEqual(cuerpo(e, OPC), {
    monto: "18.00", categoria: "comida_fuera", subcategoria: "", descripcion: "almuerzo",
    fecha: "2026-12-25", bolsillo: null,
  });
  assert.equal(paraGuardar({}, e).lectura, "clave");
  assert.ok(!("lectura" in paraGuardar({}, nuevo("gasto"))));
});

test("lo que falta se pide en su paso", () => {
  assert.equal(leer({ monto: null }).vista, "monto");
  assert.equal(leer({ fecha: null }).vista, "detalle");
  assert.equal(cuerpo(leer({ fecha: null }), OPC).fecha, "");
  const otros = leer({ categoria: "otros", dudas: [duda("categoria")] });
  assert.equal(otros.vista, "categorias");
  const elegido = avanzar(otros, cat("otros", "lujos"));
  assert.deepEqual([elegido.vista, elegido.dudas], ["detalle", []]);
  assert.equal(cuerpo(elegido, OPC).bolsillo, "lujos");
  assert.equal(leer({ categoria: "otros", bolsillo: "lujos" }).vista, "confirmar");
  assert.equal(avanzar(leer({ categoria: "otros", monto: null }), cat("otros", "lujos")).vista, "monto");
});

test("del fondo prende el interruptor, y se puede apagar", () => {
  const e = leer({ bolsillo: "fondo" });
  assert.equal(cuerpo(e, OPC).bolsillo, "fondo");
  assert.equal(cuerpo(avanzar(e, campo("delFondo", false)), OPC).bolsillo, null);
});

test("cambiar un campo quita su duda y deja las demás", () => {
  const e = leer({ dudas: [duda("monto"), duda("categoria"), duda("fecha"), duda("persona")] });
  const campos = (estado) => estado.dudas.map((d) => d.campo);
  const conMonto = pasos(e, ir("monto"), tec("9"), ir("detalle"));
  assert.deepEqual([conMonto.monto, campos(conMonto)], ["9", ["categoria", "fecha", "persona"]]);
  const conCategoria = pasos(conMonto, ir("categorias"), cat("alimentacion", "necesarios"));
  assert.deepEqual([conCategoria.vista, campos(conCategoria)], ["detalle", ["fecha", "persona"]]);
  assert.deepEqual(campos(avanzar(conCategoria, ir("confirmar"))), ["persona"]);
  assert.equal(motivoDe(e, "fecha"), "duda de fecha");
  assert.equal(motivoDe(nuevo("gasto"), "fecha"), "");
});

test("arrepentirse de un cambio devuelve la duda", () => {
  const e = leer({ dudas: [duda("categoria")] });
  const vuelta = atras(avanzar(e, ir("categorias")));
  assert.deepEqual([vuelta.vista, vuelta.dudas.length], ["detalle", 1]);
});

test("atrás desde lo leído vuelve al texto, sin restos de la lectura", () => {
  assert.deepEqual(recorrido(leer()), ["confirmar", "detalle", "mapa"]);
  for (const cambios of [{ monto: null }, { fecha: null }, { categoria: "otros" }]) {
    assert.deepEqual(atras(leer(cambios)), { ...nuevo("gasto"), texto: "18 del almuerzo ayer" });
  }
  const aMano = pasos(atras(atras(leer())), { t: "bolsillo", v: "lujos" }, cat("comida_fuera", "lujos"));
  assert.deepEqual([aMano.vista, aMano.monto, aMano.lectura], ["monto", "", null]);
});

test("si era un ingreso, sigue como ingreso con lo leído", () => {
  const e = avanzar(comoIngreso(leer()), cat("bono", ""));
  assert.deepEqual([e.tipo, e.vista, e.monto, e.lectura], ["ingreso", "monto", "18.00", null]);
  assert.equal(cuerpo(e, OPC).fecha, "2026-12-25");
});
