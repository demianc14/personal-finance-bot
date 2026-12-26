// Las pantallas de ¿puedo? y de anotar. Los pasos y sus reglas están en `flujo.mjs`;
// acá se dibuja `estado.vista`, y el veredicto y los montos los da el servidor.

import {
  atras, avanzar, casillas, cuerpo, destino, diaMarcado, grupos, nuevo, puedeSerDelFondo,
} from "./flujo.mjs";
import {
  centavos, enLista, escrito, fechaLarga, humano, plazo, sinEmoji, usd, veredicto,
} from "./logica.mjs";
import {
  boton, crecer, el, numero, pedir, ponerNumero, sinToques, teclado, vibrar,
} from "./piezas.mjs";
import { mensajeAlGuardar, SinRespuesta, unaVez } from "./red.mjs";
import { verBolsillo } from "./sueldo.mjs";

const SIN_BOLSILLO = "No cuenta en ningún bolsillo";
const SE_REPARTE = "Se reparte entre tus bolsillos";
const SUGERENCIAS = 8;
const DIAS = [["hoy", "Hoy"], ["ayer", "Ayer"], ["otro", "Otro día"]];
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
function recorrer(ctx, inicial, { bolsillos, dias_restantes: diasRestantes }) {
  const camino = {
    ctx,
    estado: inicial,
    diasRestantes,
    revision: null, // Lo último que revisó el servidor: es lo que se muestra y lo que se guarda.
    recibo: null, // Lo que contestó al guardar.
    guardando: false,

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
      camino.mostrar(VISTAS[camino.estado.vista](camino), evento);
    },
    mostrar(vista, evento) {
      ctx.mostrar(vista, enElMenu(camino.estado) ? { menu: "puedo" } : { atras: camino.volver });
      if (evento) crecer(vista, evento);
      else sinToques(vista);
    },
    volver() {
      // Irse mientras guarda dejaría sin saber que se guardó, y se anotaría dos veces.
      if (camino.guardando) return;
      const { estado } = camino;
      const previo = atras(estado);
      if (previo) camino.ir(previo);
      else if (estado.vista === "categorias" && esIngresoNuevo(estado)) camino.ir(nuevo("gasto"));
      else camino.salir();
    },
    salir: () => salir(ctx, camino.estado),
    bolsillo: (nombre) => bolsillos.find((b) => b.nombre === nombre),
  };
  camino.dibujar();
}

const esIngreso = ({ tipo }) => tipo === "ingreso";
const esIngresoNuevo = (estado) => esIngreso(estado) && estado.reemplaza === null;
const ruta = (estado) => (esIngreso(estado) ? "/api/ingresos" : "/api/gastos");
const monto = (texto) => usd(centavos(texto));
const deMas = (bolsillo) => usd(-centavos(bolsillo.disponible));

function paso(camino, titulo) {
  const vista = el("div", "vista dentro paso");
  vista.append(boton("volver", "Atrás", camino.volver), el("h1", "", titulo));
  return vista;
}

function aviso() {
  const nodo = el("p", "aviso");
  nodo.setAttribute("role", "alert");
  return nodo;
}

function avisar(nodo, mensaje) {
  nodo.textContent = mensaje;
  nodo.scrollIntoView({ block: "nearest" });
}

function verSinPresupuesto(ctx, motivo) {
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  cabeza.append(el("h1", "", "¿Puedo comprar esto?"));
  const bloque = el("div", "bloque vacio");
  bloque.append(el("p", "", motivo), boton("principal", "Anotar un gasto", () => ctx.ir("anotar")));
  vista.append(cabeza, bloque);
  return vista;
}

// --- De dónde sale ---

function verMapa(camino) {
  const { ctx: { opciones }, estado } = camino;
  const consulta = estado.tipo === "puedo";
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  if (!consulta) cabeza.append(boton("volver", "Atrás", camino.volver));
  cabeza.append(el("h1", "", consulta ? "¿Puedo comprar esto?" : "¿De dónde sale?"));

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
    pie.append(boton("segundo", "Anotar un ingreso", () => camino.ir(nuevo("ingreso"))));
    vista.append(pie);
  }
  return vista;
}

function verCategorias(camino) {
  const { ctx: { opciones }, estado } = camino;
  const todos = grupos(opciones, estado.tipo);
  // Al cambiar la categoría se ven todas: puede que la correcta sea de otro bolsillo.
  const cambia = !esIngreso(estado) && (estado.cambiando || estado.reemplaza !== null);
  const grupo = todos.find((g) => g.bolsillo === estado.grupo) ?? todos[0];

  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  cabeza.append(boton("volver", "Atrás", camino.volver));
  vista.append(cabeza);
  if (cambia) {
    cabeza.append(el("h1", "", "¿De dónde sale?"));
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
  return `Quedan ${monto(bolsillo.disponible)} ${plazo(camino.diasRestantes)}`;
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
  // Se cambia en su lugar: volver a dibujar movería el foco en cada tecla.
  const poner = () => {
    ponerNumero(cifra, escrito(camino.estado.monto));
    seguir.disabled = centavos(camino.estado.monto) === 0;
  };
  poner();
  vista.append(cifra, el("p", "efecto", bajadaDeMonto(camino)), teclado((v) => {
    camino.anotar({ t: "tecla", v });
    poner();
  }), seguir);
  return vista;
}

function bajadaDeMonto(camino) {
  const { ctx: { opciones }, estado } = camino;
  if (esIngreso(estado)) return opciones.tiene_presupuesto ? SE_REPARTE : "";
  const nombre = destino(estado, opciones);
  if (!nombre) return SIN_BOLSILLO;
  const bolsillo = camino.bolsillo(nombre);
  if (!bolsillo) return "";
  return bolsillo.excedido
    ? `En ${bolsillo.etiqueta} gastaste ${deMas(bolsillo)} de más`
    : `En ${bolsillo.etiqueta} quedan ${monto(bolsillo.disponible)}`;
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
      parte.append(el("b", "", usd(p.centavos)), el("span", "", p.texto));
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
    else camino.ir(nuevo("puedo"));
  }));
  vista.append(fin);
  return vista;
}

// --- El detalle ---

function verDetalle(camino) {
  const { ctx: { opciones }, estado } = camino;
  const vista = el("div", "vista dentro paso");
  const resumen = el("div", "resumen");
  const titulo = el("h1");
  titulo.append(cambiar(camino, "categorias", humano(estado.categoria), "Cambiar la categoría"));
  resumen.append(titulo, cambiar(camino, "monto", monto(estado.monto), "Cambiar el monto"));
  vista.append(boton("volver", "Atrás", camino.volver), resumen, campoSubcategoria(camino));

  const queFue = entrada(camino, "descripcion", { maxLength: 200, placeholder: "Opcional" });
  vista.append(rotulado(esIngreso(estado) ? "¿De qué fue?" : "¿Qué fue?", queFue));

  const fin = el("div", "fin");
  if (puedeSerDelFondo(estado, opciones)) fin.append(interruptorDelFondo(camino));
  const error = aviso();
  const revisar = boton("principal", "Revisar", unaVez(() => previsualizar(camino, vista, revisar, error)));
  fin.append(...campoDia(camino), error, revisar);
  vista.append(fin);
  return vista;
}

function cambiar(camino, vista, texto, accion) {
  const nodo = boton("cambiar", texto, () => camino.hacer({ t: "ir", vista }));
  nodo.setAttribute("aria-label", `${texto}. ${accion}`);
  return nodo;
}

function entrada(camino, campo, propiedades) {
  const nodo = Object.assign(el("input", "entrada"), {
    type: "text", autocomplete: "off", enterKeyHint: "done", value: camino.estado[campo], ...propiedades,
  });
  nodo.addEventListener("input", () => camino.anotar({ t: "campo", campo, v: nodo.value }));
  nodo.addEventListener("keydown", (evento) => {
    if (evento.key === "Enter") nodo.blur(); // Cierra el teclado del celular.
  });
  return nodo;
}

function rotulado(texto, nodo) {
  const rotulo = el("label", "campo");
  rotulo.append(el("span", "", texto), nodo);
  return rotulo;
}

/** Las que ya se usaron, para tocarlas, y un campo para otra. Vale una sola. */
function campoSubcategoria(camino) {
  const { ctx: { opciones }, estado } = camino;
  const usadas = esIngreso(estado) ? opciones.subcategorias_ingreso : opciones.subcategorias;
  const sugeridas = (usadas[estado.categoria] ?? []).slice(0, SUGERENCIAS);
  const otra = entrada(camino, "subcategoria", {
    maxLength: 40,
    value: sugeridas.includes(estado.subcategoria) ? "" : estado.subcategoria,
  });
  if (!sugeridas.length) {
    otra.placeholder = "Opcional";
    return rotulado("Más detalle, si quieres", otra);
  }

  const fichas = el("div", "fichas");
  const marcar = () => {
    for (const f of fichas.children) {
      f.setAttribute("aria-pressed", String(f.textContent === camino.estado.subcategoria));
    }
  };
  for (const sub of sugeridas) {
    fichas.append(boton("ficha", sub, () => {
      const v = camino.estado.subcategoria === sub ? "" : sub;
      camino.anotar({ t: "campo", campo: "subcategoria", v });
      otra.value = "";
      marcar();
    }));
  }
  otra.addEventListener("input", marcar);
  marcar();
  const nodo = el("div", "campo");
  nodo.setAttribute("role", "group");
  nodo.setAttribute("aria-label", "Más detalle, si quieres");
  nodo.append(el("span", "", "Más detalle, si quieres"), fichas, rotulado("Otra subcategoría", otra));
  return nodo;
}

function interruptorDelFondo(camino) {
  const [fondo] = camino.ctx.opciones.bolsillos_con_marcador;
  const nodo = el("label", "interruptor");
  const casilla = Object.assign(el("input"), { type: "checkbox", checked: camino.estado.delFondo });
  casilla.addEventListener("change", () => {
    camino.anotar({ t: "campo", campo: "delFondo", v: casilla.checked });
  });
  nodo.append(el("span", "", `Sacarlo de mi ${fondo.etiqueta.toLowerCase()}`), casilla);
  return nodo;
}

function campoDia(camino) {
  const { hoy } = camino.ctx.opciones;
  const fecha = entrada(camino, "otra", { type: "date", max: hoy });
  const rotulo = rotulado("Fecha", fecha);
  const dias = el("div", "segmentos");
  dias.setAttribute("role", "group");
  dias.setAttribute("aria-label", "Cuándo");
  const marcar = () => {
    const marcado = diaMarcado(camino.estado, hoy);
    for (const b of dias.children) b.setAttribute("aria-pressed", String(b.dataset.dia === marcado));
    rotulo.hidden = marcado !== "otro";
    fecha.value = camino.estado.otra;
  };
  for (const [v, texto] of DIAS) {
    const dia = boton("", texto, () => {
      camino.anotar({ t: "dia", v, hoy });
      marcar();
    });
    dia.dataset.dia = v;
    dias.append(dia);
  }
  marcar();
  return [dias, rotulo];
}

/** No guarda nada. Si algo no cuadra se queda en el detalle, con todo lo escrito. */
async function previsualizar(camino, vista, revisar, error) {
  const { ctx, estado } = camino;
  const campos = cuerpo(estado, ctx.opciones);
  error.textContent = "";
  if (!campos.fecha) {
    avisar(error, "Elige la fecha.");
    return;
  }
  revisar.setAttribute("aria-busy", "true");
  try {
    const r = await ctx.api(`${ruta(estado)}/previsualizar`, campos);
    // Se fue a otra pantalla, o cambió algo mientras tanto: esto ya no es lo que quiere guardar.
    if (!vista.isConnected || camino.estado !== estado) return;
    camino.revision = { campos, movimiento: r[estado.tipo], bolsillo: r.bolsillo };
    camino.hacer({ t: "ir", vista: "confirmar" });
  } catch (e) {
    if (vista.isConnected) avisar(error, e.message);
  } finally {
    revisar.removeAttribute("aria-busy");
  }
}

// --- Confirmar y guardar ---

function verConfirmar(camino) {
  const { ctx: { opciones }, estado, revision: { movimiento } } = camino;
  const vista = el("div", "vista dentro paso confirma");
  const pregunta = estado.reemplaza !== null
    ? "¿Guardo los cambios?"
    : `¿Guardo este ${estado.tipo}?`;
  vista.append(
    el("h1", "", pregunta),
    numero("strong", "grande", `${esIngreso(estado) ? "+" : ""}${monto(movimiento.monto)}`),
    el("p", "efecto", bajadaDeConfirmar(camino)),
  );

  const filas = el("dl", "filas");
  const fila = (nombre, valor) => {
    const nodo = el("div");
    nodo.append(el("dt", "", nombre), el("dd", "", valor));
    filas.append(nodo);
  };
  if (estado.descripcion.trim()) fila("Qué", movimiento.descripcion);
  const { categoria, subcategoria } = movimiento;
  fila("Categoría", subcategoria ? `${humano(categoria)}, ${subcategoria}` : humano(categoria));
  fila("Fecha", fechaLarga(movimiento.fecha, opciones.hoy));
  vista.append(filas);

  const error = aviso();
  const corregir = boton("segundo", "Corregir", camino.volver);
  // Un solo `unaVez` por confirmación: un doble toque guarda una vez.
  const si = boton("principal", "Sí, guardar", unaVez(() => guardar(camino, { si, corregir, error })));
  const fin = el("div", "fin");
  fin.append(error, si, corregir);
  vista.append(fin);
  return vista;
}

function bajadaDeConfirmar({ ctx: { opciones }, estado, revision: { bolsillo } }) {
  if (esIngreso(estado)) return opciones.tiene_presupuesto ? SE_REPARTE : "";
  if (!bolsillo) return ""; // Sin sueldo no hay bolsillos.
  // El servidor dice "ninguno" cuando no cuenta contra ningún bolsillo.
  return bolsillo === "ninguno" ? SIN_BOLSILLO : `Sale de ${bolsillo}`;
}

async function guardar(camino, { si, corregir, error }) {
  const { ctx, estado, revision } = camino;
  camino.guardando = true;
  error.textContent = "";
  si.setAttribute("aria-busy", "true");
  corregir.disabled = true;
  try {
    camino.recibo = await ctx.api(ruta(estado), {
      ...revision.campos, confirmado: true, reemplaza: estado.reemplaza,
    });
  } catch (e) {
    camino.guardando = false;
    si.removeAttribute("aria-busy");
    corregir.disabled = false;
    if (e instanceof SinRespuesta) {
      // Puede que sí se haya guardado: se manda a mirar, no a repetir.
      si.replaceWith(boton("principal", "Ver mi historial", () => ctx.ir("historial")));
      corregir.remove();
    }
    avisar(error, mensajeAlGuardar(e));
    vibrar("notificationOccurred", "error");
    return;
  }
  camino.guardando = false;
  camino.hacer({ t: "ir", vista: "listo" });
  vibrar("notificationOccurred", "success");
}

function verListo(camino) {
  const { ctx, estado, recibo } = camino;
  const movimiento = recibo[estado.tipo];
  const vista = el("div", "vista dentro paso guardado");
  const centro = el("div", "centro");
  centro.append(numero("strong", "grande", monto(movimiento.monto)), el("p", "", movimiento.descripcion));
  vista.append(el("h1", "", "Guardado"), centro);
  if (recibo.linea) vista.append(el("p", "", sinEmoji(recibo.linea)));
  const desde = estado.origen ? { bolsillo: estado.origen } : {};
  const fin = el("div", "fin");
  fin.append(
    boton("principal", "Listo", camino.salir),
    boton("segundo", "Anotar otro", () => ctx.abrirCamino(nuevo(estado.tipo, desde))),
  );
  vista.append(fin);
  return vista;
}
