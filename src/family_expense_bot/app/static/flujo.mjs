// Los pasos de ¿puedo?, de un gasto y de un ingreso. Sin pantalla: las vistas
// dibujan `estado.vista` y avisan lo que pasó con `avanzar`.

import { efecto, fechaDe, fondoAlFinal, humano, SE_REPARTE, SIN_BOLSILLO, tecla } from "./logica.mjs";

const INICIAL = {
  origen: null, // El bolsillo desde el que se entró; null si se entró por los cuadros.
  grupo: "", // El cuadro que se abrió; con la categoría de respaldo, no es su bolsillo.
  bolsillo: "", // Con la categoría de respaldo, el bolsillo elegido.
  categoria: "",
  monto: "",
  montoPrevio: false, // El monto ya estaba al llegar al teclado: el primer dígito lo reemplaza.
  subcategoria: "",
  descripcion: "",
  dia: "hoy",
  otra: "",
  delFondo: false,
  prueba: "", // En ¿puedo?, el otro bolsillo contra el que se prueba. Dura hasta volver atrás.
  reemplaza: null,
  texto: "", // Lo que se escribió con palabras. Se queda en el campo aunque falle la lectura.
  leido: false, // Los campos salieron de ese texto.
  lectura: null, // La clave con la que el servidor mide esa lectura.
  dudas: [], // Lo que conviene revisar: [{ campo, motivo }]. Se quitan al cambiar ese campo.
  antes: null, // El detalle desde el que se fue a cambiar la categoría o el monto: atrás lo devuelve.
};

export function nuevo(tipo, { bolsillo } = {}) {
  const conBolsillo = bolsillo !== undefined;
  return {
    ...INICIAL,
    tipo,
    vista: conBolsillo || tipo === "ingreso" ? "categorias" : "mapa",
    origen: conBolsillo ? bolsillo : null,
    grupo: conBolsillo ? bolsillo : "",
    bolsillo: conBolsillo ? bolsillo : "",
  };
}

/** Un movimiento del historial, cargado para editarlo. */
export function editar(tipo, movimiento, opciones) {
  const { categoria, fecha, bolsillo_elegido: elegido } = movimiento;
  const respaldo = tipo === "gasto" && categoria === opciones.fallback;
  // Un "otros" que vino del chat sin bolsillo: hay que pedirlo antes de seguir.
  const falta = respaldo && !elegido;
  const subcategoria = movimiento.subcategoria || "";
  // La que salió sola al guardar se vuelve a derivar: así sigue a la categoría nueva.
  const sola = movimiento.descripcion === (subcategoria || humano(categoria));
  const propio = opciones.categorias.find((c) => c.nombre === categoria)?.bolsillo_nombre;
  return {
    ...INICIAL,
    tipo,
    vista: falta ? "categorias" : "detalle",
    bolsillo: tipo === "ingreso" ? "" : (respaldo ? elegido : propio) || "",
    categoria,
    monto: movimiento.monto,
    subcategoria,
    descripcion: sola ? "" : movimiento.descripcion,
    // La fecha guardada, tal cual: "hoy" o "ayer" la moverían al pasar la medianoche.
    dia: "otro",
    otra: fecha,
    delFondo: tipo === "gasto" && !respaldo && Boolean(elegido),
    reemplaza: movimiento.id,
  };
}

/**
 * Un gasto leído de un texto: va directo a confirmar, o al primer paso que falte.
 * `leida` es la respuesta de /api/gastos/leer.
 */
export function deLectura({ lectura, gasto }, texto, opciones) {
  const { categoria } = gasto;
  const respaldo = categoria === opciones.fallback;
  const propio = opciones.categorias.find((c) => c.nombre === categoria)?.bolsillo_nombre;
  const estado = {
    ...INICIAL,
    tipo: "gasto",
    texto,
    leido: true,
    lectura,
    dudas: gasto.dudas,
    bolsillo: (respaldo ? gasto.bolsillo : propio) || "",
    categoria,
    monto: gasto.monto ?? "",
    descripcion: gasto.descripcion,
    dia: "otro",
    otra: gasto.fecha ?? "",
    delFondo: !respaldo && Boolean(gasto.bolsillo),
  };
  let vista = "confirmar";
  if (respaldo && !gasto.bolsillo) vista = "categorias";
  else if (!gasto.monto) vista = "monto";
  else if (!gasto.fecha) vista = "detalle";
  return { ...estado, vista };
}

/** Lo leído era plata que entró: sigue como ingreso, con lo que ya se sabe. */
export function comoIngreso({ monto, descripcion, dia, otra }) {
  return { ...nuevo("ingreso"), monto, descripcion, dia, otra };
}

/** Por qué se duda de un campo, o "" si no hay duda. */
export const motivoDe = ({ dudas }, campo) => dudas.find((d) => d.campo === campo)?.motivo ?? "";

const sinDuda = (estado, campo) => ({ ...estado, dudas: estado.dudas.filter((d) => d.campo !== campo) });

const alMonto = (estado) => ({ ...estado, vista: "monto", montoPrevio: estado.monto !== "" });

function tocarTecla(estado, k) {
  const reemplaza = estado.montoPrevio && /^\d$/.test(k);
  const monto = tecla(reemplaza ? "" : estado.monto, k);
  // Una tecla que no hizo nada (un segundo punto) no cuenta como haber empezado a editar.
  const previo = estado.montoPrevio && !reemplaza && monto === estado.monto;
  return { ...estado, monto, montoPrevio: previo };
}

function elegirDia(estado, { v, hoy }) {
  if (v !== "otro") return { ...estado, dia: v };
  const sirve = estado.otra && diaMarcado({ ...estado, dia: "otro" }, hoy) === "otro";
  return { ...estado, dia: "otro", otra: sirve ? estado.otra : fechaDe("anteayer", hoy) };
}

export const esIngreso = ({ tipo }) => tipo === "ingreso";

function elegirCategoria(estado, { v, bolsillo, grupo }) {
  // Lo que era de la categoría anterior no pasa a la nueva.
  const otra = estado.categoria !== "" && estado.categoria !== v;
  const alDetalle =
    estado.tipo !== "puedo" && estado.monto !== "" &&
    (estado.antes !== null || estado.reemplaza !== null || estado.leido);
  const elegida = {
    ...sinDuda(estado, "categoria"),
    categoria: v,
    grupo: grupo ?? estado.grupo,
    bolsillo: bolsillo ?? (otra ? "" : estado.bolsillo),
    subcategoria: otra ? "" : estado.subcategoria,
    delFondo: otra ? false : estado.delFondo,
  };
  return alDetalle ? { ...elegida, vista: "detalle", antes: null } : alMonto(elegida);
}

function irA(estado, vista) {
  const cambia = vista === "categorias" || vista === "monto";
  // Desde la confirmación de algo leído también se cambia: atrás deja en el detalle.
  const enDetalle = estado.vista === "detalle" || estado.vista === "confirmar";
  const desde = enDetalle ? { ...estado, vista: "detalle" } : estado.antes;
  // Pasar por el paso de un campo y seguir es darlo por revisado.
  const visto = { monto: "monto", detalle: "fecha" }[estado.vista];
  const sigue = !cambia && visto ? sinDuda(estado, visto) : estado;
  return { ...(vista === "monto" ? alMonto(sigue) : sigue), vista, antes: cambia ? desde : null };
}

export function avanzar(estado, accion) {
  switch (accion.t) {
    case "bolsillo": {
      const limpio =
        accion.v === estado.grupo ? {} : { categoria: "", subcategoria: "", delFondo: false };
      return { ...estado, ...limpio, grupo: accion.v, bolsillo: accion.v, vista: "categorias" };
    }
    case "categoria":
      return elegirCategoria(estado, accion);
    case "tecla":
      return tocarTecla(estado, accion.v);
    case "dia":
      return elegirDia(estado, accion);
    case "campo":
      return { ...estado, [accion.campo]: accion.v };
    case "ir":
      return irA(estado, accion.vista);
    default:
      throw new Error(`Acción desconocida: ${accion.t}`);
  }
}

/** El paso anterior. null = salir del camino. */
export function atras(estado) {
  const volver = (vista) => ({ ...estado, vista });
  const editando = estado.reemplaza !== null;
  if (estado.antes) return estado.antes;
  // Lo leído no pasó por los cuadros: se vuelve al texto, para leerlo de nuevo o seguir a mano.
  if (estado.leido && ["detalle", "monto", "categorias"].includes(estado.vista)) {
    return { ...nuevo(estado.tipo), texto: estado.texto };
  }
  switch (estado.vista) {
    case "confirmar":
      return volver("detalle");
    case "respuesta":
      return alMonto({ ...volver("monto"), prueba: "" });
    case "detalle":
      return editando ? null : alMonto(volver("monto"));
    case "monto":
      return volver("categorias");
    case "categorias":
      return editando || estado.tipo === "ingreso" || estado.origen !== null ? null : volver("mapa");
    default: // mapa y listo
      return null;
  }
}

/** Las categorías para elegir, agrupadas por bolsillo, con el fondo después de los demás. */
export function grupos(opciones, tipo) {
  if (tipo === "ingreso") {
    return [{ bolsillo: "", etiqueta: "Ingreso", categorias: opciones.categorias_ingreso }];
  }
  const porBolsillo = new Map();
  const sueltas = { bolsillo: "", etiqueta: "Sin bolsillo fijo", categorias: [] };
  for (const c of opciones.categorias) {
    if (!c.bolsillo_nombre) {
      // Sin bolsillo, solo la de respaldo se puede consultar: pide uno.
      if (tipo !== "puedo" || c.nombre === opciones.fallback) sueltas.categorias.push(c);
      continue;
    }
    if (!porBolsillo.has(c.bolsillo_nombre)) {
      porBolsillo.set(c.bolsillo_nombre, {
        bolsillo: c.bolsillo_nombre,
        etiqueta: c.bolsillo,
        categorias: [],
      });
    }
    porBolsillo.get(c.bolsillo_nombre).categorias.push(c);
  }
  const conBolsillo = fondoAlFinal([...porBolsillo.values()], opciones, (g) => g.bolsillo);
  return [...conBolsillo, sueltas].filter((g) => g.categorias.length);
}

/**
 * Lo que se puede tocar en un grupo. La categoría de respaldo no tiene bolsillo
 * propio: sale una vez por cada bolsillo al que puede ir, y lo elige la persona.
 */
export function casillas({ bolsillo: grupo, categorias }, opciones, tipo) {
  const esRespaldo = (c) => tipo !== "ingreso" && c.nombre === opciones.fallback;
  const respaldo = categorias.filter(esRespaldo).flatMap((c) =>
    fondoAlFinal(opciones.bolsillos_para_fallback, opciones).map((b) => {
      const mio = opciones.bolsillos_con_marcador.some((m) => m.nombre === b.nombre) ? "mi " : "";
      const texto = `${humano(c.nombre)}: de ${mio}${b.etiqueta.toLowerCase()}`;
      return { v: c.nombre, bolsillo: b.nombre, grupo, texto };
    }));
  const propias = categorias.filter((c) => !esRespaldo(c))
    .map((c) => ({ v: c.nombre, bolsillo: grupo, grupo, texto: humano(c.nombre) }));
  return [...respaldo, ...propias];
}

const marcador = (opciones) => opciones.bolsillos_con_marcador[0]?.nombre ?? "";

/** El bolsillo del que sale lo que se está anotando o consultando; "" si de ninguno. */
export function destino(estado, opciones) {
  return estado.prueba || (estado.delFondo && marcador(opciones)) || estado.bolsillo;
}

/**
 * Lo que va debajo del monto. `presupuesto` es la respuesta de /api/presupuesto. Si con
 * eso no puede ser exacto no dice nada: al editar, el monto viejo ya está contado, y
 * lo que queda es solo del mes de esa respuesta.
 */
export function efectoDelMonto(estado, opciones, { bolsillos, anio, mes }) {
  if (esIngreso(estado)) return opciones.tiene_presupuesto ? SE_REPARTE : "";
  const nombre = destino(estado, opciones);
  if (!nombre) return SIN_BOLSILLO;
  const bolsillo = bolsillos.find((b) => b.nombre === nombre);
  const delMes = `${anio}-${String(mes).padStart(2, "0")}-`;
  if (!bolsillo || estado.reemplaza !== null) return "";
  if (!fechaDe(estado.dia, opciones.hoy, estado.otra).startsWith(delMes)) return "";
  return efecto(bolsillo, estado.monto);
}

/** Si se ofrece "Sacarlo de mi fondo": la categoría tiene otro bolsillo, o ya salió de ahí. */
export function puedeSerDelFondo(estado, opciones) {
  const fondo = marcador(opciones);
  if (!fondo || estado.tipo !== "gasto" || estado.categoria === opciones.fallback) return false;
  return estado.delFondo || (estado.bolsillo !== "" && estado.bolsillo !== fondo);
}

/** Cuál de Hoy, Ayer u Otro día va marcado: una edición trae la fecha guardada. */
export function diaMarcado({ dia, otra }, hoy) {
  if (dia !== "otro") return dia;
  return ["hoy", "ayer"].find((d) => fechaDe(d, hoy) === otra) ?? "otro";
}

/**
 * Los campos que espera la API, para consultar o previsualizar. Para
 * guardarlos falta `paraGuardar`.
 */
export function cuerpo(estado, opciones) {
  const subcategoria = estado.subcategoria.trim();
  const campos = {
    monto: estado.monto.replace(/\.$/, ""),
    categoria: estado.categoria,
    subcategoria,
    descripcion: estado.descripcion.trim() || subcategoria || humano(estado.categoria),
    fecha: fechaDe(estado.dia, opciones.hoy, estado.otra),
  };
  if (estado.tipo === "ingreso") return campos;
  let bolsillo = null;
  if (estado.prueba) bolsillo = estado.prueba;
  else if (estado.categoria === opciones.fallback) bolsillo = estado.bolsillo || null;
  else if (estado.delFondo) bolsillo = marcador(opciones) || null;
  return { ...campos, bolsillo };
}

/**
 * Si la confirmación dice "Qué". En uno nuevo sin descripción repetiría la categoría;
 * al editar va siempre, porque puede cambiar la que estaba guardada.
 */
export const diceQue = ({ descripcion, reemplaza }) => reemplaza !== null || descripcion.trim() !== "";

/**
 * Lo que se revisó, con el "Sí, guardar" de la persona. Si es una edición, a cuál
 * reemplaza; si salió de un texto, la clave de esa lectura.
 */
export function paraGuardar(campos, { reemplaza, lectura }) {
  return { ...campos, confirmado: true, reemplaza, ...(lectura ? { lectura } : {}) };
}
