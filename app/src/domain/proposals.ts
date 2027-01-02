// Le proposte dell'atleta in parole, per lui e per il coach, e come entrano nella scheda (ADR 0104). Funzioni pure.
import { type AboutAsk, cardValue, type DayAsk, isInCard, ownCard, type Proposal, type RaceAsk, sameValue, type StoredProposal, withAsked } from "@shared/access/proposals.ts";
import { DAY_LABELS, disciplineLabel, formatDate, LIFESTYLE_FACTOR_OPTIONS } from "../constants";
import type { AthleteTrainingProfile } from "../schema/types.generated";
import { hoursText } from "./sessionText";

export interface CoachProposal extends StoredProposal { athlete_id: string }

export const PRIORITY_CHOICES: [string, string][] = [["A", "La gara principale"], ["B", "Una tappa"], ["C", "Un allenamento"]];
export const PRIORITY_WORDS: Record<string, string> = { A: "principale", B: "una tappa", C: "un allenamento" };
/** Le stesse voci della scheda, dette da chi le vive. */
export const FACTOR_CHOICES: [string, string][] = LIFESTYLE_FACTOR_OPTIONS.map(([k, text]) => [k, k === "viaggia_spesso" ? "Viaggio spesso" : text]);

const SHORT = Object.fromEntries(DAY_LABELS.map(([k, name]) => [k, name.toLowerCase()]));
const list = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} e ${l.at(-1)}`);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------- Com'e' adesso ----------
/** «tutti», «tutti tranne venerdì», «martedì, giovedì e sabato». */
export function daysText(days: DayAsk[]): string {
  const on = days.filter((d) => d.active).map((d) => SHORT[d.day]), off = days.filter((d) => !d.active).map((d) => SHORT[d.day]);
  return !on.length ? "nessuno" : !off.length ? "tutti" : off.length < 3 ? `tutti tranne ${list(off)}` : list(on);
}
/** «fino a 1 h, sabato e domenica 3 h»: prima il tempo di quasi tutti i giorni, poi gli altri. */
export function minutesText(days: DayAsk[]): string {
  const groups = new Map<number, string[]>();
  for (const d of days) if (d.active) groups.set(d.minutes ?? 0, [...(groups.get(d.minutes ?? 0) ?? []), SHORT[d.day]]);
  const time = (n: number) => (n ? hoursText(n) : "senza limite");
  return [...groups].sort((a, b) => b[1].length - a[1].length).map(([n, names], i) => (i ? `${list(names)} ${time(n)}` : n ? `fino a ${time(n)}` : time(n))).join(", ");
}
export const factorsText = (factors: string[]): string => upper(factors.map((f) => FACTOR_CHOICES.find(([k]) => k === f)?.[1].toLowerCase() ?? f).join(", "));

// ---------- Una proposta ----------
export type ProposalType = "days" | "about" | "race-new" | "race-changed" | "race-removed";
export const proposalType = (p: Pick<Proposal, "kind" | "value" | "was">): ProposalType => (p.kind !== "race" ? p.kind : !p.value ? "race-removed" : !p.was ? "race-new" : "race-changed");
/** La gara di cui parla. */
export const raceNameOf = (p: Pick<Proposal, "kind" | "value" | "was">): string => (p.kind === "race" ? ((p.was ?? p.value) as RaceAsk | null)?.name || "Gara" : "");

/** `name` vuoto: il valore si capisce da solo. `before` null: prima non c'era niente da confrontare. */
export interface ProposalRow { name: string; before: string | null; after: string }
const RACE_FIELDS: [keyof RaceAsk, string, (v: string) => string][] = [
  ["name", "Nome", (v) => v], ["date", "Data", (v) => (v ? formatDate(v) : "")], ["discipline", "Sport", (v) => disciplineLabel(v)], ["distance", "Distanza", (v) => v],
  ["priority", "Quanto conta", (v) => PRIORITY_WORDS[v] ?? ""], ["goal", "Obiettivo", (v) => v]
];
/** Che cosa cambia, una riga per cosa. */
export function proposalRows(p: Pick<Proposal, "kind" | "value" | "was">): ProposalRow[] {
  if (p.kind === "days") {
    const say = (d: DayAsk | undefined) => (!d?.active ? "riposo" : d.minutes ? `fino a ${hoursText(d.minutes)}` : "senza limite");
    const was = (p.was ?? []) as DayAsk[];
    return (p.value as DayAsk[]).map((d) => ({ name: upper(SHORT[d.day]), before: say(was.find((x) => x.day === d.day)), after: say(d) })).filter((r) => r.before !== r.after);
  }
  if (p.kind === "about") {
    const [was, now] = [p.was, p.value].map((v) => (v ?? { factors: [], note: "" }) as AboutAsk);
    return [{ name: "", before: factorsText(was.factors) || "niente", after: factorsText(now.factors) || "niente" }, { name: "Nota", before: was.note || "niente", after: now.note || "niente" }].filter((r) => r.before !== r.after);
  }
  const [was, now] = [p.was as RaceAsk | null, p.value as RaceAsk | null];
  if (!now) return [];
  return RACE_FIELDS.filter(([k]) => (was ? was[k] !== now[k] : k !== "name" && now[k])).map(([k, name, say]) => ({ name, before: was ? say(was[k]) || "niente" : null, after: say(now[k]) || "niente" }));
}

/** La risposta del coach, in una riga. */
export function proposalAnswer(p: Proposal): string {
  const yes = p.state === "accepted", type = proposalType(p);
  if (type === "days") return yes ? "I tuoi giorni sono aggiornati" : "I tuoi giorni restano com'erano";
  if (type === "about") return yes ? "«Da sapere» è aggiornato" : "«Da sapere» resta com'era";
  return `${raceNameOf(p)}: ${{ "race-new": yes ? "aggiunta" : "non aggiunta", "race-changed": yes ? "aggiornata" : "resta com'era", "race-removed": yes ? "tolta" : "resta in programma" }[type]}`;
}

// ---------- Per il coach ----------
const TITLES: Record<ProposalType, string> = { days: "Giorni da confermare", about: "«Da sapere» da confermare", "race-new": "Gara nuova da confermare", "race-changed": "Gara cambiata da confermare", "race-removed": "Gara che non fa più" };
export const proposalTitle = (p: Pick<Proposal, "kind" | "value" | "was">): string => TITLES[proposalType(p)];
/** «Dieci miglia, 11 apr 2027», «Venerdì: fino a 45 min». */
export function proposalDetail(p: Pick<Proposal, "kind" | "value" | "was">): string {
  const rows = proposalRows(p);
  if (p.kind === "race") { const day = ((p.value ?? p.was) as RaceAsk).date; return [raceNameOf(p), day && formatDate(day)].filter(Boolean).join(", "); }
  return rows.map((r) => (r.name ? `${r.name}: ${r.after}` : r.after)).join("; ");
}
/** La parte della Scheda dove si decide. Una gara si cerca da li': nella scheda puo' cambiare posto, o non esserci ancora. */
export const proposalPart = (p: Pick<Proposal, "id" | "kind">): string => (p.kind === "days" ? "giorni" : p.kind === "about" ? "sapere" : `proposta-${p.id}`);
export const proposalOfPart = (part: string | null): string | null => (part?.startsWith("proposta-") ? part.slice(9) : null);

type Profile = AthleteTrainingProfile;
/** Che cosa cambia nella scheda com'e' adesso. */
export function asksNow(p: Proposal, profile: Profile): Pick<Proposal, "kind" | "value" | "was"> {
  const was = cardValue(ownCard(profile), p.kind, p.race_id);
  return { kind: p.kind, value: withAsked(p, was), was };
}
/** La scheda dice gia' cio' che chiede. */
export const isAlready = (p: Pick<Proposal, "kind" | "race_id" | "value" | "was">, profile: Parameters<typeof ownCard>[0] | null | undefined): boolean => !!profile && isInCard(p, ownCard(profile));
/** Fra le due schede e' cambiato qualcosa di cio' che chiede, anche se il coach l'ha ritoccato. Il resto non conta. */
export function isTouched(p: Proposal, before: Profile, after: Profile): boolean {
  const [was, now] = [before, after].map((x) => cardValue(ownCard(x), p.kind, p.race_id));
  if (!was || !now) return was !== now;
  const asked = withAsked(p, was)!;
  if (p.kind === "days") return (was as DayAsk[]).some((d, i) => !sameValue([d], [(asked as DayAsk[])[i]]) && !sameValue([d], [(now as DayAsk[])[i]]));
  if (p.kind === "about") {
    const [a, b, c] = [was, asked, now] as AboutAsk[], has = (x: AboutAsk, f: string) => x.factors.includes(f);
    return FACTOR_CHOICES.some(([f]) => has(a, f) !== has(b, f) && has(a, f) !== has(c, f)) || (a.note !== b.note && a.note !== c.note);
  }
  const [a, b, c] = [was, asked, now] as RaceAsk[];
  return (Object.keys(a) as (keyof RaceAsk)[]).some((k) => (b ? a[k] !== b[k] && a[k] !== c[k] : false));
}

/** Scrive la proposta nella scheda aperta: solo cio' che cambia. Il resto (tapering, che cosa fa di solito) non si tocca. */
export function applyProposal(profile: Profile, p: Proposal): void {
  const { value, was } = asksNow(p, profile);
  if (p.kind === "days") {
    for (const [i, ask] of (value as DayAsk[]).entries()) {
      const before = (was as DayAsk[])[i];
      if (sameValue([ask], [before])) continue;
      // Con due settimane tipo (ADR 0110) chiede per tutte e due: un giorno nuovo si apre in entrambe, un tempo nuovo vale dove il giorno c'e' gia'.
      for (const days of [profile.constraints.days_available, ...(profile.constraints.second_week ? [profile.constraints.second_week.days_available] : [])]) {
        let d = days.find((x) => x.day === ask.day);
        if (!d) days.push(d = { day: ask.day as never });
        if (ask.active !== before.active) d.active = ask.active;
        if (ask.active && d.active) { if (ask.minutes) d.max_duration_minutes = ask.minutes; else delete d.max_duration_minutes; }
      }
    }
    return;
  }
  if (p.kind === "about") {
    const [{ factors, note }, now] = [value, was] as AboutAsk[];
    Object.assign((profile.training_status ??= {} as never), { ...(factors.join() !== now.factors.join() ? { lifestyle_factors: [...factors] } : {}), ...(note !== now.note ? { lifestyle_factors_note: note } : {}) });
    return;
  }
  const races = (profile.goals.target_events ??= []);
  const i = races.findIndex((r) => r.id === p.race_id);
  const ask = value as RaceAsk | null;
  if (!ask) { if (i >= 0) races.splice(i, 1); return; }
  const KEYS = { name: "name", date: "date", discipline: "discipline", distance: "distance_or_duration", priority: "priority", goal: "target_result" } as const;
  const fields = Object.fromEntries((Object.keys(KEYS) as (keyof RaceAsk)[]).filter((k) => i < 0 || ask[k] !== (was as RaceAsk)[k]).map((k) => [KEYS[k], ask[k]]));
  if (i >= 0) Object.assign(races[i], fields); else races.push({ id: p.race_id!, ...fields } as never);
}
