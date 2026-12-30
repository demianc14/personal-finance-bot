// El plan: la primera vez, cuánto y cuándo te pagan, el reparto y el día de pago. Las
// cuentas de `reparto.mjs` son para mirar; lo que vale lo calcula y lo guarda el servidor.

import { centavos, escrito, fechaLarga, monto, tecla, usd } from "./logica.mjs";
import {
  avisar, aviso, boton, crecer, el, icono, numero, pedir, ponerNumero, sinToques, teclado, vibrar,
} from "./piezas.mjs";
import {
  borrador, conPago, conSueldo, desdeCuando, elegirDia, enOrden, estadoDelReparto, explicarDias,
  mover, nombreDeMes, paraGuardar, PASO, recibo, repartir, suma,
} from "./reparto.mjs";

const LARGO_NOMBRE = 40; // El mismo de `plan.py`.

const alSueldo = (ctx) => ctx.ir("sueldo");
/** "500.00" → "500": lo que se puede seguir escribiendo en el teclado. */
const editable = (texto) => (texto ?? "").replace(/\.00$/, "");

function paso(titulo, atras) {
  const vista = el("div", "vista dentro paso");
  if (atras) vista.append(boton("volver", "Atrás", atras));
  vista.append(el("h1", "", titulo));
  return vista;
}

function mostrar(ctx, vista, opciones, evento) {
  ctx.mostrar(vista, opciones);
  if (evento) crecer(vista, evento);
  else sinToques(vista);
}

// --- La primera vez ---

export function verNombre(ctx) {
  const vista = paso("¿Cómo te llamas?");
  vista.classList.add("presenta");
  vista.append(el("p", "", "Así te va a saludar la app."));
  const forma = el("form", "formulario");
  const campo = el("label", "campo");
  const texto = el("input", "entrada");
  texto.value = ctx.nombre.slice(0, LARGO_NOMBRE);
  texto.maxLength = LARGO_NOMBRE;
  texto.autocomplete = "given-name";
  texto.enterKeyHint = "done";
  campo.append(el("span", "", "Tu nombre"), texto);
  const error = aviso();
  const seguir = boton("principal", "Me llamo así", () => forma.requestSubmit());
  const poner = () => { seguir.disabled = !texto.value.trim(); };
  texto.addEventListener("input", poner);
  poner();
  const fin = el("div", "fin");
  fin.append(error, seguir);
  forma.append(campo, fin);
  forma.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    if (seguir.disabled) return;
    seguir.disabled = true;
    error.textContent = "";
    try {
      const { nombre } = await ctx.api("/api/perfil", { nombre: texto.value });
      ctx.nombre = nombre;
      if (vista.isConnected) verPreguntas(ctx);
    } catch (fallo) { // Guardarlo dos veces da lo mismo: siempre se puede repetir.
      poner();
      avisar(error, fallo.message);
    }
  });
  vista.append(forma);
  ctx.mostrar(vista);
}

function verPreguntas(ctx) {
  const atras = () => verNombre(ctx);
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  cabeza.append(boton("volver", "Atrás", atras), el("h1", "", `Hola, ${ctx.nombre}. ¿Qué quieres saber?`));
  const bloque = el("div", "bloque preguntas");
  const repartirlo = boton("", undefined, () => abrirSueldo(ctx));
  repartirlo.append(
    el("strong", "", "Cómo repartir mi sueldo"),
    el("small", "", "Es la base de todo: de ahí sale cuánto te queda."),
  );
  bloque.append(repartirlo, boton("", "Si puedo comprar algo", () => ctx.ir("puedo")));
  const pie = el("div", "pie corto");
  pie.append(boton("segundo", "Solo quiero anotar un gasto", () => ctx.ir("anotar")));
  vista.append(cabeza, bloque, pie);
  mostrar(ctx, vista, { atras });
}

// --- Cuánto y cuándo te pagan ---

/** Pide el plan recién hecho: puede ser otro día que cuando se abrió la app. */
const conPlan = (ctx, seguir) => pedir(
  ctx, { atras: () => alSueldo(ctx) },
  async () => {
    await ctx.refrescar();
    return ctx.api("/api/plan");
  },
  seguir,
);

export const abrirSueldo = (ctx) => conPlan(ctx, (plan) => verCuanto(ctx, plan, borrador(plan), () => alSueldo(ctx)));
export const abrirReparto = (ctx) => conPlan(ctx, (plan) => verReparto(ctx, plan, borrador(plan), () => alSueldo(ctx)));

/** Una pantalla con el teclado de montos. `seguir` recibe lo escrito. */
function verTeclado(ctx, { titulo, ayuda, inicial, atras, texto }, seguir) {
  let escribiendo = inicial;
  const vista = paso(titulo, atras);
  const cifra = numero("strong", "grande", escrito(escribiendo));
  cifra.setAttribute("aria-live", "polite");
  const continuar = boton("principal", texto, () => seguir(escribiendo));
  const poner = () => {
    ponerNumero(cifra, escrito(escribiendo));
    continuar.disabled = centavos(escribiendo) === 0;
  };
  poner();
  vista.append(cifra, el("p", "efecto", ayuda), teclado((k) => {
    escribiendo = tecla(escribiendo, k);
    poner();
  }), continuar);
  mostrar(ctx, vista, { atras });
}

/** "12." o "0.5" → "12.00", "0.50": lo que acepta el servidor. */
const completo = (texto) => (centavos(texto) / 100).toFixed(2);

function verCuanto(ctx, plan, b, atras) {
  verTeclado(ctx, {
    titulo: "¿Cuánto te pagan al mes?",
    ayuda: "Si cambia cada mes, pon lo más seguro.",
    inicial: editable(b.sueldo?.monto ?? plan.sueldo?.monto ?? plan.fijo),
    atras,
    texto: "Seguir",
  }, (cuanto) => {
    const nuevo = conSueldo(b, completo(cuanto), b.sueldo?.dias ?? plan.sueldo?.dias ?? []);
    verDias(ctx, plan, nuevo, () => verCuanto(ctx, plan, nuevo, atras));
  });
}

function verDias(ctx, plan, b, atras) {
  let { dias } = b.sueldo;
  const vista = paso("¿Qué día te pagan?", atras);
  const explica = el("p", "explica");
  explica.setAttribute("aria-live", "polite");
  const rejilla = el("div", "bloque dias");
  const seguir = boton("principal", "Seguir", () => {
    const nuevo = conSueldo(b, b.sueldo.monto, dias);
    verReparto(ctx, plan, nuevo, () => verDias(ctx, plan, nuevo, atras));
  });
  const poner = () => {
    explica.textContent = explicarDias(dias);
    seguir.disabled = !dias.length;
    [...rejilla.children].forEach((nodo, i) => {
      nodo.setAttribute("aria-pressed", String(dias.includes(i + 1)));
    });
  };
  for (let dia = 1; dia <= 31; dia += 1) {
    rejilla.append(boton("", String(dia), () => {
      dias = elegirDia(dias, dia);
      poner();
    }));
  }
  poner();
  const fin = el("div", "fin");
  fin.append(seguir);
  vista.append(explica, rejilla, fin);
  mostrar(ctx, vista, { atras });
}

// --- El reparto ---

function verReparto(ctx, plan, inicial, atras, evento) {
  if (!inicial.fijo) { // Todavía no hay qué repartir.
    verCuanto(ctx, plan, inicial, atras);
    return;
  }
  let b = inicial;
  let guardando = false;
  const volver = () => { if (!guardando) atras(); };
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  cabeza.append(
    boton("volver", "Atrás", volver),
    el("h1", "", `Reparte tu sueldo de ${usd(b.fijo)}`),
    el("p", "", desdeCuando(b, ctx.opciones.hoy)),
  );

  const bloque = el("div", "bloque reparto");
  const filas = enOrden(plan.bolsillos, ctx.opciones).map((bolsillo) => {
    const fila = filaDeReparto(bolsillo, (cambio) => {
      if (guardando) return;
      b = { ...b, porcentajes: mover(b.porcentajes, bolsillo.nombre, cambio) };
      poner();
    });
    bloque.append(fila.nodo);
    return fila;
  });

  const estado = el("p", "cuadra");
  estado.setAttribute("role", "status");
  const error = aviso();
  const usar = boton("principal", "Usar este reparto", async () => {
    if (guardando) return;
    guardando = true;
    error.textContent = "";
    poner();
    try {
      const r = await ctx.api("/api/plan", paraGuardar(b));
      if (vista.isConnected) verListo(ctx, b, r);
    } catch (fallo) { // Guardar lo mismo dos veces deja lo mismo: siempre se puede repetir.
      guardando = false;
      poner();
      avisar(error, fallo.message);
    }
  });
  const poner = () => {
    const partes = repartir(b.fijo, plan.bolsillos, b.porcentajes);
    for (const f of filas) f.poner(b.porcentajes[f.nombre], partes.get(f.nombre));
    estado.textContent = estadoDelReparto(b.fijo, plan.bolsillos, b.porcentajes);
    usar.disabled = guardando || suma(b.porcentajes) !== 100;
    if (guardando) usar.setAttribute("aria-busy", "true");
    else usar.removeAttribute("aria-busy");
  };
  poner();

  const pie = el("div", "pie corto");
  pie.append(estado, error, usar);
  if (!b.sueldo && !b.recibido) {
    const aqui = () => { if (!guardando) verReparto(ctx, plan, b, atras); };
    pie.append(boton("segundo", "Cambiar mi sueldo", () => {
      if (!guardando) verCuanto(ctx, plan, b, aqui);
    }));
    if (plan.confirmado) {
      pie.append(boton("segundo", "Corregir lo que me pagaron", () => {
        if (!guardando) verOtroMonto(ctx, plan, plan.confirmado, aqui);
      }));
    }
  }
  vista.append(cabeza, bloque, pie);
  mostrar(ctx, vista, { atras: volver }, evento);
}

function filaDeReparto({ nombre, etiqueta, se_gasta: seGasta }, alMover) {
  const nodo = el("div", seGasta ? "" : "aparta");
  const texto = el("span", "", etiqueta);
  const cuanto = el("small");
  texto.append(cuanto);
  const menos = boton("", undefined, () => alMover(-PASO));
  menos.append(icono("menos"));
  menos.setAttribute("aria-label", `Menos ${etiqueta}`);
  const mas = boton("", undefined, () => alMover(PASO));
  mas.append(icono("anotar"));
  mas.setAttribute("aria-label", `Más ${etiqueta}`);
  const parte = el("output");
  nodo.append(texto, menos, parte, mas);
  return {
    nodo,
    nombre,
    poner(porcentaje, plata) {
      parte.textContent = `${porcentaje}%`;
      cuanto.textContent = `${usd(plata)} al mes`;
      nodo.style.flexGrow = porcentaje;
      menos.disabled = porcentaje === 0;
      mas.disabled = porcentaje === 100;
    },
  };
}

function verListo(ctx, b, r) {
  // Las opciones cambian con el plan: la primera vez, ahora sí hay presupuesto.
  const salir = () => pedir(ctx, {}, ctx.refrescar, () => alSueldo(ctx));
  const vista = el("div", "vista dentro paso guardado");
  const centro = el("div", "centro");
  centro.append(el("h1", "", "Listo"), el("p", "", recibo(b, r)));
  if (r.mes.slice(0, 7) !== ctx.opciones.hoy.slice(0, 7)) {
    centro.append(el("p", "", `Lo verás en Mi sueldo desde el 1 de ${nombreDeMes(r.mes)}.`));
  }
  vista.append(centro, boton("principal", "Ver mi sueldo", salir));
  mostrar(ctx, vista, { atras: salir });
  vibrar("notificationOccurred", "success");
}

// --- El día de pago ---

const clave = (pago) => `${pago.mes} ${pago.pago}/${pago.pagos}`;

/** Un pago que ya debió llegar, si no se dijo "Todavía no me llega" desde que se abrió la app. */
export function pagoPorConfirmar(ctx, plan) {
  const pago = plan?.pendiente;
  return pago && !ctx.pospuestos.has(clave(pago)) ? pago : null;
}

export function verDiaDePago(ctx, plan, pago) {
  const aqui = () => verDiaDePago(ctx, plan, pago);
  const vista = paso(ctx.nombre ? `${ctx.nombre}, llegó tu sueldo` : "Llegó tu sueldo");
  vista.classList.add("presenta");
  const bloque = el("div", "bloque vacio pago");
  bloque.append(
    numero("strong", "grande", monto(pago.monto)),
    el("p", "", `${fechaLarga(pago.fecha, ctx.opciones.hoy)}. Es para ${nombreDeMes(pago.mes)}.`),
  );
  const fin = el("div", "fin");
  fin.append(
    boton("principal", "Repartirlo", (evento) => {
      verReparto(ctx, plan, conPago(borrador(plan), pago), aqui, evento);
    }),
    boton("segundo", "Me pagaron otro monto", () => verOtroMonto(ctx, plan, pago, aqui)),
    boton("segundo", "Todavía no me llega", () => {
      ctx.pospuestos.add(clave(pago));
      alSueldo(ctx);
    }),
  );
  vista.append(bloque, fin);
  mostrar(ctx, vista, { menu: "sueldo" });
}

function verOtroMonto(ctx, plan, pago, atras) {
  const abrir = (inicial) => verTeclado(ctx, {
    titulo: "¿Cuánto te pagaron?",
    ayuda: `Cambia solo ${nombreDeMes(pago.mes)}.`,
    inicial,
    atras,
    texto: "Repartirlo",
  }, (cuanto) => {
    verReparto(ctx, plan, conPago(borrador(plan), pago, completo(cuanto)), () => abrir(cuanto));
  });
  abrir(editable(pago.monto));
}
