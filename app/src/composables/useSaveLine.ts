// Un salvataggio alla volta per ogni seduta, in ordine, anche se il riquadro si chiude e si riapre mentre uno e' in viaggio
// (ADR 0092).
const lines = new Map<string, Promise<unknown>>();
/** Ultima revisione salvata da questa pagina: non e' una modifica arrivata da un'altra parte. */
export const savedHere = new Map<string, number>();

export function inLine<T>(id: string, job: () => Promise<T>): Promise<T> {
  const next = (lines.get(id) ?? Promise.resolve()).then(job);
  lines.set(id, next.catch(() => {}));
  return next;
}
