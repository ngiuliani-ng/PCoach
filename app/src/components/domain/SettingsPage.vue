<script setup lang="ts">
// Impostazioni nella nuova interfaccia (ADR 0095): a sinistra si legge com'e' impostato PCoach, a destra si cambia una parte
// sola, aperta dall'indirizzo (?parte=). Un valore diverso da quello di partenza lo dice sotto, e si rimette.
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { ChevronLeft, LogOut } from "lucide-vue-next";
import { SUPPORTED_MODELS } from "@shared/claude/models.ts";
import { DEFAULT_FEEDBACK_PARAMS, validateFeedbackParams, type FeedbackParams } from "@shared/feedback/params.ts";
import { isValidTimeZone } from "@shared/feedback/period.ts";
import { domainsText, intensityBands } from "@shared/workouts/intensity.ts";
import { DEFAULT_METHODOLOGY, METHODOLOGY_KEYS, validateMethodology, type Methodology } from "@shared/workouts/methodology.ts";
import { boundsError, defaultZoneModels, presetsFor, sweetSpotError, ZONE_MODEL_INFO, ZONE_MODEL_KEYS, zoneModelsErrors, type ZoneModelKey } from "@shared/workouts/zoneModels.ts";
import type { ZoneCount } from "@shared/workouts/zones.ts";
import { indoorPctError } from "@shared/workouts/thresholds.ts";
import { DEFAULT_PLAN_PREFERENCES, formatDate, INTENSITY_OPTIONS } from "../../constants";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { afterLeaving } from "../../composables/useLeaving";
import { nextUi, setNextUi } from "../../composables/useNextUi";
import { usePhone } from "../../composables/usePhone";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { saveSettings } from "../../composables/useSettingsSave";
import { disablePush, enablePush, pushBusy, pushState, readPush, testPush } from "../../composables/usePush";
import { signOut } from "../../composables/useSignOut";
import { showResultToast } from "../../composables/useToast";
import { DEFAULT_LOAD_RULES, LOAD_RULE_KEYS, validateLoadRules, type LoadRules } from "../../domain/loadRules";
import { hoursText } from "../../domain/sessionText";
import type { GuideKey } from "../../help/guide";
import { supabaseUrl } from "../../services/supabase";
import { useAuthStore } from "../../stores/auth";
import { useSettingsStore } from "../../stores/settings";
import { APP_BUILD_DATE, APP_COMMIT, APP_ENVIRONMENT, APP_VERSION } from "../../version";
import PrivacyText from "../athlete/PrivacyText.vue";
import FactRow from "../ui/FactRow.vue";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";
import LoadError from "../ui/LoadError.vue";
import PasswordField from "../ui/PasswordField.vue";
import PasswordForm from "../ui/PasswordForm.vue";
import SaveStatus from "../ui/SaveStatus.vue";
import MethodologyFields from "./MethodologyFields.vue";
import PartGuide from "./PartGuide.vue";
import PlanGuide from "./PlanGuide.vue";
import ZoneScale from "./ZoneScale.vue";

const settings = useSettingsStore();
const email = useAuthStore().session?.user.email ?? "";
const route = useRoute();
const phone = usePhone();
const s = computed(() => settings.settings);
const before = computed(() => JSON.parse(settings.baseline || "{}") as Partial<typeof settings.settings>);

// ---------- Parti ----------
const TITLES = { claude: "Claude", feedback: "Feedback", metodologia: "Metodologia", notifiche: "Notifiche", privacy: "Privacy", minuti: "Minuti e carico", conti: "Svolta o no", zone: "Zone e rulli", guida: "Come si fa un piano", versione: "Versione", password: "La tua password" } as const;
type Part = keyof typeof TITLES;
const SECTIONS: Record<string, Part> = { "imp-claude": "claude", "imp-feedback": "feedback", "imp-minuti": "minuti", "imp-classificazione": "conti", "imp-modelli": "zone", "imp-info": "versione", "imp-password": "password" };
const layer = useQueryLayer("parte", ["sezione"]);
const asked = computed<Part | null>(() => { const x = layer.value.value ?? SECTIONS[String(route.query.sezione)]; return x && x in TITLES ? (x as Part) : null; });
/** Si leggono anche senza le Impostazioni. */
const FREE = new Set<Part>(["guida", "versione", "notifiche", "password"]);
/** Sul computer una parte e' sempre aperta: quella da correggere, altrimenti Claude. Scelta all'arrivo, poi sta ferma. */
const first = ref<Part>("claude");
const part = computed<Part | null>(() => { const x = asked.value ?? (phone.value ? null : first.value); return x && (settings.loaded || FREE.has(x)) ? x : null; });
const heading = ref<HTMLElement | null>(null);
watch(part, async (now) => { if (!now || !asked.value) return; await nextTick(); if (phone.value) window.scrollTo({ top: 0 }); heading.value?.focus({ preventScroll: true }); });
watch(part, async (now, was) => { if (now || !was || !phone.value) return; await nextTick(); document.querySelector<HTMLElement>(`.nx-week-list [data-part="${was}"]`)?.focus({ preventScroll: true }); });
const open = (p: string) => { if (asked.value !== p) layer.open(p); };
const GUIDE: Partial<Record<Part, GuideKey[]>> = { claude: ["impostazioni-claude"], feedback: ["impostazioni-feedback"], metodologia: ["profilo-metodologia"], minuti: ["impostazioni-minuti"], conti: ["impostazioni-classificazione"], zone: ["impostazioni-modelli"] };

// ---------- Che cosa e' diverso dai valori di partenza ----------
const LOAD: { title: string; info: string; fields: [keyof LoadRules, string, string][] }[] = [
  { title: "Attorno a una gara", info: "Rispetto all'ultima settimana di carico, lungo compreso; nella settimana di una gara A i minuti della gara non contano. Se una gara ha il suo tapering, vale quello.", fields: [["taper_pct", "Calo nel tapering", "%"], ["race_pct", "Calo nella settimana di gara A", "%"]] },
  { title: "Settimane leggere e rientro", info: "La settimana ridotta vale dopo una gara A, all'inizio di un rientro e quando premi «Riduci la settimana».", fields: [["light_pct", "Calo della settimana ridotta", "%"], ["comeback_growth_pct", "Crescita massima nel rientro", "%"]] },
  { title: "Riscaldamento della qualità", info: "Prima delle ripetute. Se Claude ne scrive meno, PCoach lo allunga; se servono minuti, può arrivare fino al massimo.", fields: [["warmup_min_running", "Corsa, minimo", "min"], ["warmup_max_running", "Corsa, massimo", "min"], ["warmup_min_cycling", "Bici, minimo", "min"], ["warmup_max_cycling", "Bici, massimo", "min"]] }
];
type ParamField = [keyof FeedbackParams, string, string];
const COUNTS: { title: string; info: string; fields: ParamField[] }[] = [
  { title: "Svolta o in parte", info: "Quanto è durata rispetto al previsto.", fields: [["partial_min_pct", "In parte da", "%"], ["completed_min_pct", "Svolta da", "%"], ["completed_max_pct", "Svolta fino a", "%"]] },
  { title: "Qualità e sedute facili", info: "Una seduta intensa è riuscita se i minuti in zona arrivano a «Svolta da». È troppa se superano insieme la percentuale e i minuti in più. Le ripetute di corsa, e in bici con la potenza, si giudicano sulla media di ognuna.\nUna facile è riuscita se l'RPE non supera quello scelto.", fields: [["quality_max_pct", "Qualità riuscita fino a", "%"], ["quality_extra_min", "Troppa, oltre il previsto di", "min"], ["easy_rpe_max", "Facile fino a RPE", "su 10"]] },
  { title: "Scostamento della settimana", info: "Di quanto si allontana dal previsto il volume della settimana in uno sport.", fields: [["deviation_minor_pct", "Lieve da", "%"], ["deviation_notable_pct", "Rilevante da", "%"]] }
];
const DATA: ParamField[] = [["unknown_max_share_pct", "Sedute non valutabili, al massimo", "%"], ["min_rpe_coverage_pct", "Attività con RPE, almeno", "%"], ["min_wellness_days", "Giorni di benessere, almeno", "su 7"], ["min_distribution_minutes", "Minuti in zona, almeno", "min"]];
const PARAMS = Object.keys(DEFAULT_FEEDBACK_PARAMS) as (keyof FeedbackParams)[];
const standardModels = defaultZoneModels();
const model = (k: ZoneModelKey, n: ZoneCount) => s.value.zone_models[k][n]!;
const custom = computed(() => ({
  claude: s.value.plan_generation_prompt_template.trim() === DEFAULT_PLAN_PREFERENCES.trim() ? 0 : 1,
  metodologia: METHODOLOGY_KEYS.filter((k) => s.value.methodology[k] !== DEFAULT_METHODOLOGY[k]).length,
  minuti: LOAD_RULE_KEYS.filter((k) => s.value.load_rules[k] !== DEFAULT_LOAD_RULES[k]).length,
  conti: PARAMS.filter((k) => s.value.feedback_params[k] !== DEFAULT_FEEDBACK_PARAMS[k]).length,
  zone: ZONE_MODEL_KEYS.flatMap((k) => ZONE_MODEL_INFO[k].counts.filter((n) => model(k, n).bounds.join() !== standardModels[k][n]!.bounds.join())).length
    + (s.value.zone_models.sweet_spot.min !== standardModels.sweet_spot.min || s.value.zone_models.sweet_spot.max !== standardModels.sweet_spot.max ? 1 : 0)
    + (s.value.zone_models.indoor_pct !== standardModels.indoor_pct ? 1 : 0)
}));
const values = (n: number, one = "valore cambiato", many = "valori cambiati") => (n ? `${n} ${n === 1 ? one : many}` : "predefiniti");
const FIELD = { claude: "plan_generation_prompt_template", metodologia: "methodology", minuti: "load_rules", conti: "feedback_params", zone: "zone_models" } as const;
/** «Annulla» riporta a cio' che e' salvato: quello che si stava scrivendo andrebbe perso, e prima si chiede. */
async function reset(p: keyof typeof custom.value) {
  if (changed(FIELD[p]) && !(await confirmDialog("Qui hai modifiche non salvate: rimettendo i valori predefiniti si perdono.", { confirmLabel: "Rimetti i predefiniti", cancelLabel: "Resta" }))) return;
  if (p === "claude") s.value.plan_generation_prompt_template = DEFAULT_PLAN_PREFERENCES;
  else if (p === "metodologia") s.value.methodology = { ...DEFAULT_METHODOLOGY };
  else if (p === "minuti") s.value.load_rules = { ...DEFAULT_LOAD_RULES };
  else if (p === "conti") s.value.feedback_params = { ...DEFAULT_FEEDBACK_PARAMS };
  else s.value.zone_models = defaultZoneModels();
}
const changed = (...keys: (keyof typeof settings.settings)[]) => keys.some((k) => JSON.stringify(s.value[k]) !== JSON.stringify(before.value[k]));

// ---------- Errori ----------
const errors = computed(() => ({ metodologia: validateMethodology(s.value.methodology) as Record<string, string | undefined>, minuti: validateLoadRules(s.value.load_rules), conti: validateFeedbackParams(s.value.feedback_params) }));
const zoneValid = computed(() => isValidTimeZone(s.value.weekly_feedback_timezone));
const ssError = computed(() => sweetSpotError(s.value.zone_models.sweet_spot));
/** Nell'ordine dei controlli del salvataggio: la parte che si apre e' quella di cui parla il messaggio. */
const wrongParts = computed<Part[]>(() => {
  const any = (x: object) => Object.keys(x).length > 0;
  return ([["conti", any(errors.value.conti)], ["minuti", any(errors.value.minuti)], ["metodologia", any(errors.value.metodologia)], ["zone", any(zoneModelsErrors(s.value.zone_models))], ["feedback", !zoneValid.value]] as [Part, boolean][]).filter(([, bad]) => bad).map(([p]) => p);
});
watch(() => settings.loaded, (ok) => { if (ok) first.value = wrongParts.value[0] ?? "claude"; }, { immediate: true });
// Da qualunque «Salva», anche quello che chiede l'uscita dalla pagina: si apre la parte da correggere.
watch(() => settings.rejectedAttempts, () => afterLeaving(async () => {
  const wrong = wrongParts.value[0];
  if (!wrong) return;
  if (wrong === "zone") {
    const bad = ZONE_MODEL_KEYS.flatMap((k) => ZONE_MODEL_INFO[k].counts.map((n) => [k, n] as const)).find(([k, n]) => boundsError(k, n, model(k, n).bounds));
    [measure.value, count.value] = bad ?? ["cycling_power", count.value];
    editBounds.value = !!bad;
  }
  open(wrong);
  await nextTick();
  setTimeout(() => document.querySelector<HTMLElement>('.nx-week-side [aria-invalid="true"]')?.focus(), 60);
}));

// ---------- Claude e feedback ----------
const MODELS = SUPPORTED_MODELS.map((m) => [m.id, m.label] as const);
const HOURS = Array.from({ length: 24 }, (_, h) => [`${String(h).padStart(2, "0")}:00`, `${h}:00`] as const);
const known: string[] = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? ["Europe/Rome"];
const zones = computed(() => [...new Set([s.value.weekly_feedback_timezone, ...known])].map((z) => [z, z.replace(/_/g, " ")] as const));
const place = computed(() => { const z = s.value.weekly_feedback_timezone; return z === "Europe/Rome" ? "Roma" : z.split("/").pop()!.replace(/_/g, " "); });

// ---------- Svolta o no: la seduta da un'ora sulla linea del previsto ----------
const ruler = computed(() => {
  const c = s.value.feedback_params;
  const [a, b, d] = [c.partial_min_pct, c.completed_min_pct, c.completed_max_pct];
  if (![a, b, d].every((v) => typeof v === "number") || !(a < b && b < d)) return null;
  const end = Math.max(150, d * 1.2);
  const parts: [string, number, string][] = [["", a, ""], ["in parte", b - a, "half"], ["svolta", d - b, "done"], ["", end - d, ""]];
  return { parts: parts.map(([text, w, kind]) => ({ text, width: `${(w / end) * 100}%`, kind })), marks: [a, b, d].map((v) => ({ left: `${(v / end) * 100}%`, text: hoursText(Math.round(v * 0.6)) })) };
});

/** Un errore lo apre; correggendolo resta aperto, o il campo sparirebbe alla prima cifra giusta. */
const dataOpen = ref(false);
watch(() => DATA.some(([k]) => errors.value.conti[k]), (bad) => { if (bad) dataOpen.value = true; }, { immediate: true });

// ---------- Zone ----------
const MEASURES: [ZoneModelKey, string][] = [["cycling_power", "Potenza"], ["cycling_hr", "FC bici"], ["running_pace", "Corsa"], ["swimming_pace", "Nuoto"]];
const measure = ref<ZoneModelKey>("cycling_power");
const count = ref<ZoneCount>(7);
const editBounds = ref(false);
const n = computed<ZoneCount>(() => (ZONE_MODEL_INFO[measure.value].counts.includes(count.value) ? count.value : 7));
const zoneModel = computed(() => model(measure.value, n.value));
const presets = computed<[string, string][]>(() => [...presetsFor(measure.value, n.value).map((p) => [p.id, p.label] as [string, string]), ["custom", "Limiti tuoi"]]);
function choosePreset(id: string) {
  const p = presetsFor(measure.value, n.value).find((x) => x.id === id);
  if (p) s.value.zone_models[measure.value][n.value] = { preset: p.id, bounds: [...p.bounds] } as never; else editBounds.value = true;
}
function setBound(i: number, v: number) {
  const bounds = [...zoneModel.value.bounds];
  bounds[i] = v;
  const same = presetsFor(measure.value, n.value).find((p) => p.bounds.join() === bounds.join());
  s.value.zone_models[measure.value][n.value] = { preset: same?.id ?? "custom", bounds } as never;
}
const setSs = (side: "min" | "max", v: number) => { s.value.zone_models.sweet_spot = { ...s.value.zone_models.sweet_spot, [side]: v }; };
const zoneError = computed(() => boundsError(measure.value, n.value, zoneModel.value.bounds));
/** Il limite da correggere. Fra due che non crescono e' quello cambiato adesso. */
const wrongBound = computed(() => {
  if (!zoneError.value) return -1;
  const [min, max] = ZONE_MODEL_INFO[measure.value].range, b = zoneModel.value.bounds;
  const out = b.findIndex((v) => !(typeof v === "number" && v >= min && v <= max));
  if (out >= 0) return out;
  const i = b.findIndex((v, k) => k > 0 && v <= b[k - 1]), was = before.value.zone_models?.[measure.value]?.[n.value]?.bounds;
  return was && b[i] === was[i] && b[i - 1] !== was[i - 1] ? i - 1 : i;
});
const wrongSs = computed<"min" | "max" | null>(() => {
  if (!ssError.value) return null;
  const now = s.value.zone_models.sweet_spot, was = before.value.zone_models?.sweet_spot;
  for (const side of ["min", "max"] as const) if (sweetSpotError({ min: 50, max: 120, [side]: now[side] })) return side;
  return was && now.min === was.min ? "max" : "min";
});
const pct = (v: number) => String(v).replace(".", ",");

// ---------- Versione: quella del server arriva nell'intestazione di una richiesta senza dati ----------
const server = ref<string | null>(null);
const readingServer = ref(false);
watch(part, async (p) => {
  if (p !== "versione" || server.value || readingServer.value || !supabaseUrl) return;
  readingServer.value = true;
  try { server.value = (await fetch(`${supabaseUrl}/functions/v1/weekly-feedback`, { method: "OPTIONS" })).headers.get("x-pcoach-version"); } catch { /* «non disponibile»: riaprendo la parte si riprova */ }
  readingServer.value = false;
}, { immediate: true });
const serverNote = computed(() => (!server.value || server.value === APP_VERSION ? "" : server.value.localeCompare(APP_VERSION, "en", { numeric: true }) > 0 ? "più nuova dell'app: ricarica la pagina" : "più vecchia dell'app"));

// ---------- Notifiche: valgono per questo dispositivo, e si accendono subito, senza «Salva» ----------
const PUSH_WORD = { unknown: "", on: "accese", off: "spente", denied: "bloccate", install: "spente", none: "non disponibili" } as const;
const pushNote = ref("");
watch(part, (p) => { pushNote.value = ""; if (p === "notifiche") void readPush(); }, { immediate: true });
async function switchPush(box: HTMLInputElement) {
  pushNote.value = "";
  if (!box.checked) await disablePush();
  else {
    const problem = await enablePush();
    // Domanda del permesso chiusa senza scegliere: lo stato non cambia, e senza una frase sembrerebbe rotto.
    pushNote.value = problem ?? (pushState.value === "off" ? "Manca il permesso: riprova e scegli «Consenti»." : "");
  }
  // Se non e' riuscito lo stato e' quello di prima, e la spunta va rimessa a mano.
  box.checked = pushState.value === "on";
}
/** Tornando dalle impostazioni del telefono il permesso puo' essere cambiato. */
const rereadPush = () => { if (part.value === "notifiche" && document.visibilityState === "visible" && !pushBusy.value) void readPush(); };
onMounted(() => document.addEventListener("visibilitychange", rereadPush));
onUnmounted(() => document.removeEventListener("visibilitychange", rereadPush));
async function tryPush() {
  pushNote.value = "";
  pushNote.value = (await testPush()) ?? "Mandata: arriva fra pochi secondi.";
}

// ---------- Salva, annulla ----------
const discarded = ref<string | null>(null);
watch(() => settings.isDirty, (d) => { if (d) discarded.value = null; });
function discard() { const was = JSON.stringify(s.value); settings.settings = JSON.parse(settings.baseline); discarded.value = was; }
function restore() { if (discarded.value) settings.settings = JSON.parse(discarded.value); discarded.value = null; }
async function save() { const result = await saveSettings(); if (!result.cancelled) showResultToast(result); }
/** Cambia la cornice e la pagina si rimonta: il fuoco torna sulla casella. */
async function onSwitch(on: boolean) {
  // Nell'interfaccia di prima la metodologia per tutti non c'e': un valore sbagliato fermerebbe «Salva» senza poterlo correggere.
  if (!on && Object.keys(errors.value.metodologia).length && before.value.methodology) s.value.methodology = before.value.methodology;
  setNextUi(on); await nextTick(); document.getElementById("next-ui-switch")?.focus();
}
</script>

<template>
  <div class="form-wrap">
    <template v-if="settings.loaded">
      <Teleport defer to="#shell-status"><SaveStatus :state="settings.isDirty ? 'unsaved' : 'saved'" :text="settings.isDirty ? 'Modifiche non salvate' : 'Impostazioni salvate'" /></Teleport>
      <Teleport v-if="settings.isDirty" defer to="#shell-actions"><button type="button" class="nx-button solid" @click="save">Salva</button><button type="button" class="nx-button second" @click="discard">Annulla</button></Teleport>
    </template>
    <section class="nx-week nx-profile" :class="{ chosen: phone && part }">
      <div class="nx-week-list">
        <!-- Senza le Impostazioni si puo' uscire, cambiare interfaccia e leggere la guida. -->
        <LoadError v-if="settings.loadError && !settings.loaded" :text="settings.loadError" :busy="settings.loading" @retry="settings.load()" />
        <p v-else-if="!settings.loaded" class="nx-wait" role="status">Leggo le Impostazioni</p>
        <template v-else>
        <p v-if="discarded" class="nx-note" role="status">Modifiche annullate. <button type="button" class="nx-link" @click="restore">Rimetti</button></p>
        <div class="nx-facts">
          <FactRow name="Claude" part="claude" :open="part === 'claude'" :changed="changed('claude_api_key', 'claude_model', 'plan_generation_prompt_template')" @open="open"><b>{{ settings.hasClaudeKey ? "chiave salvata" : s.claude_api_key.trim() ? "chiave da salvare" : "manca la chiave" }}</b><span>{{ MODELS.find(([id]) => id === s.claude_model)?.[1] ?? s.claude_model }}</span><span class="nx-gray">preferenze {{ custom.claude ? "tue" : "predefinite" }}</span></FactRow>
          <FactRow name="Feedback" part="feedback" :open="part === 'feedback'" :changed="changed('weekly_feedback_time', 'weekly_feedback_timezone', 'weekly_feedback_prompt_template')" :wrong="wrongParts.includes('feedback')" @open="open"><b>lunedì alle {{ Number(s.weekly_feedback_time.slice(0, 2)) }}</b><span class="nx-gray">ora di {{ place }}</span></FactRow>
          <FactRow name="Metodologia" part="metodologia" :open="part === 'metodologia'" :changed="changed('methodology')" :wrong="wrongParts.includes('metodologia')" @open="open"><b>{{ INTENSITY_OPTIONS.find(([v]) => v === s.methodology.intensity_distribution_model)?.[1] }}</b><span class="nx-gray">ciclo {{ s.methodology.load_deload_pattern }}</span></FactRow>
          <FactRow name="Notifiche" part="notifiche" :open="part === 'notifiche'" @open="open"><span :class="{ 'nx-gray': pushState !== 'on' }">{{ PUSH_WORD[pushState] }}</span></FactRow>
          <FactRow name="Privacy" part="privacy" :open="part === 'privacy'" :changed="changed('privacy_name', 'privacy_contact')" @open="open"><b v-if="s.privacy_name.trim() && s.privacy_contact.trim()">{{ s.privacy_name }}</b><span v-else class="nx-gray">da scrivere prima di invitare</span></FactRow>
        </div>
        <h2 class="nx-facts-title">Avanzate<InfoTip label="Le impostazioni avanzate" text="Cambiano i calcoli per tutti gli atleti. Di solito i valori predefiniti vanno bene." /></h2>
        <div class="nx-facts">
          <FactRow name="Minuti e carico" part="minuti" :open="part === 'minuti'" :changed="changed('load_rules')" :wrong="wrongParts.includes('minuti')" @open="open"><span :class="{ 'nx-gray': !custom.minuti }">{{ values(custom.minuti) }}</span></FactRow>
          <FactRow name="Svolta o no" part="conti" :open="part === 'conti'" :changed="changed('feedback_params')" :wrong="wrongParts.includes('conti')" @open="open"><span :class="{ 'nx-gray': !custom.conti }">{{ values(custom.conti) }}</span></FactRow>
          <FactRow name="Zone e rulli" part="zone" :open="part === 'zone'" :changed="changed('zone_models')" :wrong="wrongParts.includes('zone')" @open="open"><span :class="{ 'nx-gray': !custom.zone }">{{ values(custom.zone, "valore cambiato", "valori cambiati") }}</span></FactRow>
        </div>
        </template>
        <h2 class="nx-facts-title">PCoach</h2>
        <div class="nx-facts">
          <FactRow name="Come si fa un piano" part="guida" :open="part === 'guida'" @open="open"><span class="nx-gray">7 passi</span></FactRow>
          <FactRow name="Versione" part="versione" :open="part === 'versione'" @open="open"><span>{{ APP_VERSION }}</span></FactRow>
          <FactRow name="Password" part="password" :open="part === 'password'" @open="open"><span class="nx-gray">entri con {{ email }}</span></FactRow>
          <FactRow name="Interfaccia"><label class="nx-check"><input id="next-ui-switch" type="checkbox" :checked="nextUi" @change="onSwitch(($event.target as HTMLInputElement).checked)" />Nuova interfaccia</label><span class="nx-gray">solo su questo dispositivo</span></FactRow>
        </div>
        <p class="nx-command-row nx-out"><button type="button" class="nx-button" @click="signOut"><LogOut :size="18" aria-hidden="true" />Esci</button></p>
      </div>

      <div class="nx-week-side">
        <template v-if="part">
          <button type="button" class="nx-back" @click="layer.close()"><ChevronLeft :size="20" aria-hidden="true" />Impostazioni</button>
          <p v-if="discarded && phone" class="nx-note" role="status">Modifiche annullate. <button type="button" class="nx-link" @click="restore">Rimetti</button></p>
          <h2 ref="heading" class="nx-side-title" tabindex="-1">{{ TITLES[part] }}</h2>
          <div class="nx-part">
            <p v-if="part in custom && custom[part as keyof typeof custom] && part !== 'claude'" class="nx-command-row"><button type="button" class="nx-button" @click="reset(part as keyof typeof custom)">{{ part === "zone" ? "Rimetti i predefiniti di tutte le misure" : "Rimetti i predefiniti" }}</button></p>

            <template v-if="part === 'claude'">
              <div class="nx-field">
                <span class="nx-field-name"><label for="claude-api-key">{{ settings.hasClaudeKey ? "Nuova chiave" : "Chiave" }}</label><InfoTip label="La chiave di Claude" text="La chiave del tuo account Claude: serve a scrivere piani e feedback. Una chiave salvata non si rivede." /></span>
                <PasswordField v-model="s.claude_api_key" input-id="claude-api-key" :placeholder="settings.hasClaudeKey ? 'Vuoto: resta quella salvata' : ''" />
              </div>
              <FormField label="Modello" type="select" :options="MODELS" :model-value="s.claude_model" @update:model-value="s.claude_model = $event" />
              <FormField label="Preferenze per i piani" type="area" :rows="8" :model-value="s.plan_generation_prompt_template" @update:model-value="s.plan_generation_prompt_template = $event"><InfoTip label="Le preferenze" text="Come imposti le settimane, per tutti gli atleti. Dati, calendario e zone li aggiunge PCoach. {{nome_atleta}} diventa il nome." /></FormField>
              <p v-if="custom.claude" class="nx-command-row"><button type="button" class="nx-link" @click="reset('claude')">Rimetti le predefinite</button></p>
            </template>

            <PasswordForm v-else-if="part === 'password'" :email="email" @done="phone && layer.close()" />

            <template v-else-if="part === 'feedback'">
              <div class="nx-fields">
                <FormField label="Lunedì alle" type="select" :options="HOURS" :model-value="s.weekly_feedback_time" @update:model-value="s.weekly_feedback_time = $event"><InfoTip label="L'ora del feedback" text="Ogni lunedì, da quest'ora, PCoach prepara il feedback della settimana finita. Il fuso decide quando inizia il lunedì." /></FormField>
                <FormField label="Fuso" type="select" :options="zones" :error="zoneValid ? undefined : 'Fuso non riconosciuto: scegline uno. Intanto vale l\'ora di Roma.'" :model-value="s.weekly_feedback_timezone" @update:model-value="s.weekly_feedback_timezone = $event" />
              </div>
              <FormField label="Tono dei messaggi" type="area" :rows="6" :model-value="s.weekly_feedback_prompt_template" @update:model-value="s.weekly_feedback_prompt_template = $event"><InfoTip label="Il tono" text="Come scrivere all'atleta. Che cosa si può dire lo decidono i dati, non questo testo. {{nome_atleta}} diventa il nome." /></FormField>
            </template>

            <template v-else-if="part === 'metodologia'">
              <p class="nx-note">Vale per tutti. Un atleta può averne una sua, nella Scheda.</p>
              <MethodologyFields :values="s.methodology" :errors="errors.metodologia" @change="s.methodology = { ...s.methodology, ...$event } as Methodology" />
            </template>

            <template v-else-if="part === 'notifiche'">
              <p v-if="pushState === 'install'">Su iPhone e iPad arrivano solo all'app nella schermata Home: in Safari tocca Condividi, «Aggiungi alla schermata Home», poi apri PCoach da lì e torna qui.</p>
              <p v-else-if="pushState === 'none'">Questo browser non ha le notifiche. Prova con Chrome, Edge, Firefox o Safari.</p>
              <p v-else-if="pushState === 'denied'">Il browser le blocca. Permettile a PCoach nelle impostazioni {{ phone ? "del telefono" : "del browser" }}, poi torna qui.</p>
              <div v-else class="nx-check-line"><label class="nx-check"><input type="checkbox" :checked="pushState === 'on'" :disabled="pushBusy" @change="switchPush($event.target as HTMLInputElement)" />{{ phone ? "Su questo telefono" : "Su questo computer" }}</label><button v-if="pushState === 'on'" type="button" class="nx-link" @click="tryPush">Manda una prova</button></div>
              <p class="nx-note" role="status">{{ pushNote }}</p>
              <section class="nx-set"><h3>Subito<InfoTip label="Che cosa arriva subito" text="Solo una seduta di oggi o domani che sul calendario dell'atleta non c'è, o è diversa." /></h3><p class="nx-push">Giulia: seduta di domani non partita</p></section>
              <section class="nx-set"><h3>Alle 7, una sola<InfoTip label="Che cosa arriva alle 7" text="Feedback pronti, piani che finiscono, chiavi non valide. Se non c'è niente non arriva. Il lunedì aspetta che i feedback siano pronti." /></h3><p class="nx-push">5 feedback da leggere</p></section>
              <p class="nx-gray">Dalle 21 alle 7 non suona niente.</p>
            </template>

            <template v-else-if="part === 'privacy'">
              <p class="nx-note">Gli atleti che inviti lo leggono prima di accettare. Senza, non si può invitare.</p>
              <FormField label="Nome e cognome" :maxlength="120" :model-value="s.privacy_name" @update:model-value="s.privacy_name = $event" />
              <FormField label="Email o telefono" :maxlength="200" :model-value="s.privacy_contact" @update:model-value="s.privacy_contact = $event"><InfoTip label="Il contatto" text="Dove un atleta può chiederti di vedere, correggere o cancellare i suoi dati." /></FormField>
              <details class="nx-fold"><summary>Che cosa legge l'atleta</summary><PrivacyText :name="s.privacy_name.trim() || '(il tuo nome)'" :contact="s.privacy_contact.trim() || '(il tuo contatto)'" /></details>
            </template>

            <template v-else-if="part === 'minuti'">
              <section v-for="g in LOAD" :key="g.title" class="nx-set">
                <h3>{{ g.title }}<InfoTip :label="g.title" :text="g.info" /></h3>
                <div class="nx-inline"><div v-for="[k, label, unit] in g.fields" :key="k" class="nx-number">
                  <FormField :label="label" type="number" :unit="unit" :error="errors.minuti[k]" :model-value="s.load_rules[k]" @update:model-value="s.load_rules[k] = $event" />
                  <p v-if="s.load_rules[k] !== DEFAULT_LOAD_RULES[k]" class="nx-standard">predefinito {{ DEFAULT_LOAD_RULES[k] }}</p>
                </div></div>
              </section>
            </template>

            <template v-else-if="part === 'conti'">
              <div v-if="ruler"><p class="nx-gray">Una seduta prevista da un'ora</p>
                <div class="nx-ruler" aria-hidden="true"><span v-for="(x, i) in ruler.parts" :key="i" :class="x.kind" :style="{ width: x.width }"><b v-if="x.text">{{ x.text }}</b></span><small v-for="x in ruler.marks" :key="x.left" :style="{ left: x.left }">{{ x.text }}</small></div>
              </div>
              <section v-for="g in COUNTS" :key="g.title" class="nx-set">
                <h3>{{ g.title }}<InfoTip :label="g.title" :text="g.info" /></h3>
                <div class="nx-inline"><div v-for="[k, label, unit] in g.fields" :key="k" class="nx-number">
                  <FormField :label="label" type="number" :unit="unit" :error="errors.conti[k]" :model-value="s.feedback_params[k]" @update:model-value="s.feedback_params[k] = $event" />
                  <p v-if="s.feedback_params[k] !== DEFAULT_FEEDBACK_PARAMS[k]" class="nx-standard">predefinito {{ DEFAULT_FEEDBACK_PARAMS[k] }}</p>
                </div></div>
              </section>
              <details class="nx-fold" :open="dataOpen" @toggle="dataOpen = ($event.target as HTMLDetailsElement).open">
                <summary>Quanti dati servono al feedback</summary>
                <div><p class="nx-note">Con meno dati il feedback non parla di quell'argomento; di RPE e benessere ne basta uno. Con più sedute non valutabili del massimo non dà l'aderenza.</p>
                  <div class="nx-inline"><div v-for="[k, label, unit] in DATA" :key="k" class="nx-number">
                    <FormField :label="label" type="number" :unit="unit" :error="errors.conti[k]" :model-value="s.feedback_params[k]" @update:model-value="s.feedback_params[k] = $event" />
                    <p v-if="s.feedback_params[k] !== DEFAULT_FEEDBACK_PARAMS[k]" class="nx-standard">predefinito {{ DEFAULT_FEEDBACK_PARAMS[k] }}</p>
                  </div></div>
                </div>
              </details>
            </template>

            <template v-else-if="part === 'zone'">
              <div class="nx-choices short" role="group" aria-label="Misura"><label v-for="[k, l] in MEASURES" :key="k"><input v-model="measure" type="radio" name="zone-misura" :value="k" /><span>{{ l }}</span></label></div>
              <div v-if="ZONE_MODEL_INFO[measure].counts.length > 1" class="nx-choices short" role="group" aria-label="Quante zone"><label v-for="c in ZONE_MODEL_INFO[measure].counts" :key="c"><input v-model="count" type="radio" name="zone-quante" :value="c" /><span>{{ c }} zone</span></label></div>
              <FormField :key="`${measure}-${n}`" label="Modello" type="select" :options="presets" :model-value="zoneModel.preset" @update:model-value="choosePreset($event)"><InfoTip label="I modelli" text="Dove finisce ogni zona, in percentuale della soglia: vale per tutti gli atleti e dà watt e passi delle sedute.
Potenza: Coggan. FC: Friel o Coggan. Corsa: Friel. Nuoto: Intervals.icu. Quelli a 7 zone sono i predefiniti di Intervals.icu." /></FormField>
              <div v-if="!zoneError"><p class="nx-gray">In {{ ZONE_MODEL_INFO[measure].unit }}</p><ZoneScale :bounds="zoneModel.bounds" :write="pct" :note="`Intensità: ${domainsText(intensityBands(s.zone_models, measure, n))}`" /></div>
              <details class="nx-fold" :open="editBounds || !!zoneError" @toggle="editBounds = ($event.target as HTMLDetailsElement).open">
                <summary>Cambia i limiti</summary>
                <div><div class="nx-inline"><FormField v-for="(b, i) in zoneModel.bounds" :key="`${measure}-${n}-${i}`" :label="`Z${i + 1} fino a`" type="number" unit="%" :error="i === wrongBound ? zoneError! : undefined" :model-value="b" @update:model-value="setBound(i, $event)" /></div></div>
              </details>
              <section v-if="measure === 'cycling_power'" class="nx-set">
                <h3>Sweet Spot<InfoTip label="Lo Sweet Spot" text="Sta fra Z3 e Z4, in percentuale dell'FTP. Deve essere uguale su Intervals.icu, altrimenti le sedute con lo Sweet Spot non partono." /></h3>
                <div class="nx-inline">
                  <FormField label="Da" type="number" unit="%" :error="wrongSs === 'min' ? ssError! : undefined" :model-value="s.zone_models.sweet_spot.min" @update:model-value="setSs('min', $event)" />
                  <FormField label="Fino a" type="number" unit="%" :error="wrongSs === 'max' ? ssError! : undefined" :model-value="s.zone_models.sweet_spot.max" @update:model-value="setSs('max', $event)" />
                </div>
              </section>
              <section v-if="measure === 'cycling_power'" class="nx-set">
                <h3>Rulli<InfoTip label="I rulli" text="Sui rulli di solito si fanno meno watt che su strada. Vale per tutti gli atleti; nella Scheda, in «Bici», puoi dare a uno il suo valore." /></h3>
                <div class="nx-inline"><FormField label="In meno della strada" type="number" unit="%" :error="indoorPctError(s.zone_models.indoor_pct) ?? undefined" :model-value="s.zone_models.indoor_pct" @update:model-value="s.zone_models.indoor_pct = $event" /></div>
              </section>
            </template>

            <PlanGuide v-else-if="part === 'guida'" />

            <ul v-else class="nx-older">
              <li><span>PCoach</span><b>{{ APP_VERSION }}<template v-if="APP_ENVIRONMENT"> ({{ APP_ENVIRONMENT }})</template></b></li>
              <li><span>Build</span><b>{{ APP_COMMIT }}, {{ formatDate(APP_BUILD_DATE.slice(0, 10)) }}</b></li>
              <li><span>Server<small v-if="serverNote">{{ serverNote }}</small></span><b>{{ server ?? (readingServer ? "leggo" : "non disponibile") }}</b></li>
            </ul>
          </div>
          <PartGuide v-if="GUIDE[part]" :key="part" :guides="GUIDE[part]!" />
        </template>
      </div>
    </section>
  </div>
</template>
