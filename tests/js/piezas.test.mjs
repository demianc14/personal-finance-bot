import assert from "node:assert/strict";
import { test } from "node:test";

import { crecer, pedir } from "../../src/family_expense_bot/app/static/piezas.mjs";

// Lo mínimo de una página para probar lo que pasa sin mirar cómo se ve.
class Nodo {
  constructor(tag) { Object.assign(this, { tag, hijos: [], style: {}, isConnected: false }); }
  append(...hijos) { this.hijos.push(...hijos); }
  setAttribute() {}
  addEventListener(_, accion) { this.tocar = accion; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 360, height: 560 }; }
  buscar(tag) { return this.hijos.find((h) => h.tag === tag); }
}
globalThis.document = { createElement: (tag) => new Nodo(tag) };

function pantalla() {
  const ctx = {
    nodo: null,
    mostrar(nodo) {
      if (ctx.nodo) ctx.nodo.isConnected = false;
      nodo.isConnected = true;
      ctx.nodo = nodo;
    },
  };
  return ctx;
}

const calla = (t) => t.mock.method(console, "error", () => {});

test("si dibujar falla se ofrece reintentar y queda en la consola", async (t) => {
  const consola = calla(t);
  const ctx = pantalla();
  let falla = true;
  const lista = new Nodo("section");
  await pedir(ctx, {}, async () => 1, () => {
    if (falla) throw new TypeError("x is undefined");
    ctx.mostrar(lista);
  });
  assert.equal(ctx.nodo.buscar("h1").textContent, "No pude mostrar esta pantalla.");
  assert.equal(consola.mock.calls[0].arguments[0].message, "x is undefined");
  falla = false;
  await ctx.nodo.buscar("button").tocar();
  assert.equal(ctx.nodo, lista);
});

test("un error del servidor se dice tal cual", async () => {
  const ctx = pantalla();
  await pedir(ctx, {}, async () => { throw new Error("Esta app es privada"); }, () => {});
  assert.equal(ctx.nodo.buscar("h1").textContent, "Esta app es privada");
});

test("lo que llega tarde no pinta encima de otra pantalla", async () => {
  for (const termina of [async () => 1, async () => { throw new Error("tarde"); }]) {
    const ctx = pantalla();
    const otra = new Nodo("section");
    const pedido = pedir(ctx, {}, termina, () => assert.fail("no debía dibujar"));
    ctx.mostrar(otra);
    await pedido;
    assert.equal(ctx.nodo, otra);
  }
});

test("mientras crece no recibe toques, y siempre los recupera", async (t) => {
  for (const termina of ["resolve", "reject"]) { // reject: la animación se canceló.
    globalThis.matchMedia = () => ({ matches: false });
    const animacion = Promise.withResolvers();
    const nodo = new Nodo("div");
    nodo.animate = () => ({ finished: animacion.promise });
    crecer(nodo);
    assert.equal(nodo.style.pointerEvents, "none");
    animacion[termina]();
    await animacion.promise.catch(() => {});
    await null;
    assert.equal(nodo.style.pointerEvents, "");
  }

  // Sin movimiento no hay animación, pero el segundo toque caería igual.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  globalThis.matchMedia = () => ({ matches: true });
  const quieto = new Nodo("div");
  quieto.animate = () => assert.fail("no debía animar");
  crecer(quieto);
  assert.equal(quieto.style.pointerEvents, "none");
  t.mock.timers.tick(440);
  assert.equal(quieto.style.pointerEvents, "");
});
