// Anotar con palabras: el campo de la pantalla del +. El servidor lee y verifica; acá
// solo se lleva lo leído a la confirmación, o al paso que falte.

import { entrada, revisar, rotulado } from "./detalle.mjs";
import { deLectura } from "./flujo.mjs";
import { avisar, aviso, boton, el } from "./piezas.mjs";
import { SinRespuesta } from "./red.mjs";

// Más que LIMITE_LECTURA_S en api.py: así llega el motivo que da el servidor.
const LIMITE_LECTURA = 30_000;

export function campoPalabras(camino) {
  const nodo = el("form", "palabras");
  const texto = entrada(camino, "texto", {
    maxLength: 300, placeholder: "18 del almuerzo ayer", enterKeyHint: "go",
  });
  const leer = boton("principal", "Leer", () => nodo.requestSubmit());
  const error = aviso();
  const poner = () => { leer.disabled = !texto.value.trim(); };
  texto.addEventListener("input", poner);
  poner();
  nodo.addEventListener("submit", (evento) => {
    evento.preventDefault();
    if (!leer.disabled) leerTexto(camino, { nodo, texto, leer, error });
  });
  nodo.append(rotulado("Escríbelo con tus palabras", texto), leer, error);
  return nodo;
}

/** Los cuadros siguen vivos mientras lee: si la persona elige uno, la respuesta ya no dibuja nada. */
async function leerTexto(camino, { nodo, texto, leer, error }) {
  const { ctx } = camino;
  const escrito = texto.value.trim();
  error.textContent = "";
  texto.blur(); // Cierra el teclado del celular.
  texto.disabled = true;
  leer.disabled = true;
  leer.textContent = "Leyendo…";
  try {
    const leida = await ctx.api("/api/gastos/leer", { texto: escrito }, LIMITE_LECTURA);
    if (!nodo.isConnected) return;
    let estado = deLectura(leida, escrito, ctx.opciones);
    if (estado.vista === "confirmar") {
      try {
        const revision = await revisar(ctx, estado);
        if (!nodo.isConnected) return;
        camino.revision = revision;
      } catch {
        estado = { ...estado, vista: "detalle" }; // Con todo puesto: "Revisar" dirá qué pasa.
      }
    }
    if (nodo.isConnected) camino.ir(estado);
  } catch (e) {
    if (!nodo.isConnected) return;
    texto.disabled = false;
    leer.disabled = false;
    leer.textContent = "Leer";
    avisar(error, e instanceof SinRespuesta ? `${e.message} Inténtalo de nuevo o usa los cuadros.` : e.message);
  }
}
