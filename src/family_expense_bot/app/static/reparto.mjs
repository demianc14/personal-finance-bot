// El sueldo y su reparto, sin pantalla: se prueba con node. Qué mes cambia y qué pago
// toca lo dice el servidor; acá solo se muestra cómo quedaría mientras se decide.

import { centavos, fondoAlFinal, usd } from "./logica.mjs";

export const PASO = 5;

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** "2027-01-01" → "enero". */
export const nombreDeMes = (iso) => MESES[Number(iso.slice(5, 7)) - 1];

const mayuscula = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

/**
 * Centavos para cada bolsillo, igual que `repartir` en `presupuesto.py`: se trunca, y lo
 * que sobra va de a un centavo a los primeros que reciben algo, en el orden del yaml.
 */
export function repartir(total, bolsillos, porcentajes) {
  const partes = new Map(bolsillos.map(({ nombre }) => [
    nombre, Math.floor((total * porcentajes[nombre]) / 100),
  ]));
  const reciben = bolsillos.filter(({ nombre }) => porcentajes[nombre] > 0);
  let sobra = suma(porcentajes) === 100 ? total - [...partes.values()].reduce((a, b) => a + b, 0) : 0;
  for (let i = 0; sobra > 0; i += 1, sobra -= 1) {
    const { nombre } = reciben[i % reciben.length];
    partes.set(nombre, partes.get(nombre) + 1);
  }
  return partes;
}

export const suma = (porcentajes) => Object.values(porcentajes).reduce((a, b) => a + b, 0);

/** El reparto tras tocar más o menos en un bolsillo. No sale de 0 a 100. */
export function mover(porcentajes, nombre, cambio) {
  const nuevo = Math.min(100, Math.max(0, porcentajes[nombre] + cambio));
  return { ...porcentajes, [nombre]: nuevo };
}

/** Primero lo que se aparta, y lo que se gasta en el orden de Mi sueldo. */
export const enOrden = (bolsillos, opciones) => [
  ...bolsillos.filter((b) => !b.se_gasta),
  ...fondoAlFinal(bolsillos.filter((b) => b.se_gasta), opciones),
];

/** Qué falta para que cuadre o, si ya cuadra, cuánto se apartaría. */
export function estadoDelReparto(total, bolsillos, porcentajes) {
  const van = suma(porcentajes);
  const plata = (parte) => usd(Math.floor((total * parte) / 100));
  if (van < 100) return `Te falta repartir ${100 - van}%, son ${plata(100 - van)}.`;
  if (van > 100) return `Te pasaste por ${van - 100}%, son ${plata(van - 100)}.`;
  const partes = repartir(total, bolsillos, porcentajes);
  const aparta = bolsillos.filter((b) => !b.se_gasta).reduce((s, b) => s + partes.get(b.nombre), 0);
  return aparta ? `Ahorrarías ${usd(aparta)} al mes.` : "Todo queda para gastar.";
}

/** Uno o dos días. Con dos elegidos, tocar otro cambia el que se eligió primero. */
export function elegirDia(dias, dia) {
  if (dias.includes(dia)) return dias.filter((d) => d !== dia);
  return [...dias, dia].slice(-2);
}

const enOrdenDeMes = (dias) => [...dias].sort((a, b) => a - b);

/** Qué significa lo elegido. Desde el 25, `DIA_DE_CORTE` en `plan.py`, es para el otro mes. */
export function explicarDias(dias) {
  if (!dias.length) return "Si te pagan dos veces al mes, toca los dos.";
  const orden = enOrdenDeMes(dias);
  const frases = [orden.length === 1 ? `El ${orden[0]} de cada mes.` : `El ${orden.join(" y el ")} de cada mes.`];
  const tarde = orden.filter((d) => d >= 25);
  if (tarde.length) frases.push(`Lo del ${tarde.join(" y el ")} es para el mes siguiente.`);
  if (orden.at(-1) > 28) frases.push("En un mes más corto, el último día.");
  return frases.join(" ");
}

/** Qué se está decidiendo: de aquí salen el título, el total y lo que se manda. */
export function borrador(plan) {
  return {
    mes: plan.mes,
    porcentajes: { ...plan.porcentajes },
    fijo: plan.fijo === null ? 0 : centavos(plan.fijo),
    sueldo: null,
    recibido: null,
  };
}

export const conSueldo = (b, monto, dias) => ({
  ...b, fijo: centavos(monto), sueldo: { monto, dias: enOrdenDeMes(dias) },
});

/** Un pago que se confirma o se corrige: el reparto es el de su mes, con lo demás de ese mes. */
export const conPago = (b, pago, monto = pago.monto) => ({
  ...b,
  mes: pago.mes,
  porcentajes: { ...pago.porcentajes },
  fijo: centavos(pago.resto) + centavos(monto),
  sueldo: null,
  recibido: { pago: pago.pago, pagos: pago.pagos, monto },
});

export const paraGuardar = ({ mes, porcentajes, sueldo, recibido }) => ({
  confirmado: true, mes, porcentajes, sueldo, recibido,
});

/** Para qué meses es, dicho antes de guardar. `hoy` decide si el mes en curso cambia. */
export function desdeCuando({ mes, recibido }, hoy) {
  const nombre = nombreDeMes(mes);
  if (recibido) return `Es tu sueldo de ${nombre}.`;
  if (mes.slice(0, 7) === hoy.slice(0, 7)) return `Vale desde ${nombre}.`;
  return `Vale desde ${nombre}. ${mayuscula(nombreDeMes(hoy))} se queda como está.`;
}

/** Lo que quedó, según el servidor. Si no es lo que se veía, dice por qué. */
export function recibo(b, { mes, fijo }) {
  const texto = `${mayuscula(nombreDeMes(mes))} queda con ${usd(centavos(fijo))}`;
  return centavos(fijo) === b.fijo ? `${texto}.` : `${texto}, porque ya confirmaste un pago de ese mes.`;
}
