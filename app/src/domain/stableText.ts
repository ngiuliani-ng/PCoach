// Confronto fra dati passati dal database: jsonb rimette le chiavi nel suo ordine, e confrontando il testo com'e' si
// vedrebbe una modifica che non c'e'. Funzioni pure.
/** Per JSON.stringify: le chiavi di ogni oggetto in ordine. */
export const byKey = (_: string, v: unknown): unknown =>
  v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v;
export const stableText = (v: unknown): string => JSON.stringify(v ?? null, byKey);
export const sameData = (a: unknown, b: unknown): boolean => stableText(a) === stableText(b);
