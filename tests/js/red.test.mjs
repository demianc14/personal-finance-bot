import assert from "node:assert/strict";
import { test } from "node:test";

import { alFallar, crearApi, NoExiste, SinRespuesta, unaVez }
  from "../../src/family_expense_bot/app/static/red.mjs";

const responde = (status, cuerpo) => async () => new Response(cuerpo, { status });

test("pide con la firma de Telegram y manda el cuerpo como JSON", async () => {
  const pedidos = [];
  const api = crearApi("firma", async (ruta, opciones) => {
    const { signal, ...resto } = opciones;
    assert.equal(signal.aborted, false);
    pedidos.push([ruta, resto]);
    return new Response('{"ok":1}');
  });
  assert.deepEqual(await api("/api/opciones"), { ok: 1 });
  await api("/api/gastos", { monto: "9" });
  assert.deepEqual(pedidos, [
    ["/api/opciones", { method: "GET", headers: { Authorization: "tma firma" }, body: undefined }],
    ["/api/gastos", {
      method: "POST",
      headers: { Authorization: "tma firma", "Content-Type": "application/json" },
      body: '{"monto":"9"}',
    }],
  ]);
});

test("un error del servidor se lee tal cual", async () => {
  const api = crearApi("x", responde(422, '{"detail":"El monto tiene que ser mayor que cero"}'));
  await assert.rejects(api("/api/gastos", {}), { message: "El monto tiene que ser mayor que cero" });
  const guardado = crearApi("x", responde(500, '{"detail":"No pude guardar: no quedó registrado."}'));
  await assert.rejects(guardado("/api/gastos", {}),
    (e) => alFallar(e, "guardó").mensaje === "No pude guardar: no quedó registrado.");
});

test("si falta un campo, un aviso corto", async () => {
  const api = crearApi("x", responde(422, '{"detail":[{"loc":["body","monto"]}]}'));
  await assert.rejects(api("/api/gastos", {}), { message: "Revisa los campos del formulario" });
});

test("sin conexión no se invita a repetir", async () => {
  const api = crearApi("x", async () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(api("/api/gastos", {}), (e) => /no sé si se guardó/.test(alFallar(e, "guardó").mensaje));
});

test("una respuesta que no es del servidor tampoco dice si se guardó", async () => {
  // Un 502 del túnel, o un 201 con el cuerpo cortado a la mitad.
  for (const [status, cuerpo] of [[502, "<html>Bad gateway</html>"], [201, '{"id":']]) {
    const api = crearApi("x", responde(status, cuerpo));
    await assert.rejects(api("/api/gastos", {}), SinRespuesta);
  }
});

test("doble toque guarda una vez", async () => {
  let n = 0;
  const guardar = unaVez(async () => { n += 1; await new Promise((r) => setTimeout(r, 5)); return n; });
  assert.deepEqual(await Promise.all([guardar(), guardar()]), [1, 1]);
  assert.equal(await guardar(), 2);
});

test("después de un fallo se puede volver a intentar", async () => {
  let n = 0;
  const guardar = unaVez(async () => { n += 1; if (n === 1) throw new Error("no"); return n; });
  await assert.rejects(guardar(), { message: "no" });
  assert.equal(await guardar(), 2);
});

// Como `fetch`: al cortarlo rechaza, también a mitad del cuerpo.
const hastaQueCorten = (signal) => new Promise((_, rechazar) => {
  signal.addEventListener("abort", () => rechazar(signal.reason));
});

test("un servidor que no contesta se corta y no se sabe qué pasó", async () => {
  const nunca = (_, { signal }) => hastaQueCorten(signal);
  const aMedias = (status) => async (_, { signal }) =>
    ({ ok: status < 400, status, json: () => hastaQueCorten(signal) });
  for (const fetch of [nunca, aMedias(201), aMedias(422)]) {
    await assert.rejects(crearApi("x", fetch, 5)("/api/gastos", {}), SinRespuesta);
  }
});

test("si contesta a tiempo no se corta después", async () => {
  let senal;
  const api = crearApi("x", async (_, { signal }) => { senal = signal; return new Response("{}"); }, 5);
  await api("/api/opciones");
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(senal.aborted, false);
});

test("solo se ofrece repetir si se sabe que no pasó", () => {
  for (const hecho of ["guardó", "borró"]) {
    assert.deepEqual(alFallar(new Error("no quedó registrado"), hecho),
      { mensaje: "no quedó registrado", repetir: true });
    assert.deepEqual(alFallar(new SinRespuesta("x"), hecho), {
      mensaje: `Se cortó la conexión y no sé si se ${hecho}. Mira tu historial antes de intentarlo de nuevo.`,
      repetir: false,
    });
  }
});

test("si lo que se cambia ya no existe, no se ofrece repetir", async () => {
  const mensaje = "Ese gasto no existe o ya se borró";
  const api = crearApi("x", responde(404, JSON.stringify({ detail: mensaje })));
  await assert.rejects(api("/api/gastos/7/anular", { confirmado: true }), (e) => {
    assert.ok(e instanceof NoExiste);
    assert.deepEqual(alFallar(e, "borró"), { mensaje, repetir: false });
    return true;
  });
});

test("una llamada lenta puede pedir más tiempo que las demás", async () => {
  const lenta = async (_, { signal }) => {
    await Promise.race([new Promise((r) => setTimeout(r, 20)), hastaQueCorten(signal)]);
    return new Response("{}");
  };
  const api = crearApi("x", lenta, 5);
  assert.deepEqual(await api("/api/gastos/leer", {}, 5000), {});
  await assert.rejects(api("/api/gastos", {}), SinRespuesta);
});
