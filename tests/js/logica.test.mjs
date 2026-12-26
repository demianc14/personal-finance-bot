import assert from "node:assert/strict";
import { test } from "node:test";

import {
  aviso, centavos, fechaDe, fondoAlFinal, humano, leyenda, mes, nivel, plazo, queda, tecla, usd,
} from "../../src/family_expense_bot/app/static/logica.mjs";

test("montos", () => {
  assert.equal(centavos("-8.50"), -850);
  assert.equal(centavos("0.29"), 29);
  assert.equal(centavos("12."), 1200);
  assert.equal(centavos("1.5"), 150);
  assert.equal(centavos(""), 0);
  assert.deepEqual([1600, 3150, -850, 12345678].map(usd), ["$16", "$31.50", "−$8.50", "$123,456.78"]);
  assert.deepEqual([0, 5].map(usd), ["$0", "$0.05"]);
});

test("teclado", () => {
  const escribir = (ks) => [...ks].reduce((m, k) => tecla(m, k), "");
  assert.equal(escribir("007"), "7");
  assert.equal(escribir(".5"), "0.5");
  assert.equal(escribir("12.345"), "12.34");
  assert.equal(escribir("1234567"), "123456");
  assert.equal(escribir("123456.78"), "123456.78");
  assert.equal(escribir("1..2"), "1.2");
  assert.equal(tecla("12", "borrar"), "1");
  assert.equal(tecla("", "borrar"), "");
});

test("nombres como se leen", () => {
  assert.equal(humano("educacion"), "Educación");
  assert.equal(humano("comida_fuera"), "Comida fuera");
  assert.equal(humano("deudas_cuotas"), "Deudas y cuotas");
});

test("el día del mes sale de los días que faltan", () => {
  assert.deepEqual(mes({ anio: 2026, mes: 12, dias_restantes: 5 }), { dia: 26, dias: 31 });
  assert.deepEqual(mes({ anio: 2028, mes: 2, dias_restantes: 0 }), { dia: 29, dias: 29 });
});

test("ritmo: justo en el ritmo no avisa", () => {
  const b = (gastado) => ({ asignado: "310.00", gastado, excedido: false });
  assert.equal(aviso(b("200.00"), { dia: 20, dias: 31 }), "");
  assert.equal(aviso(b("200.01"), { dia: 20, dias: 31 }), "rapido");
  assert.equal(aviso({ asignado: "310.00", gastado: "311.00", excedido: true }, { dia: 20, dias: 31 }), "pasado");
});

test("lo que queda no cuenta el ahorro y resta lo pasado", () => {
  const bolsillos = [
    { se_gasta: false, disponible: "360.00" },
    { se_gasta: true, disponible: "100.10" },
    { se_gasta: true, disponible: "-0.30" },
  ];
  assert.equal(queda({ bolsillos, sin_bolsillo: "0.00" }), 9980);
  // Lo que no cuenta en ningún bolsillo también salió del sueldo.
  assert.equal(queda({ bolsillos, sin_bolsillo: "20.05" }), 7975);
  assert.equal(queda({ bolsillos, sin_bolsillo: "100.00" }), -20);
});

test("el fondo va después de los demás bolsillos, sin mover el resto", () => {
  const opciones = { bolsillos_con_marcador: [{ nombre: "b" }] };
  const orden = (...nombres) =>
    fondoAlFinal(nombres.map((nombre) => ({ nombre })), opciones).map((x) => x.nombre).join("");
  assert.equal(orden("c", "b", "a"), "cab");
  assert.equal(orden("c", "a"), "ca");
  assert.equal(fondoAlFinal([{ z: "b" }, { z: "a" }], opciones, (x) => x.z)[0].z, "a");
});

test("el nivel va de 0 a 100", () => {
  const n = (asignado, disponible) => nivel({ asignado, disponible });
  assert.equal(n("200.00", "50.00"), 25);
  assert.equal(n("200.00", "-10.00"), 0);
  assert.equal(n("200.00", "250.00"), 100);
  assert.equal(n("0.00", "0.00"), 0);
});

test("fechas", () => {
  assert.equal(fechaDe("hoy", "2026-12-26"), "2026-12-26");
  assert.equal(fechaDe("ayer", "2027-01-01"), "2026-12-31");
  assert.equal(fechaDe("ayer", "2028-03-01"), "2028-02-29");
  assert.equal(fechaDe("otro", "2026-12-26", "2026-11-02"), "2026-11-02");
});

test("de dónde sale lo que queda", () => {
  assert.equal(leyenda({ ingreso: "1200.00", ingreso_extra: "0.00" }), "te quedan de tu sueldo de $1,200");
  // `ingreso` ya trae sumado lo extra.
  assert.equal(leyenda({ ingreso: "1350.00", ingreso_extra: "150.00" }), "te quedan de $1,350, con $150 extra");
});

test("para cuántos días alcanza", () => {
  assert.deepEqual([5, 1, 0].map(plazo), ["para 5 días", "para 1 día", "para hoy"]);
});
