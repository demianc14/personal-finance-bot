// Los pasos de ¿puedo?, de un gasto y de un ingreso. Sin pantalla: las vistas
// dibujan `estado.vista` y avisan lo que pasó con `avanzar`.

import { fechaDe, fondoAlFinal, humano, tecla } from "./logica.mjs";

const INICIAL = {
  origen: null, // El bolsillo desde el que se entró; null si se entró por los cuadros.
  bolsillo: "", // Con la categoría de respaldo, el bolsillo elegido.
  categoria: "",
  monto: "",
  subcategoria: "",
  descripcion: "",
  dia: "hoy",
  otra: "",
  delFondo: false,
  reemplaza: null,
  cambiando: false, // Se volvió desde el detalle a cambiar la categoría o el monto.
};

export function nuevo(tipo, { bolsillo } = {}) {
  const conBolsillo = bolsillo !== undefined;
  return {
    ...INICIAL,
    tipo,
    vista: conBolsillo || tipo === "ingreso" ? "categorias" : "mapa",
    origen: conBolsillo ? bolsillo : null,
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

function elegirCategoria(estado, { v, bolsillo }) {
  // Lo que era de la categoría anterior no pasa a la nueva.
  const otra = estado.categoria !== "" && estado.categoria !== v;
  const alDetalle =
    estado.tipo !== "puedo" && estado.monto !== "" && (estado.cambiando || estado.reemplaza !== null);
  return {
    ...estado,
    categoria: v,
    bolsillo: bolsillo ?? (otra ? "" : estado.bolsillo),
    subcategoria: otra ? "" : estado.subcategoria,
    delFondo: otra ? false : estado.delFondo,
    vista: alDetalle ? "detalle" : "monto",
    cambiando: alDetalle ? false : estado.cambiando,
  };
}

function irA(estado, vista) {
  const cambia = vista === "categorias" || vista === "monto";
  return {
    ...estado,
    vista,
    cambiando: cambia && (estado.cambiando || estado.vista === "detalle"),
  };
}

export function avanzar(estado, accion) {
  switch (accion.t) {
    case "bolsillo": {
      const limpio =
        accion.v === estado.bolsillo ? {} : { categoria: "", subcategoria: "", delFondo: false };
      return { ...estado, ...limpio, bolsillo: accion.v, vista: "categorias" };
    }
    case "categoria":
      return elegirCategoria(estado, accion);
    case "tecla":
      return { ...estado, monto: tecla(estado.monto, accion.v) };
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
  const volver = (vista) => ({ ...estado, vista, cambiando: false });
  const editando = estado.reemplaza !== null;
  if (estado.cambiando && estado.categoria) return volver("detalle");
  switch (estado.vista) {
    case "confirmar":
      return volver("detalle");
    case "respuesta":
      return volver("monto");
    case "detalle":
      return editando ? null : volver("monto");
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
 * Los campos que espera la API, para consultar, previsualizar o guardar. Al
 * guardar, la pantalla agrega `confirmado` y `reemplaza` (de `estado.reemplaza`).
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
  if (estado.categoria === opciones.fallback) bolsillo = estado.bolsillo || null;
  else if (estado.delFondo) bolsillo = opciones.bolsillos_con_marcador[0]?.nombre ?? null;
  return { ...campos, bolsillo };
}
