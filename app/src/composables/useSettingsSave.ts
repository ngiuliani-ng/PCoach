// Salvataggio delle Impostazioni con l'avviso sui modelli di zone (audit UX-41): cambiarli cambia watt, passi e durata
// stimata delle sedute di tutti gli atleti, quindi si chiede prima. Nella nuova interfaccia l'avviso dice quanti atleti e
// quante sedute, e con la conferma si aggiorna anche Intervals.icu (ADR 0096). Usato dal pulsante «Salva» delle Impostazioni
// e dall'uscita dalla pagina.
import { icuDiffs } from "@shared/workouts/icuDiff.ts";
import { fullName, todayISO } from "../constants";
import { zoneImpact, type ZoneImpact } from "../domain/zoneSettings";
import { readZones, writeToIntervals } from "../services/intervalsSync";
import { useAthletesStore } from "../stores/athletes";
import { useSettingsStore } from "../stores/settings";
import { useTodoStore } from "../stores/todo";
import { choiceDialog, confirmDialog } from "./useConfirmDialog";
import { nextUi } from "./useNextUi";
import { showToast } from "./useToast";

const many = (n: number, one: string, more: string) => (n === 1 ? one : `${n} ${more}`);
const hasKey = (id: string) => !!useAthletesStore().athletes[id]?.integrations?.intervals_icu_api_key?.trim();

/** Porta i valori nuovi su Intervals.icu, un atleta alla volta. Il testo da aggiungere al messaggio. */
async function writeAll(impact: ZoneImpact[]): Promise<string> {
  const { athletes } = useAthletesStore();
  const models = useSettingsStore().savedZoneModels;
  const failed: string[] = [];
  let done = 0;
  for (const { athleteId, values } of impact) {
    const read = await readZones(athleteId);
    const diffs = read.ok ? icuDiffs(athletes[athleteId], read.data.settings, models).filter((d) => d.pcoach !== null && !(d.value === "indoor" && d.intervals === null)) : [];
    const todo = diffs.filter((d) => values.some((v) => v.discipline === d.discipline && v.value === d.value));
    // Con un numero di zone diverso i limiti nuovi non si possono scrivere da soli; quelli in battiti nemmeno con un'altra FC di soglia.
    const first = { zones: "bounds", hr_zones: "hr_bounds", lthr: "hr_bounds" } as Partial<Record<string, string>>;
    const other = diffs.some((d) => values.some((v) => v.discipline === d.discipline && v.value === first[d.value]));
    if (!read.ok || other || todo.some((d) => d.locked) || (todo.length && await writeToIntervals(athleteId, todo))) failed.push(fullName(athletes[athleteId]?.identity) || "un atleta");
    else if (todo.length) done++;
  }
  void useTodoStore().refresh();
  return [done ? `Intervals.icu aggiornato per ${many(done, "un atleta", "atleti")}.` : "", failed.length ? `Non aggiornato per ${failed.join(", ")}: aprine la Scheda.` : ""].filter(Boolean).join(" ");
}

export async function saveSettings(): Promise<{ ok: boolean; message: string; cancelled?: boolean }> {
  const settings = useSettingsStore();
  // Prima la validazione: non si chiede di confermare un salvataggio che verrebbe rifiutato (audit A-14).
  if (settings.validationError) return settings.save();
  const no = { ok: false, message: "", cancelled: true };
  if (JSON.stringify(settings.settings.zone_models) === JSON.stringify(settings.savedZoneModels)) return settings.save();
  if (!nextUi.value) {
    const ok = await confirmDialog(
      "Hai cambiato i modelli di zone. Valgono per tutti gli atleti: cambiano la durata stimata degli step a distanza (totali, durata massima del giorno, feedback) e i limiti che PCoach scrive su Intervals.icu. Salvare?",
      { confirmLabel: "Salva i modelli", cancelLabel: "Non salvare", tone: "primary" }
    );
    return ok ? settings.save() : no;
  }
  const store = useAthletesStore();
  const todo = useTodoStore();
  if (!todo.loaded) await todo.refresh();
  const impact = zoneImpact(settings.savedZoneModels, settings.settings.zone_models, Object.entries(store.athletes).map(([id, profile]) => ({ id, profile })), todo.workouts, todayISO());
  if (!impact.length) return settings.save();
  const keyed = impact.filter((x) => hasKey(x.athleteId));
  const sessions = impact.reduce((t, x) => t + x.sessions, 0);
  const who = many(impact.length, "un atleta", "atleti");
  const onlyIndoor = impact.every((x) => x.values.every((v) => v.value === "indoor"));
  const values = impact.flatMap((x) => x.values);
  const what = values.every((v) => v.value === "hr_bounds") ? "altri battiti" : values.some((v) => v.value === "hr_bounds") ? "altri watt, passi o battiti" : "altri watt o passi";
  const text = onlyIndoor ? `Cambia l'FTP sui rulli di ${who}: le sedute in piano restano come sono.`
    : `Cambia per ${who}: ${sessions ? `${many(sessions, "una seduta", "sedute")} da oggi in poi ${sessions === 1 ? "prende" : "prendono"} ${what}` : `nessuna seduta da oggi in poi prende ${what}`}.`;
  const answer = await choiceDialog(
    keyed.length && !onlyIndoor ? `${text} Se non aggiorni anche Intervals.icu, le sedute che usano quei valori non partono.` : text,
    keyed.length ? [{ value: "both", label: "Salva e aggiorna Intervals.icu", tone: "primary" }, { value: "only", label: "Salva solo in PCoach", tone: "secondary" }] : [{ value: "only", label: "Salva", tone: "primary" }],
    "Non salvare"
  );
  if (!answer) return no;
  const out = await settings.save();
  if (!out.ok || answer !== "both") return out;
  showToast("Impostazioni salvate. Aggiorno Intervals.icu…");
  return { ok: true, message: `${out.message} ${await writeAll(keyed)}` };
}
