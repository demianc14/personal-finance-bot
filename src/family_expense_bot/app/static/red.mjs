// Las llamadas al servidor y sus errores.

/** No hubo respuesta del servidor: no se sabe qué pasó allá. */
export class SinRespuesta extends Error {}

export function crearApi(initData, fetch) {
  return async (ruta, cuerpo) => {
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
      });
      datos = await r.json().catch(() => null);
    } catch (causa) {
      throw new SinRespuesta("No hay conexión con el servidor.", { cause: causa });
    }
    if (r.ok && datos !== null) return datos;
    const detalle = datos?.detail;
    if (typeof detalle === "string") throw new Error(detalle);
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

export function mensajeAlGuardar(error) {
  if (error instanceof SinRespuesta) {
    return "Se cortó la conexión y no sé si se guardó. Mira tu historial antes de intentarlo de nuevo.";
  }
  return error.message;
}
