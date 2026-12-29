import assert from "node:assert/strict";
import { test } from "node:test";

import {
  borrador, conPago, conSueldo, desdeCuando, elegirDia, enOrden, estadoDelReparto, explicarDias,
  mover, paraGuardar, recibo, repartir,
} from "../../src/family_expense_bot/app/static/reparto.mjs";

const BOLSILLOS = [
  { nombre: "ahorro", etiqueta: "Ahorro", se_gasta: false },
  { nombre: "necesarios", etiqueta: "Necesarios", se_gasta: true },
  { nombre: "fondo", etiqueta: "Fondo personal", se_gasta: true },
  { nombre: "lujos", etiqueta: "Lujos", se_gasta: true },
];
const DE_SIEMPRE = { ahorro: 30, necesarios: 30, fondo: 20, lujos: 20 };
const PLAN = { mes: "2027-01-01", fijo: "500.00", porcentajes: DE_SIEMPRE };
const partes = (total, p) => [...repartir(total, BOLSILLOS, p).values()];

test("reparte los centavos igual que el servidor", () => {
  assert.deepEqual(partes(100001, DE_SIEMPRE), [30001, 30000, 20000, 20000]);
  // El mismo caso de tests/test_plan.py: un bolsillo en cero no recibe el centavo que sobra.
  assert.deepEqual(partes(99, { ahorro: 0, necesarios: 35, fondo: 0, lujos: 65 }), [0, 35, 0, 64]);
  assert.deepEqual(partes(50000, { ...DE_SIEMPRE, lujos: 15 }), [15000, 15000, 10000, 7500]);
});

test("más y menos no se salen de 0 a 100", () => {
  assert.equal(mover(DE_SIEMPRE, "lujos", 5).lujos, 25);
  assert.equal(mover({ ...DE_SIEMPRE, lujos: 0 }, "lujos", -5).lujos, 0);
  assert.equal(mover({ ...DE_SIEMPRE, lujos: 100 }, "lujos", 5).lujos, 100);
  assert.equal(DE_SIEMPRE.lujos, 20);
});

test("dice cuánto falta, cuánto sobra o cuánto se ahorra", () => {
  const dice = (p) => estadoDelReparto(50000, BOLSILLOS, p);
  assert.equal(dice(DE_SIEMPRE), "Ahorrarías $150 al mes.");
  assert.equal(dice({ ...DE_SIEMPRE, ahorro: 25 }), "Te falta repartir 5%, son $25.");
  assert.equal(dice({ ...DE_SIEMPRE, ahorro: 40 }), "Te pasaste por 10%, son $50.");
  assert.equal(dice({ ahorro: 0, necesarios: 60, fondo: 20, lujos: 20 }), "Todo queda para gastar.");
});

test("primero el ahorro, y el fondo al final como en Mi sueldo", () => {
  const opciones = { bolsillos_con_marcador: [{ nombre: "fondo" }] };
  assert.deepEqual(enOrden(BOLSILLOS, opciones).map((b) => b.nombre), ["ahorro", "necesarios", "lujos", "fondo"]);
});

test("uno o dos días de pago", () => {
  assert.deepEqual([15, 30].reduce(elegirDia, []), [15, 30]);
  assert.deepEqual([15, 30, 5].reduce(elegirDia, []), [30, 5]);
  assert.deepEqual([15, 15].reduce(elegirDia, []), []);
  assert.equal(explicarDias([]), "Si te pagan dos veces al mes, toca los dos.");
  assert.equal(explicarDias([5]), "El 5 de cada mes.");
  assert.equal(
    explicarDias([30, 15]),
    "El 15 y el 30 de cada mes. Lo del 30 es para el mes siguiente. En un mes más corto, el último día.",
  );
});

test("lo que se manda: solo el reparto, con sueldo nuevo o con un pago", () => {
  const b = borrador(PLAN);
  assert.deepEqual(paraGuardar(b), {
    confirmado: true, mes: "2027-01-01", porcentajes: DE_SIEMPRE, sueldo: null, recibido: null,
  });
  const nuevo = conSueldo(b, "600.00", [30, 15]);
  assert.equal(nuevo.fijo, 60000);
  assert.deepEqual(paraGuardar(nuevo).sueldo, { monto: "600.00", dias: [15, 30] });

  const propio = { ...DE_SIEMPRE, ahorro: 20, lujos: 30 };
  const pago = { mes: "2026-12-01", pago: 2, pagos: 2, monto: "250.00", resto: "250.00", porcentajes: propio };
  const conOtro = conPago(b, pago, "180.00");
  assert.deepEqual([conOtro.mes, conOtro.fijo, conOtro.porcentajes], ["2026-12-01", 43000, propio]);
  assert.deepEqual(paraGuardar(conOtro).recibido, { pago: 2, pagos: 2, monto: "180.00" });
});

test("dice desde cuándo vale y cómo quedó", () => {
  const b = borrador(PLAN);
  assert.equal(desdeCuando(b, "2026-12-29"), "Vale desde enero. Diciembre se queda como está.");
  assert.equal(desdeCuando(b, "2027-01-03"), "Vale desde enero.");
  assert.equal(desdeCuando({ ...b, recibido: {} }, "2026-12-30"), "Es tu sueldo de enero.");
  assert.equal(recibo(b, { mes: "2027-01-01", fijo: "500.00" }), "Enero queda con $500.");
  assert.equal(
    recibo(b, { mes: "2027-01-01", fijo: "480.00" }),
    "Enero queda con $480, porque ya confirmaste un pago de ese mes.",
  );
});
