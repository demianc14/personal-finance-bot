// Las llamadas al servidor y sus errores.

/** No hubo respuesta del servidor: no se sabe qué pasó allá. */
export class SinRespuesta extends Error {}

/** Lo que se quería cambiar ya no está: repetir daría lo mismo. */
export class NoExiste extends Error {}

const LIMITE = 20_000;

/** `limite`: milisegundos para la respuesta entera, con su cuerpo. Una llamada puede traer el suyo. */
export function crearApi(initData, fetch, limiteGeneral = LIMITE) {
  return async (ruta, cuerpo, limite = limiteGeneral) => {
    const corte = new AbortController();
    const reloj = setTimeout(() => corte.abort(), limite);
    let r;
    let datos;
    try {
      r = await fetch(ruta, {
        method: cuerpo ? "POST" : "GET",
        headers: {
          "Authorization": "tma " + initData,
          ...(cuerpo ? { "Content-Type": "application/json" } : {}),
        },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: corte.signal,
      });
      datos = await r.json().catch((causa) => {
        if (corte.signal.aborted) throw causa;
        return null;
      });
    } catch (causa) {
      const mensaje = corte.signal.aborted ? "El servidor no respondió." : "No hay conexión con el servidor.";
      throw new SinRespuesta(mensaje, { cause: causa });
    } finally {
      clearTimeout(reloj);
    }
    if (r.ok && datos !== null) return datos;
    const detalle = datos?.detail;
    if (typeof detalle === "string") throw new (r.status === 404 ? NoExiste : Error)(detalle);
    // Sin el detalle del servidor, un 5xx es del camino (túnel, proxy), y un
    // cuerpo cortado en un 2xx puede ser un guardado que sí ocurrió.
    if (r.ok || r.status >= 500) throw new SinRespuesta("El servidor no respondió.");
    // FastAPI devuelve una lista cuando falta un campo; acá basta con un aviso corto.
    throw new Error("Revisa los campos del formulario");
  };
}

/** Mientras una llamada sigue en curso, las demás reciben la misma: un doble toque guarda una vez. */
export function unaVez(fn) {
  let enCurso = null;
  return (...args) => {
    enCurso ??= (async () => fn(...args))().finally(() => {
      enCurso = null;
    });
    return enCurso;
  };
}

/**
 * Qué decir cuando falla un cambio, y si se puede repetir: solo si se sabe que no
 * pasó y lo que se cambia sigue ahí. Si no, toca mirar el historial. `hecho` es lo
 * que se intentaba: "guardó" o "borró".
 */
export function alFallar(error, hecho) {
  if (!(error instanceof SinRespuesta)) {
    return { mensaje: error.message, repetir: !(error instanceof NoExiste) };
  }
  return {
    mensaje: `Se cortó la conexión y no sé si se ${hecho}. Mira tu historial antes de intentarlo de nuevo.`,
    repetir: false,
  };
}
