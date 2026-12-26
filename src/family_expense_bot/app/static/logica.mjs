// Montos, ritmo del mes y nombres. Sin pantalla: se prueba con node.
// La plata se cuenta en centavos enteros, como `storage/dinero.py`.

/** "-8.50" → -850. Lee el texto: nada de multiplicar decimales. */
export function centavos(texto) {
  const [entero, decimales = ""] = texto.replace("-", "").split(".");
  const total = Number(entero) * 100 + Number(decimales.padEnd(2, "0"));
  return texto.startsWith("-") ? -total : total;
}

/** 3150 → "$31.50"; 1600 → "$16". */
export function usd(cantidad) {
  const valor = Math.abs(cantidad);
  const entero = String(Math.trunc(valor / 100)).replace(/\B(?=(\d{3})+$)/g, ",");
  const resto = valor % 100;
  const decimales = resto ? "." + String(resto).padStart(2, "0") : "";
  return `${cantidad < 0 ? "−" : ""}$${entero}${decimales}`;
}

/** El monto después de tocar una tecla: "0" a "9", "." o "borrar". */
export function tecla(monto, k) {
  if (k === "borrar") return monto.slice(0, -1);
  if (k === ".") return monto.includes(".") ? monto : (monto || "0") + ".";
  if (monto === "0") return k;
  const nuevo = monto + k;
  // Hasta 6 enteros y 2 decimales; lo que no cabe se ignora.
  return /^\d{1,6}(\.\d{0,2})?$/.test(nuevo) ? nuevo : monto;
}

// Solo cambia cómo se lee: `categories.yaml` se comparte con n8n y allá no se toca.
const SE_LEEN_DISTINTO = { deudas_cuotas: "Deudas y cuotas" };

export function humano(nombre) {
  if (Object.hasOwn(SE_LEEN_DISTINTO, nombre)) return SE_LEEN_DISTINTO[nombre];
  const s = nombre.replace(/_/g, " ").replace(/cion\b/g, "ción");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** En qué día del mes va la respuesta de /api/presupuesto, y cuántos tiene. */
export function mes({ anio, mes: numero, dias_restantes }) {
  const dias = new Date(Date.UTC(anio, numero, 0)).getUTCDate();
  return { dia: dias - dias_restantes, dias };
}

export function aviso(bolsillo, { dia, dias }) {
  if (bolsillo.excedido) return "pasado";
  const rapido = centavos(bolsillo.gastado) * dias > centavos(bolsillo.asignado) * dia;
  return rapido ? "rapido" : "";
}

/** Lo que queda por gastar. Lo que no tiene bolsillo también salió del sueldo: se resta. */
export function queda({ bolsillos, sin_bolsillo: suelto }) {
  return bolsillos
    .filter((b) => b.se_gasta)
    .reduce((suma, b) => suma + centavos(b.disponible), -centavos(suelto));
}

/**
 * Los bolsillos en el orden de la app: el fondo (los que tienen marcador) después
 * de los demás. El orden del yaml no se toca: con él se reparten los centavos.
 */
export function fondoAlFinal(lista, opciones, nombreDe = (b) => b.nombre) {
  const fondos = new Set(opciones.bolsillos_con_marcador.map((b) => b.nombre));
  const esFondo = (b) => fondos.has(nombreDe(b));
  return [...lista.filter((b) => !esFondo(b)), ...lista.filter(esFondo)];
}

/** Porcentaje del bolsillo que todavía queda, de 0 a 100. */
export function nivel({ asignado, disponible }) {
  const total = centavos(asignado);
  if (total <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((centavos(disponible) * 100) / total)));
}

/** Lo que va debajo del número grande de Mi sueldo. `ingreso` ya trae sumado lo extra. */
export function leyenda({ ingreso, ingreso_extra: extra }) {
  const total = usd(centavos(ingreso));
  return centavos(extra) > 0
    ? `te quedan de ${total}, con ${usd(centavos(extra))} extra`
    : `te quedan de tu sueldo de ${total}`;
}

/** 5 → "para 5 días". El último día del mes no queda ninguno: "para hoy". */
export function plazo(dias) {
  if (dias <= 0) return "para hoy";
  return `para ${dias} ${dias === 1 ? "día" : "días"}`;
}

/** La fecha ISO de "hoy", "ayer" u "otro". Se calcula en UTC para que no la mueva el huso. */
export function fechaDe(dia, hoy, otra) {
  if (dia === "otro") return otra;
  const fecha = new Date(hoy + "T00:00:00Z");
  if (dia === "ayer") fecha.setUTCDate(fecha.getUTCDate() - 1);
  return fecha.toISOString().slice(0, 10);
}
