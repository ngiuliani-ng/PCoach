// Database finto per le prove degli store: una riga per tabella, risposte che si possono trattenere o far fallire.
import { vi } from "vitest";

type Row = Record<string, unknown>;
export const db = {
  rows: {} as Record<string, Row[]>,
  /** Tabelle che rispondono con un errore. */
  down: new Set<string>(),
  /** Senza sessione ogni richiesta non riesce (services/supabase.ts). */
  signedIn: true,
  claudeKey: true as boolean | null,
  writes: [] as { table: string; kind: "insert" | "update" | "upsert"; row: Row }[],
  /** Se c'e', ogni scrittura aspetta qui. */
  gate: null as Promise<void> | null,
  /** Se c'e', la risposta di una lettura, con i dati di adesso, arriva solo dopo. */
  readGate: null as Promise<void> | null,
  /** La scrittura arriva, la risposta no. */
  lost: false,
  reset() { Object.assign(db, { lost: false, readGate: null, rows: {}, down: new Set(), signedIn: true, claudeKey: true, writes: [], gate: null }); }
};
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const FAIL = { data: null, error: { message: "rete" } };

function from(table: string) {
  const filters: [string, unknown][] = [];
  let write: { kind: "insert" | "update" | "upsert"; row: Row } | null = null;
  const run = async (): Promise<{ data: unknown; error: unknown }> => {
    if (write && db.gate) await db.gate;
    if (db.down.has(table) || !db.signedIn) return FAIL;
    const rows = (db.rows[table] ??= []);
    const hit = rows.filter((r) => filters.every(([k, v]) => r[k] === v));
    if (!write) {
      const found = copy(hit);
      if (db.readGate) await db.readGate;
      return { data: found, error: null };
    }
    if (write.kind === "insert" && rows.some((r) => r.id === write!.row.id)) return { data: null, error: { message: "duplicate key", code: "23505" } };
    db.writes.push({ table, kind: write.kind, row: copy(write.row) });
    if (write.kind === "update") { hit.forEach((r) => Object.assign(r, copy(write!.row))); return db.lost ? FAIL : { data: copy(hit), error: null }; }
    const old = rows.find((r) => r.id === write!.row.id);
    if (old) Object.assign(old, copy(write.row)); else rows.push(copy(write.row));
    return db.lost ? FAIL : { data: [copy(write.row)], error: null };
  };
  const q = {
    select: () => q, order: () => q, gte: () => q, lte: () => q, in: () => q, is: () => q, limit: () => q,
    eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
    insert: (row: Row) => { write = { kind: "insert", row }; return q; },
    update: (row: Row) => { write = { kind: "update", row }; return q; },
    upsert: (row: Row) => { write = { kind: "upsert", row }; return q; },
    maybeSingle: async () => { const r = await run(); return r.error ? r : { data: (r.data as Row[])[0] ?? null, error: null }; },
    single: async () => { const r = await run(); return r.error ? r : { data: (r.data as Row[])[0] ?? null, error: null }; },
    then: (ok: (v: unknown) => unknown, no?: (e: unknown) => unknown) => run().then(ok, no)
  };
  return q;
}

export const fakeSupabase = {
  configured: true, supabaseUrl: "", supabaseAnonKey: "",
  supabase: {
    from,
    rpc: async () => (db.claudeKey === null || !db.signedIn ? FAIL : { data: db.claudeKey, error: null }),
    auth: { getSession: async () => ({ data: { session: db.signedIn ? { access_token: "t" } : null } }), onAuthStateChange: vi.fn() }
  }
};
