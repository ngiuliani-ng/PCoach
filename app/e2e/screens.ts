// Schermate dell'app da controllare una per una: accessibilità (a11y.spec.ts) e larghezze (widths.spec.ts).
import { CONSENT_VERSION } from "../../supabase/functions/_shared/access/invite.ts";
import { expect, type Page } from "@playwright/test";
import { ATHLETE_ID, type MockState } from "./mockBackend";
import { planState } from "./planState";
import { seasonState } from "./seasonState";
import { squadState } from "./squadState";
import { livedWeek } from "./weekState";
import { ASKED, ownCardState, ownEmpty, ownState } from "./ownState";
import { illState, reportRow, reportState, RUN, SWIM } from "./reportState";

export type Screen = { name: string; url: (s: MockState) => string; prep?: (page: Page) => Promise<void>; state?: (s: MockState) => void; noSession?: boolean;
  /** Lunedì mattina invece di sabato (ADR 0093): la settimana conclusa è appena finita. */
  monday?: boolean;
  /** axe guarda solo questa parte: non sa che un popover copre ciò che ha sotto, e ne misura il contrasto con il fondo sbagliato. */
  only?: string };

const openAllSections = async (page: Page) => {
  await page.evaluate(() => {
    document.querySelectorAll("details").forEach((d) => (d.open = true));
  });
};
const A = `./#/atleta/${ATHLETE_ID}`;
const lived = (s: MockState) => { Object.assign(s, livedWeek()); };
const season = (s: MockState) => {
  Object.assign(s, seasonState());
  for (const e of (s.tables.athletes[0].data as { goals: { target_events: Record<string, unknown>[] } }).goals.target_events) e.elevation_m = 1530;
};
const plan = (s: MockState) => { Object.assign(s, planState()); };
/** Due settimane tipo (ADR 0110), con i nomi più lunghi che si possono scrivere. */
const alternating = (s: MockState) => {
  plan(s);
  const d = s.tables.athletes[0].data as { constraints: { days_available: Record<string, unknown>[] } & Record<string, unknown> };
  const days = d.constraints.days_available;
  Object.assign(d.constraints, { week_name: "Turno di mattina e bici", second_week: { name: "Pomeridianissimamenteeee", days_available: days.map((x, i) => ({ ...x, active: i !== 5, fixed_activity: i % 2 ? "Corsa Qualità" : "Nuoto di squadra" })) } });
};
/** Una gara da mandare, una spostata dopo l'invio, una tolta dalla scheda, e due scritte dall'atleta. */
const told = (s: MockState) => { Object.assign(s, reportState((x) => { x.tables.athlete_reports = [reportRow(x, [RUN, SWIM], { to_day: "2026-10-13" })]; })); };
/** L'atleta ha chiesto cinque cose, e il coach deve ancora rispondere. */
const asking = (s: MockState) => { ownCardState(s); s.who = "coach"; };
/** Il coach ha risposto a tre: due da leggere bene, una no. */
const answered = (s: MockState) => { ownCardState(s); for (const [i, state] of [[0, "accepted"], [2, "accepted"], [4, "refused"]] as const) s.tables.athlete_proposals[i].state = state; };
const openAsk = (button: string, then?: (p: Page) => Promise<void>) => async (p: Page) => { await p.getByRole("button", { name: button, exact: true }).click(); await expect(p.getByRole("dialog")).toBeVisible(); await then?.(p); };
const ill = (s: MockState) => { Object.assign(s, illState()); };
/** L'atleta ha scritto ieri, e il coach ha risposto a un'altra. */
const said = (s: MockState) => {
  ownState(s);
  s.tables.athlete_moods = [{ athlete_id: ATHLETE_ID, day: "2026-10-09", mood: "bad" }];
  const row = reportRow(s, [], { reason: "pain", from_day: "2026-10-09", to_day: "2026-10-10", from_mood: true, can_train: true, words: "ginocchio, scendendo le scale" });
  const answer = { absent: false, items: [{ id: "x", title: "VO2max 5 × 4'", day: "2026-10-10", what: "moved", to: "2026-10-13", shorter: true }, { id: "y", title: "Forza: gambe e core", day: "2026-10-10", what: "kept" }] };
  s.tables.athlete_reports = [row, { ...row, id: "0000000c-0000-4000-8000-000000000002", state: "answered", answered_at: "2026-10-10T07:30:00Z", answer }];
};
const races = (s: MockState) => {
  (s.tables.athletes[0].data as { goals: { target_events: unknown[] } }).goals.target_events = [
    { id: "g1", name: "Dieci chilometri della città vecchia", date: "2026-10-16", discipline: "running", distance_or_duration: "10 km", priority: "B", target_result: "40:00" },
    { id: "g2", name: "Maratona dei Colli", date: "2026-11-29", discipline: "running", distance_or_duration: "42,2 km", priority: "A", target_result: "" }
  ];
  const row = { athlete_id: ATHLETE_ID, remote_hash: "prima", sync_state: "synced", last_error: null, adopted: false };
  s.tables.race_events = [{ ...row, race_id: "g2", name: "Maratona dei Colli", race_date: "2026-11-22", remote_event_id: 950 }, { ...row, race_id: "g3", name: "Campestre", race_date: "2026-12-06", remote_event_id: 951 }];
  s.tables.athlete_checks = [{
    athlete_id: ATHLETE_ID, checked_at: "2026-10-10T08:20:00Z", key_status: "valid", zone_problems: [], threshold_problems: [], absences_found: [], absences_ignored: [], races_ignored: [], watch: { state: "off", service: "Garmin" }, watch_ok: false, push_problems: [],
    races_found: [{ id: 77, name: "Gara sociale", date: "2026-10-17", priority: "C", discipline: "running", distance: "" }, { id: 78, name: "Gran fondo d'autunno", date: "2026-11-08", priority: "B", discipline: "cycling", distance: "" }]
  }];
};
/** Accesso degli atleti (ADR 0101): una riga di `athlete_access`, con email, nome e contatto gia' scritti. */
const entry = (over: Record<string, unknown> = {}, who: MockState["who"] = "coach") => (s: MockState) => {
  (s.tables.athletes[0].data as { identity: Record<string, unknown> }).identity.email = "giulia.ferri@example.com";
  (s.tables.athletes[0].data as { goals: { target_events: unknown[] } }).goals.target_events = [{ id: "g1", name: "Dieci chilometri della città vecchia", date: "2026-10-16", discipline: "running", priority: "B" }, { id: "g2", name: "Maratona dei Colli", date: "2026-11-29", discipline: "running", priority: "A" }];
  Object.assign(s.tables.app_settings[0], { privacy_name: "Marco Testa", privacy_contact: "marco.testa@example.com" });
  s.tables.athlete_access = [{ athlete_id: ATHLETE_ID, email: "giulia.ferri@example.com", invited_at: null, invite_expires_at: null, entered_at: null, closed_at: null, consent_at: null, consent_version: null, consent_withdrawn_at: null, guardian_ok_at: null, ...over }];
  s.invites["t".repeat(43)] = ATHLETE_ID;
  s.who = who;
};
const INSIDE = { entered_at: "2026-10-05T09:00:00Z", consent_at: "2026-10-05T09:05:00Z", consent_version: CONSENT_VERSION };
const ME = { athlete: ATHLETE_ID };
/** Nuovo atleta, tre sport, arrivato al passo dopo `steps` «Avanti». */
const newAthlete = async (p: Page, steps: number) => {
  await p.getByLabel("Nome", { exact: true }).fill("Marta");
  for (const sport of ["Corsa", "Bici", "Nuoto"]) await p.getByLabel(sport, { exact: true }).check();
  for (let i = 0; i < steps; i++) await p.getByRole("button", { name: "Avanti" }).click();
};
const REPLAN = () => `${A}/piano?dialogo=ripianifica`;
/** Chiede la proposta e la apre sulla prima settimana (ADR 0094). */
const propose = async (p: Page) => {
  await p.getByRole("button", { name: "Genera la proposta" }).click();
  await expect(p.getByRole("heading", { name: "Proposta", exact: true })).toBeVisible();
  const line = p.locator(".nx-plan-line").first();
  if ((await line.getAttribute("aria-expanded")) !== "true") await line.click();
};
const idOf = (s: MockState, title: string) => String(s.tables.workouts.find((w) => w.title === title)!.id);

/** Risposta di Claude per la sola qualita': la bici VO2max del 13 ottobre diventa 4 x 5' in soglia. */
export const QUALITY_RESPONSE = {
  workouts: [{
    n: 1, title: "Soglia 4 × 5'", objective: "Alza la soglia per la gara.", notes: "Costante", steps: [
      { kind: "step", role: "warmup", duration_sec: 600, zone: "Z2" },
      { kind: "repeat", count: 4, steps: [{ kind: "step", role: "work", duration_sec: 300, zone: "Z4" }, { kind: "step", role: "recovery", duration_sec: 120, zone: "Z1" }] },
      { kind: "step", role: "cooldown", duration_sec: 300, zone: "Z1" }]
  }]
};

/** La corsa facile del feedback, riconosciuta da Intervals.icu ma senza RPE (ADR 0086). */
export function withoutRpe(s: MockState): string {
  // Fuori dalla numerazione del finto server, che dopo molte prove arriva anche a 86.
  const id = "0000000c-0000-4000-8000-000000000086";
  const base = s.tables.workouts.find((w) => w.title === "Corsa rigenerativa")!;
  s.tables.workouts.push({ ...base, id, planned_date: "2026-10-06", title: "Corsa facile", completed_at: "2026-10-06T18:00:00Z", completion_source: "intervals",
    completed_activity_id: "a1", completion_outcome: "completed", completion_ratio: 1.02, activity_minutes: 46, activity_meters: 8100, activity_load: 40, activity_rpe: null });
  const input = s.tables.weekly_reviews[0].input as { sessions: Record<string, unknown>[]; activities: Record<string, unknown>[] };
  Object.assign(input.sessions[0], { workout_id: id });
  Object.assign(input.activities[0], { workout_id: id, rpe: null });
  return id;
}

/** Dieci atleti con qualcosa da fare. */
const squad = (s: MockState) => { s.tables = squadState().tables; };

export const SCREENS: Screen[] = [
  { name: "Impostazioni, Claude", url: () => "./#/impostazioni", prep: openAllSections },
  { name: "Nuovo atleta, chi è", url: () => "./#/atleta/nuovo", prep: openAllSections },
  {
    // Con i valori del carico: grafico e legenda.
    name: "Percorso con il carico", url: () => `${A}/panoramica`, prep: openAllSections,
    state: (s) => {
      (s.tables.athletes[0].data as { training_status: { load_metrics_log: unknown[] } }).training_status.load_metrics_log =
        Array.from({ length: 14 }, (_, i) => ({
          date: new Date(Date.UTC(2026, 8, 27 + i)).toISOString().slice(0, 10), ctl: 40 + i, atl: 45 - i, tsb: i - 5, workouts_count: i % 3
        }));
    }
  },
  {
    name: "Feedback da approvare, dettagli aperti", url: () => `${A}/feedback`,
    state: (s) => { s.tables.weekly_reviews.push({ ...s.tables.weekly_reviews[0], id: "r-28set", period_start: "2026-09-28", period_end: "2026-10-04", status: "approved" }); },
    prep: async (p) => { await expect(p.locator(".nx-message")).toBeVisible(); await openAllSections(p); }
  },
  {
    // Prima e dopo di «Riduci», con la qualita' tenuta (ADR 0083).
    name: "Riduci la settimana", url: () => `${A}/feedback?dialogo=riduci`,
    prep: async (p) => { await p.getByRole("switch", { name: "Tieni la qualità" }).check(); await expect(p.getByRole("region", { name: "Riduci la settimana" }).locator(".nx-changes").first()).toBeVisible(); }
  },
  { name: "Feedback, RPE mancante", url: () => `${A}/feedback`, state: withoutRpe, prep: async (p) => { await expect(p.getByRole("button", { name: "Aggiungi RPE a Corsa facile" })).toBeVisible(); } },
  {
    // Lo sforzo da 1 a 10 con la spiegazione aperta (ADR 0086).
    name: "Aggiungi RPE", url: (s) => `${A}/piano?settimana=2026-10-05&seduta=${s.tables.workouts.find((w) => w.completed_activity_id === "a1")!.id}`, state: withoutRpe,
    prep: async (p) => {
      await p.getByRole("button", { name: "Aggiungi RPE a Corsa facile" }).click();
      await p.getByRole("form", { name: "Aggiungi RPE: Corsa facile" }).getByRole("button", { name: "Fatica percepita (RPE)" }).click();
    }
  },
  { name: "Settimana con sedute", url: () => `${A}/piano?settimana=2026-10-12` },
  { name: "Scheda, tutto aperto", url: () => `${A}/profilo`, prep: openAllSections },
  {
    // Un problema fermo si legge in cima, e si tocca per sistemarlo (ADR 0109).
    name: "Settimana con un problema da sistemare", url: () => `${A}/piano`,
    state: (s) => { (s.tables.athletes[0].data as { physiological_thresholds: { running: { zone_system: string } } }).physiological_thresholds.running.zone_system = "5-zone"; }
  },
  { name: "Riepilogo prima dell'invio", url: () => `${A}/piano?settimana=2026-10-12&dialogo=sincronizza` },
  { name: "Guida, come si fa un piano", url: () => `${A}/piano?guida=piano`, prep: async (p) => { await expect(p.getByRole("heading", { name: "Ogni lunedì, leggi il feedback" })).toBeAttached(); } },
  {
    // Atleta senza piano: «Genera il piano» e la guida, nella pagina e nel menu (ADR 0085).
    name: "Settimana senza piano", url: () => `${A}/piano`,
    state: (s) => { s.tables.workouts = []; s.tables.training_plans = []; s.tables.workout_sync = []; },
    prep: async (p) => { await expect(p.getByRole("heading", { name: "Nessun piano" })).toBeVisible(); await p.getByRole("button", { name: "Piano", exact: true }).click(); }
  },
  { name: "Conferma di eliminazione", url: () => `${A}/profilo?sezione=sec-gestione`, prep: async (p) => { await p.getByRole("button", { name: "Elimina l'atleta" }).click(); } },
  { name: "Accesso", url: () => "./", noSession: true },
  { name: "Accesso, password sbagliata", url: () => "./", noSession: true, prep: async (p) => { await p.getByLabel("Email").fill("nessuno@example.com"); await p.getByLabel("Password").fill("sbagliata"); await p.getByRole("button", { name: "Accedi" }).click(); await expect(p.getByRole("alert")).toBeVisible(); } },
  { name: "Scegli l'attività", url: (s) => `${A}/piano?settimana=2026-10-05&seduta=${idOf(s, "Soglia 3 × 10'")}`, state: lived, prep: async (p) => { await p.getByRole("button", { name: "Cambia attività" }).click(); await expect(p.getByRole("dialog").getByRole("button", { name: "Salva" })).toBeVisible(); } },
  { name: "Segna come svolta", url: (s) => `${A}/piano?settimana=2026-10-05&seduta=${idOf(s, "Bici con salite medie e finale in progressione")}`, state: lived, prep: async (p) => { await p.getByRole("button", { name: "Segna come svolta" }).click(); await p.getByRole("form", { name: /^Segna come svolta/ }).getByText("Tutti i livelli").click(); } },
  { name: "Squadra", url: () => "./#/", state: squad },
  { name: "Squadra, tutte le cose di un atleta", url: () => "./#/", state: squad, prep: async (p) => { await p.locator(".nx-more").first().click(); await expect(p.locator(".nx-pop:popover-open")).toBeVisible(); } },
  { name: "Squadra, spiegazione delle colonne", url: () => "./#/", state: squad, only: ".nx-pop.info", prep: async (p) => { await p.locator(".nx-info").click(); await expect(p.locator(".nx-pop:popover-open")).toBeVisible(); } },
  { name: "Squadra senza atleti", url: () => "./#/", state: (s) => { s.tables.athletes = []; } },
  { name: "Settimana, seduta con ripetute", url: (s) => `${A}/piano?settimana=2026-10-12&seduta=${idOf(s, "VO2max 5 × 4'")}` },
  { name: "Settimana vissuta", url: () => `${A}/piano?settimana=2026-10-05`, state: lived },
  { name: "Seduta svolta in parte", url: (s) => `${A}/piano?settimana=2026-10-05&seduta=${idOf(s, "Soglia 3 × 10'")}`, state: lived, prep: async (p) => { await p.getByText("Minuti in zona").click(); await p.getByText("Cronologia", { exact: true }).click(); } },
  { name: "Seduta da verificare", url: (s) => `${A}/piano?settimana=2026-10-05&seduta=${idOf(s, "Lungo collinare")}`, state: lived },
  { name: "Modifica della seduta", url: (s) => `${A}/piano?settimana=2026-10-12&seduta=${idOf(s, "VO2max 5 × 4'")}&modifica=1`, prep: async (p) => { await openAllSections(p); } },
  {
    name: "Modifica con errori", url: (s) => `${A}/piano?settimana=2026-10-12&seduta=${idOf(s, "VO2max 5 × 4'")}&modifica=1`,
    prep: async (p) => { await p.getByLabel("Durata", { exact: true }).fill(""); await p.getByLabel("Nome della seduta").fill(""); await expect(p.locator(".nx-wrong")).toHaveCount(2); }
  },
  { name: "Modifica della palestra", url: (s) => `${A}/piano?settimana=2026-10-05&seduta=${idOf(s, "Forza generale")}&modifica=1`, state: lived },
  {
    // Una scelta da fare, una seduta che non parte e il motivo aperto (ADR 0092).
    name: "Riepilogo con cose da decidere", url: () => `${A}/piano?settimana=2026-10-12&dialogo=sincronizza`,
    state: (s) => { s.remoteEvents.set(503, "cambiato"); s.tables.workouts.find((w) => w.title === "VO2max 5 × 4'")!.needs_review = "Supera i 60 minuti del martedì."; },
    prep: async (p) => { await expect(p.locator(".nx-decide")).toBeVisible(); await p.getByText("Non partono:").click(); }
  },
  { name: "Feedback della settimana, tutto aperto", url: () => `${A}/feedback`, state: season, monday: true, prep: async (p) => { await expect(p.locator(".nx-message textarea")).toBeVisible(); await openAllSections(p); } },
  { name: "Feedback, «Rigenera»", url: () => `${A}/feedback`, state: season, monday: true, prep: async (p) => { await p.getByRole("button", { name: "Rigenera" }).click(); await expect(p.getByRole("dialog")).toBeVisible(); } },
  {
    // Approvato, corretto dopo e con Claude che non ha risposto: tutti gli avvisi insieme.
    name: "Feedback approvato e corretto", url: () => `${A}/feedback`, monday: true,
    state: (s) => { season(s); Object.assign(s.tables.weekly_reviews[0], { status: "approved", revision: 2, approved_at: "2026-10-12T06:20:00Z", coach_text: "Ciao Giulia.", coach_text_at: "2026-10-12T06:25:00Z", error: "Claude non ha risposto." }); },
    prep: async (p) => { await expect(p.getByText("da ricopiare")).toBeVisible(); }
  },
  { name: "Feedback non riuscito", url: () => `${A}/feedback`, monday: true, state: (s) => { season(s); Object.assign(s.tables.weekly_reviews[0], { status: "generation_failed", output_text: null, error: "Claude non ha risposto." }); } },
  { name: "Percorso", url: () => `${A}/panoramica`, state: season, monday: true, prep: async (p) => { await p.locator(".nx-week-row:visible").first().click({ timeout: 1000 }).catch(() => {}); } },
  { name: "Storico", url: () => `${A}/panoramica?vista=storico`, state: season, monday: true, prep: openAllSections },
  { name: "Storico, una settimana con un filtro", url: () => `${A}/panoramica?vista=storico&esito=in-parte&settimana=2026-10-05`, state: season, monday: true, prep: openAllSections },
  { name: "Piano, scelte", url: REPLAN, state: plan, monday: true, prep: openAllSections },
  { name: "Piano, sedute da tenere", url: REPLAN, state: plan, monday: true, prep: async (p) => { await p.getByRole("button", { name: "Sedute", exact: true }).click(); const line = p.locator(".nx-plan-line").first(); if ((await line.getAttribute("aria-expanded")) !== "true") await line.click(); await p.locator(".nx-row.check").nth(1).click(); } },
  { name: "Piano, livello di uno sport", url: REPLAN, state: plan, monday: true, prep: async (p) => { await p.getByRole("button", { name: /^Corsa, minuti, sedute/ }).click(); await expect(p.getByRole("dialog")).toBeVisible(); } },
  { name: "Piano, una cella da fissare", url: REPLAN, state: plan, monday: true, prep: async (p) => { await p.getByRole("button", { name: /^Corsa, settimana del 26 ott/ }).click(); await expect(p.getByRole("dialog")).toBeVisible(); } },
  { name: "Piano, da generare", url: () => `${A}/piano?dialogo=genera`, monday: true, state: (s) => { plan(s); Object.assign(s.tables, { workouts: [], training_plans: [], workout_sync: [] }); } },
  { name: "Piano, da proseguire", url: () => `${A}/piano?dialogo=prosegui`, state: plan, monday: true, prep: openAllSections },
  { name: "Piano, in preparazione", url: REPLAN, monday: true, state: (s) => { plan(s); s.claudeGate = new Promise(() => {}); }, prep: async (p) => { await p.getByRole("button", { name: "Genera la proposta" }).click(); await expect(p.getByRole("heading", { name: "In preparazione" })).toBeVisible(); } },
  { name: "Piano, Claude non risponde", url: REPLAN, monday: true, state: (s) => { plan(s); s.claudeError = "overloaded"; }, prep: async (p) => { await p.getByRole("button", { name: "Genera la proposta" }).click(); await expect(p.getByRole("alert")).toBeVisible(); } },
  { name: "Piano, Claude a mano", url: REPLAN, state: plan, monday: true, prep: async (p) => { await openAllSections(p); await p.getByRole("button", { name: "Usa Claude a mano" }).click(); await expect(p.getByRole("dialog")).toBeVisible(); } },
  { name: "Piano, proposta", url: REPLAN, state: plan, monday: true, prep: propose },
  { name: "Piano, una seduta della proposta", url: REPLAN, state: plan, monday: true, prep: async (p) => { await propose(p); await p.locator(".nx-plan-weeks .nx-row").nth(1).click(); await expect(p.locator(".nx-session h2")).toContainText("VO2max"); } },
  { name: "Piano, minuti di una settimana", url: REPLAN, state: plan, monday: true, prep: async (p) => { await propose(p); await p.getByRole("button", { name: "Cambia i minuti della settimana" }).click(); await expect(p.locator(".nx-session .nx-levels")).toBeVisible(); } },
  { name: "Piano, scartare", url: REPLAN, state: plan, monday: true, prep: async (p) => { await propose(p); await p.getByRole("button", { name: "Scarta" }).click(); await expect(p.getByRole("dialog")).toBeVisible(); } },
  { name: "Piano, riepilogo prima dell'invio", url: REPLAN, state: plan, monday: true, prep: async (p) => { await propose(p); await p.getByRole("button", { name: "Applica e invia" }).click(); await expect(p.getByRole("button", { name: "Conferma e invia" })).toBeVisible(); } },
  {
    name: "Piano, solo la qualità", url: REPLAN, monday: true,
    state: (s) => { plan(s); s.claudeResponse = QUALITY_RESPONSE; },
    prep: async (p) => { await p.getByRole("radio", { name: "Solo la qualità" }).check({ force: true }); await p.getByRole("button", { name: "Genera la proposta" }).click(); await expect(p.getByRole("heading", { name: "Modifiche", exact: true })).toBeVisible(); }
  },
  {
    // Esito con un invio non riuscito.
    name: "Piano, esito dell'invio", url: REPLAN, monday: true,
    state: (s) => { plan(s); s.claudeResponse = QUALITY_RESPONSE; s.failOnceIds.add(String(s.tables.workouts.find((w) => w.planned_date === "2026-10-20")!.id)); },
    prep: async (p) => { await p.getByRole("radio", { name: "Solo la qualità" }).check({ force: true }); await p.getByRole("button", { name: "Genera la proposta" }).click(); await p.getByRole("button", { name: "Applica e invia" }).click(); await p.getByRole("button", { name: "Conferma e invia" }).click(); await expect(p.getByText("l'invio non è completo")).toBeVisible(); }
  },
  // Scheda, nuovo atleta e Impostazioni (ADR 0095): una parte alla volta, con gli errori.
  ...["soglia-running", "gara-1", "gara-0", "giorni", "obiettivo", "sapere", "discipline", "metodologia", "intervals", "gestione"].map((part) => ({ name: `Scheda, ${part}`, url: () => `${A}/profilo?parte=${part}`, state: season, monday: true, prep: openAllSections })),
  { name: "Scheda, due settimane tipo", url: () => `${A}/profilo?parte=giorni`, state: alternating, monday: true, prep: async (p) => { await p.getByRole("radio", { name: "Pomeridianissimamenteeee" }).check({ force: true }); } },
  { name: "Piano, due settimane tipo", url: REPLAN, state: alternating, monday: true, prep: async (p) => { await expect(p.getByRole("group", { name: /^Settimana tipo/ })).toBeVisible(); } },
  { name: "Proposta, due settimane tipo", url: REPLAN, state: alternating, monday: true, prep: propose },
  { name: "Scheda, come funziona", url: () => `${A}/profilo?parte=giorni`, prep: async (p) => { await p.getByRole("button", { name: "Come funziona" }).click(); await expect(p.locator(".nx-how")).toBeVisible(); } },
  { name: "Scheda, metodologia solo sua", url: () => `${A}/profilo?parte=metodologia`, prep: async (p) => { await p.getByRole("switch", { name: "Come per tutti" }).uncheck(); await expect(p.getByLabel("Calo nello scarico")).toBeVisible(); } },
  { name: "Scheda, da leggere", url: () => `${A}/profilo`, state: season, monday: true },
  { name: "Scheda, rilevazione sbagliata", url: () => `${A}/profilo?parte=soglia-running`, prep: async (p) => { await p.getByRole("button", { name: "Nuova rilevazione" }).click(); await p.getByLabel("Passo di soglia").fill("405"); await p.getByRole("button", { name: "Salva", exact: true }).click(); await openAllSections(p); await expect(p.locator('[aria-invalid="true"]')).toBeVisible(); } },
  { name: "Nuovo atleta, quanto vale", url: () => "./#/atleta/nuovo", prep: async (p) => { await newAthlete(p, 1); } },
  { name: "Nuovo atleta, per che cosa", url: () => "./#/atleta/nuovo", prep: async (p) => { await newAthlete(p, 2); await p.getByRole("radio", { name: "Sì" }).check({ force: true }); } },
  { name: "Nuovo atleta, quando", url: () => "./#/atleta/nuovo", prep: async (p) => { await newAthlete(p, 3); } },
  ...["feedback", "notifiche", "privacy", "metodologia", "minuti", "conti", "zone", "guida", "versione", "password"].map((part) => ({ name: `Impostazioni, ${part}`, url: () => `./#/impostazioni?parte=${part}`, prep: openAllSections })),
  { name: "Impostazioni, valori cambiati e sbagliati", url: () => "./#/impostazioni?parte=minuti", prep: async (p) => { await p.getByLabel("Calo nel tapering").fill("50"); await p.getByLabel("Corsa, minimo").fill("900"); await expect(p.locator('[aria-invalid="true"]').first()).toBeVisible(); } },
  // Accesso degli atleti (ADR 0101): la parte del coach, l'invito, l'informativa e i dati dell'atleta.
  { name: "Scheda, accesso da invitare", url: () => `${A}/profilo?parte=accesso`, state: (s) => { entry()(s); (s.tables.athletes[0].data as { identity: Record<string, unknown> }).identity.birth_year = 2010; } },
  { name: "Scheda, accesso con il messaggio", url: () => `${A}/profilo?parte=accesso`, state: entry(), prep: async (p) => { await p.getByRole("button", { name: "Copia l'invito" }).click(); await expect(p.getByLabel("Messaggio da mandare")).toBeVisible(); } },
  { name: "Scheda, accesso aperto", url: () => `${A}/profilo?parte=accesso`, state: entry({ ...INSIDE, email: "giulia.vecchia.casella@example.com" }) },
  { name: "Scheda, consenso ritirato", url: () => `${A}/profilo?parte=accesso`, state: entry({ ...INSIDE, consent_at: null, consent_withdrawn_at: "2026-10-09T08:00:00Z" }) },
  { name: "Invito", url: () => `./#/invito/${"t".repeat(43)}`, state: entry({}, "signed-out"), prep: async (p) => { await p.getByRole("button", { name: "Continua" }).click(); await expect(p.getByText("Almeno 8 caratteri.")).toBeVisible(); } },
  { name: "Invito scaduto", url: () => `./#/invito/${"x".repeat(43)}`, state: entry({}, "signed-out") },
  { name: "Invito aperto dal coach", url: () => `./#/invito/${"t".repeat(43)}`, state: entry() },
  { name: "Atleta, che cosa vede il coach", url: () => "./#/", state: entry({ ...INSIDE, consent_at: null }, ME), prep: async (p) => { await p.getByRole("button", { name: "Accetto", exact: true }).click(); } },
  // Le pagine dell'atleta (ADR 0102).
  ...([["oggi", "", "VO2max 5 × 4'"], ["settimana", "settimana", "Lungo collinare"], ["gara", "gara", "Ironman 70.3"], ["messaggi", "messaggi", "hai completato 8 sedute"]] as const).flatMap(([name, path, text]) => [
    { name: `Atleta, ${name}`, url: () => `./#/${path}`, state: ownState, prep: async (p: Page) => { await expect(p.getByText(text).first()).toBeVisible(); } },
    { name: `Atleta, ${name} senza niente`, url: () => `./#/${path}`, state: ownEmpty, prep: async (p: Page) => { await expect(p.locator(".nx-own-page")).toBeVisible(); } }
  ]),
  { name: "Atleta, una seduta della settimana", url: () => "./#/settimana", state: ownState, prep: async (p) => { await p.getByRole("link", { name: /Soglia 3 × 10'/ }).click(); await expect(p.getByText("3 volte")).toBeVisible(); } },
  { name: "Atleta, settimana prossima", url: () => "./#/settimana?settimana=2026-10-12", state: ownState, prep: async (p) => { await expect(p.getByText("Corsa media").first()).toBeVisible(); } },
  { name: "Atleta, va meglio, segnalazione e risposta", url: () => "./#/", state: said, prep: async (p) => { await expect(p.getByText("Va meglio?")).toBeVisible(); await expect(p.getByRole("button", { name: "Ho visto" })).toBeVisible(); } },
  { name: "Atleta, sta male con gli errori", url: () => "./#/", state: ownState, prep: async (p) => { await p.getByRole("button", { name: "Male" }).click(); await p.getByRole("button", { name: "Invia al coach" }).click(); await expect(p.getByText("Scegli sì o no.")).toBeVisible(); } },
  { name: "Atleta, non riesco per più giorni", url: () => "./#/", state: ownState, prep: async (p) => { await p.getByRole("button", { name: "Non riesco" }).click(); await p.getByLabel("Più giorni").check({ force: true }); await expect(p.getByLabel("Fino al")).toBeVisible(); } },
  { name: "Atleta, l'ho fatta senza orologio", url: () => "./#/", state: ownState, prep: async (p) => { await p.getByRole("button", { name: "L'ho fatta" }).click(); await p.getByLabel("L'ho fatta senza orologio").check({ force: true }); await p.getByRole("button", { name: "Invia al coach" }).click(); await expect(p.getByText("Scegli un numero da 1 a 10.")).toBeVisible(); } },
  // «I tuoi dati», le proposte e il carico (ADR 0104).
  { name: "Atleta, i tuoi dati con le richieste", url: () => "./#/tu", state: ownCardState, prep: async (p) => { await expect(p.getByText("Hai chiesto di toglierla")).toBeVisible(); await openAllSections(p); } },
  { name: "Atleta, è tutto giusto", url: () => "./#/tu?controllo=1", state: ownState, prep: async (p) => { await expect(p.getByRole("heading", { name: "È tutto giusto?" })).toBeVisible(); } },
  { name: "Atleta, le risposte del coach", url: () => "./#/", state: answered, prep: async (p) => { await expect(p.getByText("I tuoi giorni sono aggiornati.")).toBeVisible(); await p.locator(".nx-own-load summary").click(); } },
  { name: "Atleta, cambia il nome", url: () => "./#/tu", state: ownCardState, prep: openAsk("Nome", async (p) => { await p.getByRole("dialog").getByLabel("Nome", { exact: true }).fill(""); await p.getByRole("dialog").getByRole("button", { name: "Salva" }).click(); }) },
  { name: "Atleta, età e sesso", url: () => "./#/tu", state: ownCardState, prep: openAsk("Età e sesso") },
  { name: "Atleta, chiedi altri giorni", url: () => "./#/tu", state: ownCardState, prep: openAsk("Giorni") },
  { name: "Atleta, da sapere", url: () => "./#/tu", state: ownCardState, prep: openAsk("Da sapere") },
  { name: "Atleta, gara nuova con gli errori", url: () => "./#/tu", state: ownCardState, prep: openAsk("Aggiungi una gara", async (p) => { await p.getByRole("button", { name: "Invia al coach" }).click(); await expect(p.getByText("Serve il nome.")).toBeVisible(); }) },
  ...([["giorni", "giorni"], ["da sapere", "sapere"], ["gara cambiata", `proposta-${ASKED.race}`], ["gara da togliere", `proposta-${ASKED.gone}`], ["gara nuova", `proposta-${ASKED.added}`]] as const).map(([name, part]) => (
    { name: `Scheda, l'atleta chiede: ${name}`, url: () => `${A}/profilo?parte=${part}`, state: asking, prep: async (p: Page) => { await expect(p.getByRole("group", { name: "Richiesta dell'atleta" })).toBeVisible(); } })),
  // Le segnalazioni, dal coach (ADR 0103).
  { name: "Squadra, chi non riesce", url: () => "./#/", state: told, prep: async (p) => { await expect(p.locator(".nx-first", { hasText: "Non riesce" })).toBeVisible(); } },
  { name: "Seduta, rispondi all'atleta", url: () => `${A}/piano?settimana=2026-10-05&seduta=${RUN}`, state: told, prep: async (p) => { await expect(p.getByRole("region", { name: "Rispondi a Giulia" })).toBeVisible(); } },
  { name: "Settimana, non riesce", url: () => `${A}/piano?settimana=2026-10-05`, state: told, prep: async (p) => { await expect(p.getByText("non riesce", { exact: true }).first()).toBeVisible(); } },
  { name: "Settimana, malattia senza sedute", url: () => `${A}/piano?settimana=2026-10-05`, state: ill, prep: async (p) => { await expect(p.getByRole("button", { name: "Segna come letta" })).toBeVisible(); } },
  { name: "Atleta, i tuoi dati", url: () => "./#/tu", state: entry(INSIDE, ME), prep: async (p) => { await expect(p.getByText("Giulia Ferri")).toBeVisible(); } },
  { name: "Atleta, tutto aperto", url: () => "./#/tu", state: entry(INSIDE, ME), prep: async (p) => { await expect(p.getByText("Giulia Ferri")).toBeVisible(); await openAllSections(p); } },
  // Gare sul calendario, orologio e vasca (ADR 0099).
  { name: "Scheda, gare sul suo calendario", url: () => `${A}/profilo?parte=calendario`, state: races, prep: async (p) => { await expect(p.getByText(/È la stessa di/)).toBeVisible(); } },
  {
    name: "Scheda, gare spostate e tolte dall'atleta", url: () => `${A}/profilo?parte=calendario`,
    state: (s) => {
      races(s);
      const rows = s.tables.race_events as Record<string, unknown>[];
      const at = (id: string) => rows.find((r) => r.race_id === id)!;
      s.tables.athlete_checks[0].races_found = [
        { id: at("g2").remote_event_id, name: "Maratona dei Colli", date: "2026-12-06", priority: "A", discipline: "running", distance: "", race: "g2" },
        { id: 79, name: "Dieci chilometri della città vecchia", date: "2026-10-16", priority: "B", discipline: "running", distance: "", race: "g1", gone: true }
      ];
      rows.push({ ...at("g2"), race_id: "g1", name: "Dieci chilometri della città vecchia", race_date: "2026-10-16", remote_event_id: 79 });
    },
    prep: async (p) => { await expect(p.getByText("Non c'è più sul suo calendario.")).toBeVisible(); await expect(p.getByText("Sul suo calendario ha cambiato giorno.")).toBeVisible(); }
  },
  { name: "Scheda, gara da inviare e orologio spento", url: () => `${A}/profilo?parte=gara-0`, state: races, prep: async (p) => { await expect(p.getByText("Non è ancora sul suo calendario.")).toBeVisible(); } },
  { name: "Scheda, orologio spento", url: () => `${A}/profilo?parte=intervals`, state: races, prep: async (p) => { await expect(p.getByText(/L'invio lo accende l'atleta/)).toBeVisible(); } },
  { name: "Scheda, vasca", url: () => `${A}/profilo?parte=soglia-swimming`, state: races, prep: async (p) => { await expect(p.getByText("Tutte e due", { exact: true })).toBeVisible(); } },
  { name: "Gara da mandare, con le sedute vicine", url: () => `${A}/profilo?dialogo=gara&gara=g1`, state: races, prep: async (p) => { await expect(p.getByRole("dialog").getByText("Quel giorno e il giorno prima")).toBeVisible(); } },
  { name: "Gare spostate e da togliere", url: () => `${A}/profilo?dialogo=gara&gara=g2,g3`, state: races, prep: async (p) => { await expect(p.getByRole("dialog").getByText("tolta")).toBeVisible(); } },
  { name: "Riepilogo con una gara e l'orologio spento", url: () => `${A}/piano?settimana=2026-10-12&dialogo=sincronizza`, state: races, prep: async (p) => { await expect(p.getByRole("dialog").getByText("Invio all'orologio spento")).toBeVisible(); } },
  { name: "Menu degli atleti", url: () => `${A}/panoramica`, state: squad, prep: async (p) => { await p.locator(".nx-person-button").click(); await expect(p.locator(".nx-pop:popover-open")).toBeVisible(); } },
];
