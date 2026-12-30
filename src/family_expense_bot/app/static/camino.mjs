// El camino de ¿puedo? y de anotar: lleva de un paso a otro y dibuja los primeros, hasta
// el monto y la respuesta. Lo que sigue está en `detalle.mjs`, y las reglas de los pasos,
// en `flujo.mjs`. El veredicto lo da el servidor.

import { verConfirmar, verDetalle, verListo } from "./detalle.mjs";
import {
  atras, avanzar, casillas, cuerpo, efectoDelMonto, esIngreso, grupos, motivoDe, nuevo,
} from "./flujo.mjs";
import {
  centavos, enLista, escrito, humano, monto, plazo, usd, veredicto,
} from "./logica.mjs";
import { campoPalabras } from "./palabras.mjs";
import { boton, crecer, el, numero, pedir, ponerNumero, sinToques, teclado, vibrar } from "./piezas.mjs";
import { abrirSueldo } from "./plan.mjs";
import { SinRespuesta } from "./red.mjs";
import { verBolsillo } from "./sueldo.mjs";

const VIBRA = { si: "success", difiere: "warning", no: "error" };

const VISTAS = {
  mapa: verMapa,
  categorias: verCategorias,
  monto: verMonto,
  detalle: verDetalle,
  confirmar: verConfirmar,
  listo: verListo,
};

/**
 * Abre el camino en `estado.vista`. Antes pide las opciones, para que "Hoy" sea el
 * día de hoy, y lo que queda en cada bolsillo. Si falla, Reintentar sigue con el
 * mismo estado: no se pierde nada de lo escrito.
 */
export function abrirCamino(ctx, estado) {
  const salida = enElMenu(estado) ? { menu: "puedo" } : { atras: () => salir(ctx, estado) };
  return pedir(ctx, salida, () => preparar(ctx, estado), (datos) => {
    if (datos.motivo) ctx.mostrar(verSinPresupuesto(ctx, datos.motivo), salida);
    else recorrer(ctx, estado, datos);
  });
}

async function preparar(ctx, estado) {
  await ctx.refrescar();
  const tiene = ctx.opciones.tiene_presupuesto;
  if (!tiene && estado.tipo !== "puedo") return { bolsillos: [] };
  try {
    return await ctx.api("/api/presupuesto");
  } catch (error) {
    // Sin sueldo, ¿puedo? no tiene contra qué comparar: el servidor explica por qué.
    if (tiene || error instanceof SinRespuesta) throw error;
    return { motivo: error.message };
  }
}

/** La primera pantalla de ¿puedo? es una sección del menú; las demás se dejan con Atrás. */
const enElMenu = ({ tipo, vista }) => tipo === "puedo" && vista === "mapa";

/** A dónde se vuelve: el historial tras editar, el bolsillo desde el que se entró, o Mi sueldo. */
function salir(ctx, { reemplaza, origen }) {
  if (reemplaza !== null) return ctx.ir("historial");
  return origen ? verBolsillo(ctx, origen) : ctx.ir("sueldo");
}

/** Lleva el estado de un paso a otro. Cada vista recibe el `camino` y devuelve su nodo. */
function recorrer(ctx, inicial, presupuesto) {
  const camino = {
    ctx,
    estado: inicial,
    presupuesto,
    revision: null, // Lo último que revisó el servidor: es lo que se muestra y lo que se guarda.
    recibo: null, // Lo que contestó al guardar.
    guardando: false,
    alHistorial: false, // No tiene caso repetir (ver `alFallar`): solo queda ir a mirar el historial.
    refrescado: null, // Lo que la vista actualiza si cambian las opciones.

    /** Cambia el estado sin volver a dibujar. */
    anotar(accion) {
      camino.estado = avanzar(camino.estado, accion);
    },
    /** Con `evento`, la pantalla nueva crece desde donde se tocó. */
    hacer(accion, evento) {
      camino.anotar(accion);
      camino.dibujar(evento);
    },
    ir(estado) {
      camino.estado = estado;
      camino.dibujar();
    },
    dibujar(evento) {
      camino.refrescado = null;
      camino.mostrar(VISTAS[camino.estado.vista](camino), evento);
    },
    mostrar(vista, evento) {
      const refrescado = () => camino.refrescado?.();
      const salida = enElMenu(camino.estado) ? { menu: "puedo" } : { atras: camino.volver };
      ctx.mostrar(vista, { ...salida, refrescado });
      if (evento) crecer(vista, evento);
      else sinToques(vista);
    },
    volver() {
      // Irse mientras guarda dejaría sin saber que se guardó, y se anotaría dos veces.
      if (camino.guardando) return;
      if (camino.alHistorial) {
        ctx.ir("historial");
        return;
      }
      const { estado } = camino;
      const previo = atras(estado);
      if (previo) camino.ir(previo);
      else if (estado.vista === "categorias" && esIngresoNuevo(estado)) ctx.abrirCamino(nuevo("gasto"));
      else camino.salir();
    },
    salir: () => salir(ctx, camino.estado),
    bolsillo: (nombre) => presupuesto.bolsillos.find((b) => b.nombre === nombre),
  };
  camino.dibujar();
}

const esIngresoNuevo = (estado) => esIngreso(estado) && estado.reemplaza === null;
const deMas = (bolsillo) => usd(-centavos(bolsillo.disponible));

function paso(camino, titulo) {
  const vista = el("div", "vista dentro paso");
  vista.append(boton("volver", "Atrás", camino.volver), el("h1", "", titulo));
  return vista;
}

function verSinPresupuesto(ctx, motivo) {
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  cabeza.append(el("h1", "", "¿Puedo comprar esto?"));
  const bloque = el("div", "bloque vacio");
  bloque.append(el("p", "", motivo));
  if (ctx.opciones.guarda_plan) bloque.append(boton("principal", "Poner mi sueldo", () => abrirSueldo(ctx)));
  else bloque.append(boton("principal", "Anotar un gasto", () => ctx.ir("anotar")));
  vista.append(cabeza, bloque);
  return vista;
}

// --- De dónde sale ---

function verMapa(camino) {
  const { ctx: { opciones }, estado } = camino;
  const consulta = estado.tipo === "puedo";
  const conPalabras = !consulta && opciones.lee_texto;
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  if (!consulta) cabeza.append(boton("volver", "Atrás", camino.volver));
  if (conPalabras) {
    cabeza.append(el("h1", "", "¿Qué gastaste?"), campoPalabras(camino));
    cabeza.append(el("h2", "o-elige", "O elige de dónde sale"));
  } else {
    cabeza.append(el("h1", "", consulta ? "¿Puedo comprar esto?" : "¿De dónde sale?"));
  }

  const cuadros = el("div", "bloque cuadros");
  for (const grupo of grupos(opciones, estado.tipo)) {
    const cuadro = boton("", undefined, (evento) => {
      camino.hacer({ t: "bolsillo", v: grupo.bolsillo }, evento);
    });
    cuadro.append(el("strong", "", grupo.etiqueta));
    const bolsillo = camino.bolsillo(grupo.bolsillo);
    if (bolsillo) {
      const queda = el("span", "", bolsillo.excedido ? "Gastaste de más" : "Quedan");
      queda.append(numero("b", "", bolsillo.excedido ? deMas(bolsillo) : monto(bolsillo.disponible)));
      cuadro.append(queda);
    } else if (!grupo.bolsillo) {
      cuadro.append(el("span", "", enLista(grupo.categorias.map((c) => c.nombre))));
    }
    cuadros.append(cuadro);
  }
  vista.append(cabeza, cuadros);

  if (!consulta) {
    const pie = el("div", "pie corto");
    pie.append(boton("segundo", "Anotar un ingreso", () => camino.ctx.abrirCamino(nuevo("ingreso"))));
    vista.append(pie);
  }
  return vista;
}

function verCategorias(camino) {
  const { ctx: { opciones }, estado } = camino;
  const todos = grupos(opciones, estado.tipo);
  // Al cambiar la categoría se ven todas: puede que la correcta sea de otro bolsillo.
  const cambia = !esIngreso(estado) && (estado.antes || estado.reemplaza !== null || estado.leido);
  const grupo = todos.find((g) => g.bolsillo === estado.grupo) ?? todos[0];

  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  cabeza.append(boton("volver", "Atrás", camino.volver));
  vista.append(cabeza);
  if (cambia) {
    cabeza.append(el("h1", "", "¿De dónde sale?"));
    const motivo = motivoDe(estado, "categoria");
    if (motivo) cabeza.append(el("p", "", motivo));
    for (const g of todos) vista.append(el("h2", "titulo", g.etiqueta), rejilla(camino, g));
    return vista;
  }
  cabeza.append(el("h1", "", esIngreso(estado) ? "¿De dónde vino?" : grupo.etiqueta));
  const bajada = bajadaDeCategorias(camino, grupo);
  if (bajada) cabeza.append(el("p", "", bajada));
  vista.append(rejilla(camino, grupo));
  return vista;
}

function bajadaDeCategorias(camino, { bolsillo: nombre }) {
  if (esIngreso(camino.estado)) return "Se suma a tu mes";
  if (!nombre) return "Elige tú de dónde sale";
  const bolsillo = camino.bolsillo(nombre);
  if (!bolsillo) return ""; // Sin sueldo no hay cuánto queda.
  if (bolsillo.excedido) return `Gastaste ${deMas(bolsillo)} de más`;
  return `Quedan ${monto(bolsillo.disponible)} ${plazo(camino.presupuesto.dias_restantes)}`;
}

function rejilla(camino, grupo) {
  const { ctx: { opciones }, estado } = camino;
  const opcionesDeGrupo = casillas(grupo, opciones, estado.tipo);
  const enDos = opcionesDeGrupo.length > 1 && (grupo.bolsillo || esIngreso(estado));
  const nodo = el("div", `bloque casillas${enDos ? " en-dos" : ""}`);
  for (const { texto, ...eleccion } of opcionesDeGrupo) {
    nodo.append(boton("", texto, () => camino.hacer({ t: "categoria", ...eleccion })));
  }
  return nodo;
}

// --- Cuánto ---

function verMonto(camino) {
  const { estado } = camino;
  const consulta = estado.tipo === "puedo";
  const vista = paso(camino, humano(estado.categoria));
  const cifra = numero("strong", "grande", escrito(estado.monto));
  cifra.setAttribute("aria-live", "polite");
  const seguir = boton("principal", consulta ? "Ver si puedo" : "Seguir", () => {
    if (consulta) consultar(camino);
    else camino.hacer({ t: "ir", vista: "detalle" });
  });
  const queda = el("p", "efecto");
  queda.setAttribute("aria-live", "polite");
  // Se cambia en su lugar: volver a dibujar movería el foco en cada tecla.
  const poner = () => {
    ponerNumero(cifra, escrito(camino.estado.monto));
    const vacio = centavos(camino.estado.monto) === 0;
    queda.textContent = (vacio && motivoDe(camino.estado, "monto"))
      || efectoDelMonto(camino.estado, camino.ctx.opciones, camino.presupuesto);
    seguir.disabled = vacio;
  };
  camino.refrescado = poner;
  poner();
  vista.append(cifra, queda, teclado((v) => {
    camino.anotar({ t: "tecla", v });
    poner();
  }), seguir);
  return vista;
}

// --- La respuesta de ¿puedo? ---

function consultar(camino) {
  const { ctx } = camino;
  camino.anotar({ t: "ir", vista: "respuesta" });
  const campos = cuerpo(camino.estado, ctx.opciones);
  return pedir(ctx, { atras: camino.volver }, () => ctx.api("/api/puedo", campos), (r) => {
    camino.mostrar(verRespuesta(camino, r));
    vibrar("notificationOccurred", VIBRA[r.veredicto] ?? "warning");
  });
}

function verRespuesta(camino, r) {
  const { estado } = camino;
  const dice = veredicto(r, estado);
  const vista = el("div", "vista dentro paso");
  vista.append(
    el("p", "efecto", dice.consulta),
    numero("h1", "palabra", dice.palabra),
    el("p", "explica", dice.texto),
  );
  if (dice.partes.length) {
    const partes = el("div", "comparar");
    for (const p of dice.partes) {
      const parte = el("div", p.clase);
      parte.style.flexGrow = p.centavos;
      parte.append(numero("b", "", usd(p.centavos)), el("span", "", p.texto));
      partes.append(parte);
    }
    vista.append(partes);
  }
  if (dice.alternativa) vista.append(el("p", "explica", dice.alternativa));

  const fin = el("div", "fin");
  fin.append(el("p", "", "Es una consulta: no se guardó nada."));
  if (dice.alternativa) {
    fin.append(boton("principal", "Probar con mi fondo", () => {
      camino.anotar({ t: "campo", campo: "prueba", v: r.alternativa.nombre });
      consultar(camino);
    }));
  }
  fin.append(boton("segundo", "Cerrar", () => {
    if (estado.origen) camino.salir();
    else camino.ctx.abrirCamino(nuevo("puedo"));
  }));
  vista.append(fin);
  return vista;
}
