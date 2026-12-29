// Schermate dell'app da controllare una per una: accessibilità (a11y.spec.ts) e larghezze (widths.spec.ts).
import { expect, type Page } from "@playwright/test";
import { openPeriod } from "./helpers";
import { ATHLETE_ID, type MockState } from "./mockBackend";

export type Screen = { name: string; url: (s: MockState) => string; prep?: (page: Page) => Promise<void>; state?: (s: MockState) => void; noSession?: boolean };

const openAllSections = async (page: Page) => {
  await page.evaluate(() => {
    document.querySelectorAll<HTMLButtonElement>(".section-toggle[aria-expanded=false]").forEach((b) => b.click());
    document.querySelectorAll("details").forEach((d) => (d.open = true));
  });
};
const A = `./#/atleta/${ATHLETE_ID}`;
const idOf = (s: MockState, title: string) => String(s.tables.workouts.find((w) => w.title === title)!.id);

export const SCREENS: Screen[] = [
  { name: "Da fare", url: () => "./#/" },
  { name: "Impostazioni, tutto aperto", url: () => "./#/impostazioni", prep: openAllSections },
  { name: "Nuovo atleta", url: () => "./#/atleta/nuovo", prep: openAllSections },
  {
    // Con i valori del carico: grafico e legenda.
    name: "Panoramica con il carico", url: () => `${A}/panoramica`, prep: openAllSections,
    state: (s) => {
      (s.tables.athletes[0].data as { training_status: { load_metrics_log: unknown[] } }).training_status.load_metrics_log =
        Array.from({ length: 14 }, (_, i) => ({
          date: new Date(Date.UTC(2026, 8, 27 + i)).toISOString().slice(0, 10), ctl: 40 + i, atl: 45 - i, tsb: i - 5, workouts_count: i % 3
        }));
    }
  },
  // Tab Feedback (ADR 0046): andamento, sintesi con i widget, messaggio e tutti i dettagli aperti.
  { name: "Feedback da approvare, dettagli aperti", url: () => `${A}/feedback`, prep: openAllSections },
  { name: "Piano, settimana con sedute", url: () => `${A}/piano?settimana=2026-10-12` },
  { name: "Piano, storico", url: () => `${A}/piano?settimana=2026-10-12`, prep: async (p) => { await p.getByRole("button", { name: "Storico" }).click(); } },
  { name: "Profilo, tutto aperto", url: () => `${A}/profilo`, prep: openAllSections },
  {
    name: "Anomalie", url: () => `${A}/anomalie`,
    state: (s) => { (s.tables.athletes[0].data as { physiological_thresholds: { running: { zone_system: string } } }).physiological_thresholds.running.zone_system = "5-zone"; }
  },
  { name: "Pannello della seduta", url: (s) => `${A}/piano?seduta=${idOf(s, "VO2max 5 × 4'")}` },
  {
    // Ore delle ultime settimane, fasi e scelta del ciclo (ADR 0070).
    name: "Prosegui il piano", url: () => `${A}/piano?dialogo=prosegui`,
    state: (s) => { s.tables.training_plans[0].weeks_meta = [{ week_start: "2026-11-02", label: "Carico 3", is_deload: false, cycle_week: 3 }]; },
    prep: async (p) => { await openPeriod(p.getByRole("dialog")); await expect(p.getByRole("button", { name: "Riparti da carico 1" })).toBeVisible(); }
  },
  {
    // Tabella dei minuti compilata dal piano, con quattro discipline e una cella cambiata (ADR 0077).
    name: "Ripianifica", url: () => `${A}/piano?dialogo=ripianifica`,
    state: (s) => {
      (s.tables.athletes[0].data as { disciplines: { sport: string; level: string }[] }).disciplines.push({ sport: "swimming", level: "intermedio" }, { sport: "strength", level: "intermedio" });
      const [first] = s.tables.workouts;
      s.tables.workouts.push({ ...first, id: "nuoto", planned_date: "2026-10-14", discipline: "swimming", title: "Nuoto" }, { ...first, id: "forza", planned_date: "2026-10-16", discipline: "strength", title: "Forza", structure: null, duration_min: 50, primary_target: "none" });
    },
    prep: async (p) => { await openPeriod(p.getByRole("dialog")); await expect(p.locator(".minutes-table input").first()).toBeAttached(); }
  },
  { name: "Sincronizza settimana", url: () => `${A}/piano?settimana=2026-10-12&dialogo=sincronizza` },
  { name: "Guida", url: () => `${A}/profilo?guida=profilo-soglie` },
  { name: "Conferma di eliminazione", url: () => `${A}/profilo?sezione=sec-gestione`, prep: async (p) => { await p.getByRole("button", { name: "Elimina scheda" }).click(); } },
  { name: "Accesso", url: () => "./", noSession: true }
];
