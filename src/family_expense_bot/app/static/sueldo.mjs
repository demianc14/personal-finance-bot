// Mi sueldo, la pantalla principal, y un bolsillo por dentro.

import { nuevo } from "./flujo.mjs";
import {
  aviso, centavos, fondoAlFinal, gastadoEn, humano, leyenda, mes, monto, nivel, numeroGrande, plazo, usd,
} from "./logica.mjs";
import { barra, boton, crecer, el, numero, pedir } from "./piezas.mjs";
import { abrirReparto, abrirSueldo, pagoPorConfirmar, verDiaDePago } from "./plan.mjs";

const MENU = { menu: "sueldo" };
const AVISOS = { rapido: "Vas más rápido que el mes", pasado: "Te pasaste" };

const sinSigno = (texto) => usd(Math.abs(centavos(texto)));

export function verSueldo(ctx) {
  if (!ctx.opciones.tiene_presupuesto) {
    ctx.mostrar(sinSueldo(ctx), MENU);
    return Promise.resolve();
  }
  const pedido = () => Promise.all([ctx.api("/api/presupuesto"), verPlan(ctx)]);
  return pedir(ctx, MENU, pedido, ([datos, plan]) => {
    const pago = pagoPorConfirmar(ctx, plan);
    if (pago) verDiaDePago(ctx, plan, pago);
    else mostrarSueldo(ctx, datos);
  });
}

/** Solo para saber si llegó un pago: si falla, Mi sueldo se ve igual. */
const verPlan = (ctx) => (ctx.opciones.guarda_plan ? ctx.api("/api/plan").catch(() => null) : null);

/** Un bolsillo con datos recién pedidos: para volver a él desde ¿puedo? o anotar. */
export function verBolsillo(ctx, nombre) {
  const salir = { atras: () => ctx.ir("sueldo") };
  return pedir(ctx, salir, () => ctx.api("/api/presupuesto"), (datos) => {
    const bolsillo = datos.bolsillos.find((b) => b.nombre === nombre);
    if (bolsillo) mostrarBolsillo(ctx, datos, bolsillo);
    else mostrarSueldo(ctx, datos);
  });
}

function saludo(ctx) {
  return el("h1", "saludo", ctx.nombre ? `Hola, ${ctx.nombre}` : "Hola");
}

function sinSueldo(ctx) {
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza");
  cabeza.append(saludo(ctx));
  const bloque = el("div", "bloque vacio");
  bloque.append(el("p", "", "Falta poner tu sueldo."));
  if (ctx.opciones.guarda_plan) bloque.append(boton("principal", "Poner mi sueldo", () => abrirSueldo(ctx)));
  else bloque.append(boton("principal", "Anotar un gasto", () => ctx.ir("anotar")));
  vista.append(cabeza, bloque);
  return vista;
}

function mostrarSueldo(ctx, datos) {
  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza");
  const arriba = el("div", "arriba");
  arriba.append(saludo(ctx));
  if (ctx.opciones.guarda_plan) arriba.append(boton("volver", "Repartir", () => abrirReparto(ctx)));
  cabeza.append(
    arriba,
    numero("strong", "total", numeroGrande(datos)),
    el("p", "", leyenda(datos)),
  );

  const bloque = el("div", "bloque");
  const deGasto = datos.bolsillos.filter((b) => b.se_gasta);
  for (const b of fondoAlFinal(deGasto, ctx.opciones)) {
    bloque.append(filaBolsillo(b, mes(datos), (evento) => {
      crecer(mostrarBolsillo(ctx, datos, b), evento);
    }));
  }
  if (centavos(datos.sin_bolsillo) > 0) bloque.append(filaSinBolsillo(datos));
  for (const b of datos.bolsillos.filter((b) => !b.se_gasta)) bloque.append(filaMeta(b));

  vista.append(cabeza, bloque);
  ctx.mostrar(vista, MENU);
}

function filaBolsillo(bolsillo, dia, alTocar) {
  const estado = aviso(bolsillo, dia);
  const nombre = el("span", "nombre", bolsillo.etiqueta);
  nombre.append(
    el("small", estado && "alerta", AVISOS[estado] ?? `de ${monto(bolsillo.asignado)}`),
  );
  const cuanto = numero("b", "", sinSigno(bolsillo.disponible));
  cuanto.append(el("small", "", bolsillo.excedido ? "de más" : "quedan"));
  const fila = boton("fila", undefined, alTocar);
  fila.append(nombre, cuanto, barra(nivel(bolsillo)));
  return fila;
}

function filaSinBolsillo(datos) {
  const fila = el("div", "fila suelta");
  const nombre = el("span", "nombre", "Sin bolsillo");
  nombre.append(el("small", "", datos.categorias_sin_bolsillo.map(humano).join(", ")));
  const cuanto = numero("b", "", monto(datos.sin_bolsillo));
  cuanto.append(el("small", "", "gastaste"));
  fila.append(nombre, cuanto);
  return fila;
}

/** Es la meta del mes: nadie confirmó haberla apartado, así que no lo dice. */
function filaMeta(bolsillo) {
  const fila = el("div", "meta");
  fila.append(
    el("span", "", `Meta de ${bolsillo.etiqueta.toLowerCase()}`),
    el("b", "", monto(bolsillo.asignado)),
  );
  return fila;
}

function mostrarBolsillo(ctx, datos, bolsillo) {
  // Los datos son los mismos: se vuelve sin pedirlos de nuevo.
  const atras = () => mostrarSueldo(ctx, datos);
  const abrir = (tipo) => () => ctx.abrirCamino(nuevo(tipo, { bolsillo: bolsillo.nombre }));

  const vista = el("div", "vista");
  const cabeza = el("div", "cabeza dentro");
  cabeza.append(
    boton("volver", "Atrás", atras),
    el("h1", "", bolsillo.etiqueta),
    numero("strong", "grande", sinSigno(bolsillo.disponible)),
    el("p", "", bolsillo.excedido
      ? "gastaste de más"
      : `quedan de ${monto(bolsillo.asignado)}, ${plazo(datos.dias_restantes)}`),
  );
  const gastado = gastadoEn(bolsillo);
  if (gastado) cabeza.append(el("p", "", gastado));

  const pie = el("div", "pie");
  pie.append(
    boton("principal", "Anotar un gasto", abrir("gasto")),
    boton("segundo", "¿Puedo comprar algo?", abrir("puedo")),
  );
  vista.append(cabeza, partes(bolsillo.categorias), pie);
  ctx.mostrar(vista, { atras });
  return vista;
}

/** En qué se fue el bolsillo: el alto de cada parte es lo que se gastó en ella. */
function partes(categorias) {
  if (!categorias.length) {
    const vacio = el("div", "bloque vacio");
    vacio.append(el("p", "", "Todavía no gastas de aquí este mes."));
    return vacio;
  }
  const lista = el("ul", "bloque partes");
  for (const c of categorias) {
    const parte = el("li");
    parte.style.flexGrow = centavos(c.gastado);
    parte.append(el("span", "", humano(c.nombre)), el("b", "", monto(c.gastado)));
    lista.append(parte);
  }
  return lista;
}
