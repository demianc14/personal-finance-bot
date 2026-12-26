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

/** "31.50", como lo manda el servidor → "$31.50". */
export const monto = (texto) => usd(centavos(texto));

/** El monto después de tocar una tecla: "0" a "9", "." o "borrar". */
export function tecla(monto, k) {
  if (k === "borrar") return monto.slice(0, -1);
  if (k === ".") return monto.includes(".") ? monto : (monto || "0") + ".";
  if (monto === "0") return k;
  const nuevo = monto + k;
  // Hasta 6 enteros y 2 decimales; lo que no cabe se ignora.
  return /^\d{1,6}(\.\d{0,2})?$/.test(nuevo) ? nuevo : monto;
}

/** Lo que se va escribiendo, tal cual y con separador de miles: "1234." → "$1,234.". */
export function escrito(monto) {
  const [entero, ...decimales] = (monto || "0").split(".");
  return "$" + [entero.replace(/\B(?=(\d{3})+$)/g, ","), ...decimales].join(".");
}

// Solo cambia cómo se lee: `categories.yaml` se comparte con n8n y allá no se toca.
const SE_LEEN_DISTINTO = { deudas_cuotas: "Deudas y cuotas" };

export function humano(nombre) {
  if (Object.hasOwn(SE_LEEN_DISTINTO, nombre)) return SE_LEEN_DISTINTO[nombre];
  const s = nombre.replace(/_/g, " ").replace(/cion\b/g, "ción");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const SIN_BOLSILLO = "No cuenta en ningún bolsillo";
export const SE_REPARTE = "Se reparte entre tus bolsillos";

/** ["mesada", "otros"] → "Mesada y otros". */
export function enLista(nombres) {
  const textos = nombres.map((n, i) => (i ? humano(n).toLowerCase() : humano(n)));
  const ultimo = textos.pop();
  return textos.length ? `${textos.join(", ")} y ${ultimo}` : ultimo;
}

/** La app no usa emojis, y la línea del bolsillo es la misma que manda el bot. */
export function sinEmoji(linea) {
  return linea.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, "");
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

/** El número de Mi sueldo, sin signo como en un bolsillo: si es de más, lo dice `leyenda`. */
export const numeroGrande = (datos) => usd(Math.abs(queda(datos)));

/** Lo que va debajo del número grande de Mi sueldo. `ingreso` ya trae sumado lo extra. */
export function leyenda(datos) {
  if (queda(datos) < 0) return "gastaste de más";
  const { ingreso, ingreso_extra: extra } = datos;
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

/** "Llevas $163.50 en 3 gastos". Sin gastos no dice nada: ya lo dice el bloque vacío. */
export function gastadoEn({ gastado, cantidad }) {
  if (!cantidad) return "";
  return `Llevas ${usd(centavos(gastado))} en ${cantidad} ${cantidad === 1 ? "gasto" : "gastos"}`;
}

/** Lo que le pasa a un bolsillo con el monto que se está escribiendo. El sí o el no lo da el servidor. */
export function efecto({ etiqueta, disponible }, escribiendo) {
  const gasto = centavos(escribiendo);
  const despues = centavos(disponible) - gasto;
  if (gasto === 0) {
    return despues < 0 ? `En ${etiqueta} gastaste ${usd(-despues)} de más` : `En ${etiqueta} quedan ${usd(despues)}`;
  }
  return despues < 0 ? `En ${etiqueta} te pasas por ${usd(-despues)}` : `En ${etiqueta} quedarían ${usd(despues)}`;
}

const ATRAS_EN_DIAS = { hoy: 0, ayer: 1, anteayer: 2 };

/** La fecha ISO de "hoy", "ayer", "anteayer" u "otro". En UTC, para que no la mueva el huso. */
export function fechaDe(dia, hoy, otra) {
  if (dia === "otro") return otra;
  const fecha = new Date(hoy + "T00:00:00Z");
  fecha.setUTCDate(fecha.getUTCDate() - ATRAS_EN_DIAS[dia]);
  return fecha.toISOString().slice(0, 10);
}

const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/** "Hoy", "Ayer" o "" si es otro día. */
function cercano(iso, hoy) {
  if (iso === hoy) return "Hoy";
  return iso === fechaDe("ayer", hoy) ? "Ayer" : "";
}

/** "24 de diciembre", o con el año si no es el de hoy. */
function fechaCorta(iso, hoy) {
  const [anio, numero, dia] = iso.split("-");
  const deOtroAnio = anio === hoy.slice(0, 4) ? "" : ` de ${anio}`;
  return `${Number(dia)} de ${MESES[numero - 1]}${deOtroAnio}`;
}

/** "Hoy, 26 de diciembre", "24 de diciembre", o con el año si no es el de hoy. */
export function fechaLarga(iso, hoy) {
  return [cercano(iso, hoy), fechaCorta(iso, hoy)].filter(Boolean).join(", ");
}

/** El título de un día del historial: "Hoy", "Ayer" o "24 de diciembre". */
export const tituloDeDia = (iso, hoy) => cercano(iso, hoy) || fechaCorta(iso, hoy);

/** Cuántos gastos y cuántos ingresos manda el servidor como mucho: `HISTORIAL` en `api.py`. */
export const POR_LISTA = 60;

/**
 * Gastos e ingresos juntos, por día y lo más nuevo primero. Los ids de unos y otros no
 * se comparan: en un mismo día van los ingresos y después los gastos. Cada tramo es un
 * día (`fecha` y `movimientos`) o un `aviso`: si una lista llegó llena, desde su última
 * fecha hacia atrás solo se vería la otra, y parecería que no hubo nada más.
 */
export function historial(gastos, ingresos) {
  const dias = new Map();
  const juntar = (tipo, lista) => {
    for (const m of [...lista].sort((a, b) => b.id - a.id)) {
      if (!dias.has(m.fecha)) dias.set(m.fecha, []);
      dias.get(m.fecha).push({ ...m, tipo });
    }
  };
  juntar("ingreso", ingresos);
  juntar("gasto", gastos);

  const avisos = [["gastos", gastos], ["ingresos", ingresos]]
    .filter(([, lista]) => lista.length >= POR_LISTA)
    .map(([nombre, lista]) => ({
      fecha: lista.map((m) => m.fecha).sort()[0],
      aviso: `Desde este día hacia atrás pueden faltar ${nombre}: solo se ven los últimos ${POR_LISTA}.`,
    }));
  return [...dias.keys()].sort().reverse().flatMap((fecha) => [
    { fecha, movimientos: dias.get(fecha) },
    ...avisos.filter((a) => a.fecha === fecha).map(({ aviso: texto }) => ({ aviso: texto })),
  ]);
}

const entra = ({ tipo }) => tipo === "ingreso";

/** El monto de un movimiento; el de un ingreso, con su "+". */
export const conSigno = (movimiento) => (entra(movimiento) ? "+" : "") + monto(movimiento.monto);

/** "Comida fuera, café", o solo la categoría. */
export const conDetalle = ({ categoria, subcategoria }) =>
  [humano(categoria), subcategoria].filter(Boolean).join(", ");

/** Lo que va debajo de cada movimiento: "Comida fuera, café" o "Ingreso, venta". */
export function resumen(movimiento) {
  const texto = conDetalle(movimiento);
  return entra(movimiento) ? `Ingreso, ${texto.charAt(0).toLowerCase()}${texto.slice(1)}` : texto;
}

/** De qué bolsillo salió, o a dónde fue. Sin sueldo no hay bolsillos. */
export function deDonde(movimiento, { tiene_presupuesto: tiene }) {
  if (!tiene) return "";
  if (entra(movimiento)) return SE_REPARTE;
  return movimiento.bolsillo ? `Salió de ${movimiento.bolsillo}` : SIN_BOLSILLO;
}

/** Los ingresos llegan sin origen: solo se anotan en la app. */
export const dondeSeAnoto = ({ origen }) => (origen === "chat" ? "El chat" : "La app");

const PALABRAS = { si: "Sí", difiere: "Espera", no: "No" };

/**
 * Lo que dice la pantalla con una respuesta de /api/puedo. La decisión y los números
 * son del servidor; acá solo se escriben. `prueba`: se consultó contra otro bolsillo.
 */
export function veredicto(r, { categoria, prueba = "" }) {
  const compra = centavos(r.monto);
  const base = {
    palabra: PALABRAS[r.veredicto] ?? "Sin bolsillo",
    consulta: `${usd(compra)} en ${humano(categoria).toLowerCase()}`,
    alternativa: "",
  };
  if (!r.bolsillo) return { ...base, texto: `${SIN_BOLSILLO}.`, partes: [] };

  const { etiqueta } = r.bolsillo;
  if (prueba) base.consulta = `${usd(compra)} de tu ${etiqueta.toLowerCase()}`;
  const despues = centavos(r.disponible_despues);
  if (r.veredicto === "no") {
    const hay = centavos(r.bolsillo.disponible);
    const otro = r.alternativa;
    const partes = [{ clase: "falta", centavos: -despues, texto: "faltan" }];
    if (hay > 0) partes.unshift({ clase: "queda", centavos: hay, texto: "quedan" });
    return {
      ...base,
      texto: (hay < 0 ? `En ${etiqueta} ya gastaste ${usd(-hay)} de más.` : `En ${etiqueta} te quedan ${usd(hay)}.`)
        + ` Te pasarías por ${usd(-despues)}.`,
      partes,
      alternativa: otro
        ? `En tu ${otro.etiqueta.toLowerCase()} sí alcanza: quedan ${usd(centavos(otro.disponible))}.`
        : "",
    };
  }
  const dias = r.dias_restantes;
  const faltan = dias === 1 ? "al día que falta le tocan" : `a los ${dias} días que faltan les tocan`;
  const ritmo = dias > 0 ? `, y ${faltan} ${usd(centavos(r.reserva))}` : "";
  return {
    ...base,
    texto: (r.veredicto === "si" ? "Te alcanza." : "Alcanza, pero te deja corto.")
      + ` Quedarías con ${usd(despues)}${ritmo}.`,
    partes: [
      { clase: "queda", centavos: despues, texto: "te quedarían" },
      { clase: "compra", centavos: compra, texto: "la compra" },
    ],
  };
}
