// «Accesso» nella Scheda (ADR 0101): a che punto e' l'ingresso dell'atleta, in parole. Funzioni pure.
import { accessState, type AccessRow, INVITE_HOURS } from "@shared/access/invite.ts";
import { formatDate, fromTo } from "../constants";

/** Il giorno di un istante, con l'ora di questo dispositivo. */
export function localDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** «5 ott», con l'anno se non e' questo. */
export const dayOf = (iso: string | null | undefined, today: string): string => { const d = localDate(iso); return formatDate(d, d.slice(0, 4) !== today.slice(0, 4)); };
/** «dal 5 ott», «l'8 ott», con l'anno se non e' questo. */
export const onDay = (iso: string | null | undefined, today: string, prep: "dal" | "il"): string => { const d = localDate(iso); return fromTo(d, prep, d.slice(0, 4) !== today.slice(0, 4)); };

/** La riga della Scheda. `strong`: qualcosa da guardare. */
export function accessLine(row: AccessRow | null | undefined, now: string): { text: string; strong: boolean } {
  const today = localDate(now);
  switch (accessState(row, now)) {
    case "never": return { text: "nessun invito", strong: false };
    case "invited": return { text: `invito di ${localDate(row!.invited_at) === today ? "oggi" : "ieri"}, non ancora usato`, strong: false };
    case "expired": return { text: "invito scaduto", strong: false };
    case "waiting": return { text: `entra ${onDay(row!.entered_at, today, "dal")}, deve ancora accettare`, strong: false };
    case "open": return { text: `entra ${onDay(row!.entered_at, today, "dal")}`, strong: false };
    case "withdrawn": return { text: "consenso ritirato", strong: true };
    case "closed": return { text: `accesso tolto ${onDay(row!.closed_at, today, "il")}`, strong: false };
  }
}

/** «oggi alle 18:30», «domani alle 9:05». */
export function untilText(iso: string, now: string): string {
  const d = new Date(iso);
  return `${localDate(iso) === localDate(now) ? "oggi" : "domani"} alle ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** L'indirizzo dell'invito: il codice sta dopo il cancelletto, quindi il sito non lo riceve. */
export const inviteLink = (base: string, token: string): string => `${base.split("#")[0]}#/invito/${token}`;
/** Il messaggio pronto da mandare. `again`: entra gia', e ha dimenticato la password. */
export const inviteMessage = (name: string, link: string, again: boolean): string =>
  `Ciao${name ? ` ${name}` : ""}, ${again ? "da qui scegli una password nuova per PCoach" : "da qui entri in PCoach"}: ${link}\nVale una volta sola, per ${INVITE_HOURS} ore.`;
