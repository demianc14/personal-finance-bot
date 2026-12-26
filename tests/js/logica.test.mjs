import assert from "node:assert/strict";
import { test } from "node:test";

import {
  aviso, centavos, efecto, enLista, escrito, fechaDe, fechaLarga, fondoAlFinal, humano, leyenda, mes, nivel,
  plazo, queda, sinEmoji, tecla, usd, veredicto,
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

test("el monto mientras se escribe", () => {
  assert.deepEqual(["", "0.", "12.5", "5.00", "123456.78"].map(escrito),
    ["$0", "$0.", "$12.5", "$5.00", "$123,456.78"]);
});

test("la fecha como se lee", () => {
  const hoy = "2026-01-01";
  assert.equal(fechaLarga("2026-01-01", hoy), "Hoy, 1 de enero");
  assert.equal(fechaLarga("2025-12-31", hoy), "Ayer, 31 de diciembre de 2025");
  assert.equal(fechaLarga("2026-11-28", "2026-12-26"), "28 de noviembre");
});

test("nombres en una lista", () => {
  assert.equal(enLista(["mesada", "otros"]), "Mesada y otros");
  assert.equal(enLista(["otros"]), "Otros");
  assert.equal(enLista(["mesada", "comida_fuera", "otros"]), "Mesada, comida fuera y otros");
});

test("la línea del servidor va sin su emoji y con todo lo demás", () => {
  assert.equal(sinEmoji("⚠️ Lujos de diciembre: te pasaste $5.00."), "Lujos de diciembre: te pasaste $5.00.");
  assert.equal(sinEmoji("Lujos de diciembre: quedan $16.00."), "Lujos de diciembre: quedan $16.00.");
});

// Con la forma de /api/puedo: los números son los del servidor y no se recalculan.
const LUJOS = { nombre: "lujos", etiqueta: "Lujos", disponible: "16.00" };
const FONDO = { nombre: "fondo", etiqueta: "Fondo personal", disponible: "65.00" };
const consulta = (cambios) => ({
  veredicto: "si", monto: "24.00", bolsillo: FONDO, disponible_despues: "41.00", reserva: "16.13",
  dias_restantes: 5, alternativa: null, ...cambios,
});

test("¿puedo?: no, con otro bolsillo donde sí alcanza", () => {
  const r = consulta({ veredicto: "no", bolsillo: LUJOS, disponible_despues: "-8.00", alternativa: FONDO });
  assert.deepEqual(veredicto(r, { categoria: "ropa" }), {
    palabra: "No",
    consulta: "$24 en ropa",
    texto: "En Lujos te quedan $16. Te pasarías por $8.",
    partes: [
      { clase: "queda", centavos: 1600, texto: "quedan" },
      { clase: "falta", centavos: 800, texto: "faltan" },
    ],
    alternativa: "En tu fondo personal sí alcanza: quedan $65.",
  });
});

test("¿puedo?: no, con el bolsillo ya pasado", () => {
  const r = consulta({
    veredicto: "no", bolsillo: { ...LUJOS, disponible: "-5.00" }, disponible_despues: "-29.00",
  });
  const v = veredicto(r, { categoria: "ropa" });
  assert.equal(v.texto, "En Lujos ya gastaste $5 de más. Te pasarías por $29.");
  assert.deepEqual(v.partes.map((p) => p.texto), ["faltan"]);
  assert.equal(v.alternativa, "");
});

test("¿puedo?: espera y sí", () => {
  const espera = veredicto(consulta({ veredicto: "difiere", disponible_despues: "21.50", reserva: "24.19",
    monto: "10.00" }), { categoria: "alimentacion" });
  assert.equal(espera.palabra, "Espera");
  assert.equal(espera.consulta, "$10 en alimentación");
  assert.equal(espera.texto,
    "Alcanza, pero te deja corto. Quedarías con $21.50, y a los 5 días que faltan les tocan $24.19.");
  const si = veredicto(consulta(), { categoria: "ropa", prueba: "fondo" });
  assert.equal(si.palabra, "Sí");
  assert.equal(si.consulta, "$24 de tu fondo personal");
  assert.equal(si.texto, "Te alcanza. Quedarías con $41, y a los 5 días que faltan les tocan $16.13.");
  assert.deepEqual(si.partes, [
    { clase: "queda", centavos: 4100, texto: "te quedarían" },
    { clase: "compra", centavos: 2400, texto: "la compra" },
  ]);
});

test("¿puedo?: al final del mes no habla de días que no hay", () => {
  const texto = (dias_restantes) => veredicto(consulta({ dias_restantes }), { categoria: "ropa" }).texto;
  assert.equal(texto(0), "Te alcanza. Quedarías con $41.");
  assert.equal(texto(1), "Te alcanza. Quedarías con $41, y al día que falta le tocan $16.13.");
});

test("¿puedo?: sin bolsillo no hay contra qué comparar", () => {
  const v = veredicto(consulta({ veredicto: "sin_bolsillo", bolsillo: null, disponible_despues: null,
    reserva: null }), { categoria: "mesada" });
  assert.deepEqual([v.palabra, v.texto, v.partes], ["Sin bolsillo", "No cuenta en ningún bolsillo.", []]);
});

test("cuánto quedaría mientras se escribe el monto", () => {
  const lujos = (disponible) => ({ etiqueta: "Lujos", disponible });
  const dice = (disponible, monto) => efecto(lujos(disponible), monto);
  assert.equal(dice("16.00", ""), "En Lujos quedan $16");
  assert.equal(dice("16.00", "0."), "En Lujos quedan $16");
  assert.equal(dice("16.00", "12"), "En Lujos quedarían $4");
  assert.equal(dice("16.10", "0.2"), "En Lujos quedarían $15.90"); // En centavos, sin decimales de más.
  assert.equal(dice("16.00", "16"), "En Lujos quedarían $0");
  assert.equal(dice("16.00", "16.01"), "En Lujos te pasas por $0.01");
  assert.equal(dice("-5.00", ""), "En Lujos gastaste $5 de más");
  assert.equal(dice("-5.00", "8"), "En Lujos te pasas por $13");
});
