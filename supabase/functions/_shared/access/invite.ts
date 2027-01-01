// Invito dell'atleta (ADR 0101): codice, impronta e regole comuni a server e app. Modulo puro.

/** Testo dell'informativa accettato dall'atleta: cambiandolo nella sostanza si cambia qui, e si chiede di nuovo. */
export const CONSENT_VERSION = "2027-01.2";
export const INVITE_HOURS = 24;
export const MIN_PASSWORD = 8;
/** Oltre 72 byte bcrypt ignora il resto: meglio dirlo che accettare una password tagliata. */
const MAX_PASSWORD_BYTES = 72;

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** 32 byte a caso: non si indovina, e sta in un collegamento. */
export const newInviteToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
export const isInviteToken = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{43}$/.test(x);

/** Nel database sta solo questa: chi legge la tabella non puo' entrare. */
export async function inviteHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const normalEmail = (x: unknown) => (typeof x === "string" ? x.trim().toLowerCase() : "");
export const isEmail = (x: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x) && x.length <= 254;

/** null se va bene, altrimenti che cosa non va. */
export function passwordProblem(x: unknown): string | null {
  if (typeof x !== "string" || x.length < MIN_PASSWORD) return `Almeno ${MIN_PASSWORD} caratteri.`;
  if (new TextEncoder().encode(x).length > MAX_PASSWORD_BYTES) return "Troppo lunga: al massimo 72 caratteri.";
  return null;
}

/** Si sa solo l'anno: finche' non e' passato tutto quello dei 18 anni si chiede il genitore. */
export const mayBeMinor = (birthYear: unknown, today: string) => typeof birthYear === "number" && Number(today.slice(0, 4)) - birthYear <= 18;

export interface AccessRow {
  email: string | null;
  invite_expires_at: string | null;
  invited_at: string | null;
  entered_at: string | null;
  closed_at: string | null;
  consent_at: string | null;
  consent_withdrawn_at: string | null;
}
export type AccessState = "never" | "invited" | "expired" | "open" | "waiting" | "withdrawn" | "closed";

/** A che punto e' l'accesso. «waiting»: e' entrato ma non ha ancora accettato. */
export function accessState(row: AccessRow | null | undefined, now: string): AccessState {
  if (!row) return "never";
  const valid = !!row.invite_expires_at && Date.parse(row.invite_expires_at) > Date.parse(now);
  // Un invito annullato prima che entrasse e' come se non ci fosse mai stato.
  if (row.closed_at) return valid ? "invited" : row.entered_at ? "closed" : "never";
  if (!row.entered_at) return valid ? "invited" : row.invited_at ? "expired" : "never";
  if (row.consent_withdrawn_at) return "withdrawn";
  return row.consent_at ? "open" : "waiting";
}
