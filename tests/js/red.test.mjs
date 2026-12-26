import assert from "node:assert/strict";
import { test } from "node:test";

import { crearApi, mensajeAlGuardar, SinRespuesta, unaVez }
  from "../../src/family_expense_bot/app/static/red.mjs";

const responde = (status, cuerpo) => async () => new Response(cuerpo, { status });

test("pide con la firma de Telegram y manda el cuerpo como JSON", async () => {
  const pedidos = [];
  const api = crearApi("firma", async (ruta, opciones) => {
    pedidos.push([ruta, opciones]);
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
    (e) => mensajeAlGuardar(e) === "No pude guardar: no quedó registrado.");
});

test("si falta un campo, un aviso corto", async () => {
  const api = crearApi("x", responde(422, '{"detail":[{"loc":["body","monto"]}]}'));
  await assert.rejects(api("/api/gastos", {}), { message: "Revisa los campos del formulario" });
});

test("sin conexión no se invita a repetir", async () => {
  const api = crearApi("x", async () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(api("/api/gastos", {}), (e) => /no sé si se guardó/.test(mensajeAlGuardar(e)));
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
