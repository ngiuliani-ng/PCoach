<script setup lang="ts">
// Impostazioni (decisioni del coach D-02, D-04): due gruppi d'uso comune, Claude e generazione e
// Feedback settimanale, poi «Avanzate» con le regole che cambiano i calcoli per tutti gli atleti.
// Ogni gruppo e' una sezione comprimibile con riepilogo e guida (icona Info).
import { computed, nextTick, ref, watch } from "vue";
import { useAuthStore } from "../../stores/auth";
import { useSettingsStore } from "../../stores/settings";
import { DEFAULT_FEEDBACK_PARAMS, validateFeedbackParams, type FeedbackParams } from "@shared/feedback/params.ts";
import { showResultToast } from "../../composables/useToast";
import { useRoute } from "vue-router";
import { supabaseUrl } from "../../services/supabase";
import { APP_BUILD_DATE, APP_COMMIT, APP_ENVIRONMENT, APP_VERSION } from "../../version";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { saveSettings } from "../../composables/useSettingsSave";
import { useSections, scrollToSection } from "../../composables/useSections";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { nextUi, setNextUi } from "../../composables/useNextUi";
import { signOut } from "../../composables/useSignOut";
import { LogOut } from "lucide-vue-next";
import { DEFAULT_PLAN_PREFERENCES, formatDate } from "../../constants";
import { SUPPORTED_MODELS } from "@shared/claude/models.ts";
import { DEFAULT_LOAD_RULES, LOAD_RULE_KEYS, validateLoadRules, type LoadRules } from "../../domain/loadRules";
import { isValidTimeZone } from "@shared/feedback/period.ts";
import { defaultZoneModels, ZONE_MODEL_KEYS, zoneModelsErrors } from "@shared/workouts/zoneModels.ts";
import { isGuideKey, type GuideKey } from "../../help/guide";
import PasswordField from "../ui/PasswordField.vue";
import PasswordForm from "../ui/PasswordForm.vue";
import PageSection from "../ui/PageSection.vue";
import SaveStatus from "../ui/SaveStatus.vue";
import SectionNav from "../ui/SectionNav.vue";
import GuidePanel from "../ui/GuidePanel.vue";
import ZoneModelsEditor from "./ZoneModelsEditor.vue";

const settings = useSettingsStore();
const email = useAuthStore().session?.user.email ?? "";
const paramErrors = computed(() => validateFeedbackParams(settings.settings.feedback_params));

// Etichetta breve visibile, nome completo per i lettori di schermo (che contiene quella breve) e unita'
// come suffisso del campo; cosa decide ogni soglia lo dice la guida della sezione (ADR 0060).
type ParamField = [keyof FeedbackParams, string, string, string];
const MAIN_PARAMS: ParamField[] = [
  ["completed_min_pct", "Svolta da", "Seduta svolta da (% della durata)", "%"],
  ["completed_max_pct", "Svolta fino a", "Seduta svolta fino a (% della durata)", "%"],
  ["partial_min_pct", "In parte da", "Seduta svolta in parte da (% della durata)", "%"],
  ["quality_max_pct", "Qualità riuscita fino a", "Qualità riuscita fino a (% dei minuti in zona previsti)", "%"],
  ["quality_extra_min", "Troppa qualità da", "Troppa qualità da (minuti in zona in più del previsto)", "min"],
  ["easy_rpe_max", "Facile fino a RPE", "Facile fino a RPE (da 1 a 10)", "su 10"],
  ["deviation_minor_pct", "Scostamento lieve da", "Scostamento lieve da (% del volume)", "%"],
  ["deviation_notable_pct", "Scostamento rilevante da", "Scostamento rilevante da (% del volume)", "%"]
];
const DATA_PARAMS: ParamField[] = [
  ["unknown_max_share_pct", "Non valutabili fino a", "Non valutabili fino a (% delle sedute), per dare il tasso di completamento", "%"],
  ["min_rpe_coverage_pct", "Attività con RPE da", "Attività con RPE da (%), per parlare della risposta dell'atleta", "%"],
  ["min_wellness_days", "Giorni di benessere da", "Giorni di benessere da (su 7), per parlarne", "su 7"],
  ["min_distribution_minutes", "Minuti in zona da", "Minuti in zona da, per la distribuzione dell'intensità", "min"]
];
// Minuti e carico (ADR 0078): regole della tabella dei minuti, uguali per tutti gli atleti.
const LOAD_FIELDS: [keyof LoadRules, string, string, string][] = [
  ["taper_pct", "Tapering", "Tapering: calo rispetto all'ultima settimana di carico (%)", "%"],
  ["race_pct", "Settimana di gara A", "Settimana di una gara A: calo, gara esclusa (%)", "%"],
  ["light_pct", "Settimana ridotta", "Settimana ridotta: calo dopo una gara A, all'inizio di un rientro e con «Riduci la settimana» (%)", "%"],
  ["comeback_growth_pct", "Crescita nel rientro", "Crescita massima a settimana nel rientro (%)", "%"],
  ["warmup_min_running", "Riscaldamento minimo, corsa", "Riscaldamento minimo nella qualità di corsa (min)", "min"],
  ["warmup_min_cycling", "Riscaldamento minimo, bici", "Riscaldamento minimo nella qualità di bici (min)", "min"],
  ["warmup_max_running", "Riscaldamento massimo, corsa", "Riscaldamento massimo nella qualità di corsa (min)", "min"],
  ["warmup_max_cycling", "Riscaldamento massimo, bici", "Riscaldamento massimo nella qualità di bici (min)", "min"]
];
const loadErrors = computed(() => validateLoadRules(settings.settings.load_rules));
const loadInvalid = computed(() => Object.keys(loadErrors.value).length > 0);
const customLoad = computed(() => LOAD_RULE_KEYS.filter((k) => settings.settings.load_rules[k] !== DEFAULT_LOAD_RULES[k]).length);
const loadSummary = computed(() => customText(customLoad.value, "valore personalizzato", "valori personalizzati"));

const CLASSIFICATION_KEYS = [...MAIN_PARAMS, ...DATA_PARAMS].map(([k]) => k);

// Il feedback parte sempre il lunedi', per la settimana appena conclusa (decisione D-11): si sceglie solo l'ora.
const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
// Fusi riconosciuti dal browser (gli stessi di Intl sul server): un valore scritto a mano e sbagliato
// fermerebbe il feedback automatico. Un valore salvato non valido resta visibile, segnalato.
const ZONES: string[] = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? ["Europe/Rome"];
const tzValid = computed(() => isValidTimeZone(settings.settings.weekly_feedback_timezone));
const tzOptions = computed(() => (ZONES.includes(settings.settings.weekly_feedback_timezone) ? ZONES : [settings.settings.weekly_feedback_timezone, ...ZONES]));

// ---------- Sezioni, riepiloghi e guida ----------
const SECTIONS = [
  { id: "imp-claude", title: "Claude e generazione" },
  { id: "imp-feedback", title: "Feedback settimanale" },
  { id: "imp-minuti", title: "Minuti e carico" },
  { id: "imp-classificazione", title: "Classificazione delle sedute" },
  { id: "imp-modelli", title: "Modelli di zone" },
  { id: "imp-password", title: "La tua password" },
  { id: "imp-info", title: "Informazioni" }
];
// Sezioni sempre chiuse all'arrivo (scelta del coach): i riepiloghi dicono cosa c'e' dentro.
const sections = useSections();
/** Cambia la cornice e la pagina si rimonta: il fuoco torna sulla casella. */
async function onSwitch(on: boolean) {
  setNextUi(on);
  await nextTick();
  document.getElementById("next-ui-switch")?.focus();
}
const go = (id: string) => scrollToSection(id, sections.reveal, nextTick);
// Link a una sezione (?sezione=…): apre la sezione indicata e la porta in vista.
const route = useRoute();
watch(() => route.query.sezione, (id) => {
  if (typeof id === "string" && SECTIONS.some((s) => s.id === id)) void go(id);
}, { immediate: true });

// ---------- Informazioni (ADR 0036): versione, build, server ----------
const buildDate = formatDate(APP_BUILD_DATE.slice(0, 10));
const serverVersion = ref<string | null>(null);
const serverChecked = ref(false);
// La versione delle funzioni arriva nell'intestazione della risposta a una richiesta OPTIONS: nessun dato,
// nessuna chiave. Si legge solo quando la sezione e' aperta.
async function loadServerVersion() {
  if (serverChecked.value || !supabaseUrl) return;
  serverChecked.value = true;
  try {
    const res = await fetch(`${supabaseUrl}/functions/v1/weekly-feedback`, { method: "OPTIONS" });
    serverVersion.value = res.headers.get("x-pcoach-version");
  } catch {
    serverVersion.value = null;
  }
}
watch(() => sections.isOpen("imp-info"), (open) => open && void loadServerVersion(), { immediate: true });
const infoSummary = computed(() => `Versione ${APP_VERSION}, build ${APP_COMMIT} del ${buildDate}`);
const guideLayer = useQueryLayer("guida");
const guideKey = computed(() => (isGuideKey(guideLayer.value.value) ? guideLayer.value.value : null));
const openGuide = (key: GuideKey) => guideLayer.open(key);

const modelLabel = computed(() => SUPPORTED_MODELS.find((m) => m.id === settings.settings.claude_model)?.label ?? settings.settings.claude_model);
const claudeSummary = computed(() => `${settings.hasClaudeKey ? "Chiave salvata" : "Nessuna chiave: la generazione copia il prompt"}; ${modelLabel.value}`);
const feedbackSummary = computed(() =>
  `Lunedì alle ${settings.settings.weekly_feedback_time} (${settings.settings.weekly_feedback_timezone})`
);
function customText(n: number, singular: string, plural: string) {
  return n === 0 ? "Valori predefiniti" : `${n} ${n === 1 ? singular : plural}`;
}
const customParams = (keys: (keyof FeedbackParams)[]) => keys.filter((k) => settings.settings.feedback_params[k] !== DEFAULT_FEEDBACK_PARAMS[k]).length;
const classificationSummary = computed(() => customText(customParams(CLASSIFICATION_KEYS), "valore personalizzato", "valori personalizzati"));
const customModels = computed(() => {
  const defaults = defaultZoneModels();
  let n = 0;
  const { zone_models: models } = settings.settings;
  // Lo Sweet Spot conta come un modello (ADR 0063).
  if (models.sweet_spot.min !== defaults.sweet_spot.min || models.sweet_spot.max !== defaults.sweet_spot.max) n++;
  for (const key of ZONE_MODEL_KEYS) {
    for (const [count, m] of Object.entries(models[key])) {
      const d = (defaults[key] as Record<string, { preset: string; bounds: number[] }>)[count];
      if (m && d && (m.preset !== d.preset || m.bounds.join() !== d.bounds.join())) n++;
    }
  }
  return n;
});
const modelsSummary = computed(() => (customModels.value ? `${customModels.value} ${customModels.value === 1 ? "modello diverso" : "modelli diversi"} dai predefiniti` : "Modelli predefiniti"));

// ---------- Ripristini: stessa regola per tutti (audit UX-42) ----------
// Si chiede conferma solo se ci sono valori personalizzati da perdere; nulla si salva senza «Salva».
async function confirmReset(message: string, label: string): Promise<boolean> {
  return confirmDialog(message, { confirmLabel: label, cancelLabel: "Mantieni i miei" });
}
async function resetPreferences() {
  const current = settings.settings.plan_generation_prompt_template.trim();
  if (current && current !== DEFAULT_PLAN_PREFERENCES.trim() && !(await confirmReset("Sostituire le tue preferenze con quelle predefinite?", "Ripristina le predefinite"))) return;
  settings.settings.plan_generation_prompt_template = DEFAULT_PLAN_PREFERENCES;
}
async function resetParams(keys: (keyof FeedbackParams)[], what: string) {
  if (customParams(keys) && !(await confirmReset(`Riportare ai valori predefiniti ${what}?`, "Ripristina i predefiniti"))) return;
  for (const k of keys) settings.settings.feedback_params[k] = DEFAULT_FEEDBACK_PARAMS[k];
}
async function resetLoad() {
  if (customLoad.value && !(await confirmReset("Riportare ai valori predefiniti minuti e carico?", "Ripristina i predefiniti"))) return;
  settings.settings.load_rules = { ...DEFAULT_LOAD_RULES };
}
async function resetModels() {
  if (customModels.value && !(await confirmReset("Riportare tutti i modelli di zone ai predefiniti?", "Ripristina i predefiniti"))) return;
  // La percentuale dei rulli si legge e si cambia solo nella nuova interfaccia: qui non si tocca senza dirlo.
  settings.settings.zone_models = { ...defaultZoneModels(), indoor_pct: settings.settings.zone_models.indoor_pct };
}

// Una sezione con un valore da correggere si apre da sola (poi si puo' richiudere).
watch(() => CLASSIFICATION_KEYS.some((k) => paramErrors.value[k]), (bad) => bad && sections.reveal("imp-classificazione"), { immediate: true });
watch(() => !tzValid.value, (bad) => bad && sections.reveal("imp-feedback"), { immediate: true });
watch(loadInvalid, (bad) => bad && sections.reveal("imp-minuti"), { immediate: true });
const zoneModelsInvalid = computed(() => Object.keys(zoneModelsErrors(settings.settings.zone_models)).length > 0);
watch(zoneModelsInvalid, (bad) => bad && sections.reveal("imp-modelli"), { immediate: true });

async function onSave() {
  const result = await saveSettings();
  if (!result.cancelled) showResultToast(result);
  // Un salvataggio rifiutato porta alla sezione con l'errore (audit A-14).
  if (!result.ok && zoneModelsInvalid.value) void go("imp-modelli");
}
</script>

<template>
  <div class="form-wrap">
    <!-- Nuova interfaccia (ADR 0091): titolo e «Salva» stanno nella testata comune. -->
    <template v-if="nextUi">
      <Teleport defer to="#shell-status"><SaveStatus :state="settings.isDirty ? 'unsaved' : 'saved'" :text="settings.isDirty ? 'Modifiche non salvate' : 'Impostazioni salvate'" /></Teleport>
      <Teleport v-if="settings.isDirty" defer to="#shell-actions"><button type="button" class="primary" @click="onSave">Salva</button></Teleport>
    </template>
    <header v-else class="page-header">
      <h1>Impostazioni</h1>
      <div class="page-header-actions">
        <!-- «Salva», come nel Profilo: il titolo della pagina dice gia' che cosa si salva. -->
        <!-- «Salva» solo con modifiche (ADR 0060). -->
        <button v-if="settings.isDirty" type="button" class="primary" @click="onSave">Salva</button>
        <!-- La nuvola e' l'ultima a destra, come nella scheda atleta (ADR 0053). -->
        <SaveStatus v-if="settings.isDirty" state="unsaved" text="Modifiche non salvate" />
        <SaveStatus v-else state="saved" text="Impostazioni salvate" />
      </div>
    </header>
    <!-- Vale subito e solo su questo dispositivo: non fa parte delle impostazioni da salvare. -->
    <div class="next-ui-switch">
      <label class="checkbox-line"><input id="next-ui-switch" type="checkbox" :checked="nextUi" @change="onSwitch(($event.target as HTMLInputElement).checked)" aria-describedby="next-ui-note" /> Nuova interfaccia</label>
      <p id="next-ui-note" class="helper-text">Solo su questo dispositivo. Per ora: aspetto, navigazione e pagina iniziale.</p>
    </div>
    <SectionNav :sections="SECTIONS" @go="go" />

    <PageSection id="imp-claude" title="Claude e generazione" :open="sections.isOpen('imp-claude')" :summary="claudeSummary"
      guide @toggle="sections.toggle('imp-claude')" @guide="openGuide('impostazioni-claude')">
      <div class="field-row">
        <div class="field">
          <label class="field-label" for="claude-api-key">{{ settings.hasClaudeKey ? "Nuova chiave API di Claude" : "Chiave API di Claude" }}</label>
          <PasswordField v-model="settings.settings.claude_api_key" input-id="claude-api-key" described-by="claude-key-note" />
          <span id="claude-key-note" class="helper-text">{{ settings.hasClaudeKey ? "Una chiave è già salvata: lascia vuoto per mantenerla." : "Nessuna chiave salvata." }}</span>
        </div>
        <label class="field">
          <span class="field-label">Modello</span>
          <select v-model="settings.settings.claude_model">
            <option v-for="m in SUPPORTED_MODELS" :key="m.id" :value="m.id">{{ m.label }}</option>
          </select>
        </label>
      </div>
      <label class="field">
        <span class="field-label">Preferenze per generare il piano</span>
        <textarea v-model="settings.settings.plan_generation_prompt_template" rows="6"></textarea>
      </label>
      <button type="button" class="link-btn" @click="resetPreferences">Ripristina le preferenze predefinite</button>
    </PageSection>

    <PageSection id="imp-feedback" title="Feedback settimanale" :open="sections.isOpen('imp-feedback')" :summary="feedbackSummary"
      :attention="!tzValid" guide @toggle="sections.toggle('imp-feedback')" @guide="openGuide('impostazioni-feedback')">
      <div class="field-row">
        <label class="field">
          <span class="field-label">Ora del lunedì</span>
          <select v-model="settings.settings.weekly_feedback_time">
            <option v-for="h in HOURS" :key="h" :value="h">{{ h }}</option>
          </select>
        </label>
        <label class="field">
          <span class="field-label">Fuso orario</span>
          <select v-model="settings.settings.weekly_feedback_timezone" :aria-invalid="!tzValid">
            <option v-for="z in tzOptions" :key="z" :value="z">{{ z }}</option>
          </select>
          <span v-if="!tzValid" class="error-text helper-text">Fuso non riconosciuto: il feedback usa Europe/Rome finché non ne scegli uno dall'elenco.</span>
        </label>
      </div>
      <label class="field">
        <span class="field-label">Tono del feedback</span>
        <textarea v-model="settings.settings.weekly_feedback_prompt_template" rows="4"></textarea>
      </label>
    </PageSection>

    <div class="advanced-head">
      <h2>Avanzate</h2>
      <p class="helper-text">Regole che cambiano i calcoli per tutti gli atleti. Di solito i valori predefiniti vanno bene.</p>
    </div>

    <PageSection id="imp-minuti" title="Minuti e carico" :level="3" :open="sections.isOpen('imp-minuti')" :summary="loadSummary" :attention="loadInvalid" guide
      @toggle="sections.toggle('imp-minuti')" @guide="openGuide('impostazioni-minuti')">
      <div class="field-row">
        <label v-for="[key, label, full, unit] in LOAD_FIELDS" :key="key" class="field">
          <span class="field-label">{{ label }}</span>
          <span class="input-suffix"><input type="number" step="1" v-model.number="settings.settings.load_rules[key]" :aria-label="full" :aria-invalid="!!loadErrors[key]" /><span aria-hidden="true">{{ unit }}</span></span>
          <span v-if="loadErrors[key]" class="error-text helper-text">{{ loadErrors[key] }}</span>
        </label>
      </div>
      <button type="button" class="link-btn" @click="resetLoad">Ripristina i valori predefiniti</button>
    </PageSection>

    <PageSection id="imp-classificazione" title="Classificazione delle sedute" :level="3" :open="sections.isOpen('imp-classificazione')"
      :summary="classificationSummary" :attention="CLASSIFICATION_KEYS.some((k) => paramErrors[k])" guide
      @toggle="sections.toggle('imp-classificazione')" @guide="openGuide('impostazioni-classificazione')">
      <div class="field-row">
        <label v-for="[key, label, full, unit] in MAIN_PARAMS" :key="key" class="field">
          <span class="field-label">{{ label }}</span>
          <span class="input-suffix"><input type="number" step="1" v-model.number="settings.settings.feedback_params[key]" :aria-label="full" :aria-invalid="!!paramErrors[key]" /><span aria-hidden="true">{{ unit }}</span></span>
          <span v-if="paramErrors[key]" class="error-text helper-text">{{ paramErrors[key] }}</span>
        </label>
      </div>
      <h4 class="subsection-title">Qualità dei dati</h4>
      <div class="field-row">
        <label v-for="[key, label, full, unit] in DATA_PARAMS" :key="key" class="field">
          <span class="field-label">{{ label }}</span>
          <span class="input-suffix"><input type="number" step="1" v-model.number="settings.settings.feedback_params[key]" :aria-label="full" :aria-invalid="!!paramErrors[key]" /><span aria-hidden="true">{{ unit }}</span></span>
          <span v-if="paramErrors[key]" class="error-text helper-text">{{ paramErrors[key] }}</span>
        </label>
      </div>
      <button type="button" class="link-btn" @click="resetParams(CLASSIFICATION_KEYS, 'le soglie di classificazione e di qualità dei dati')">Ripristina le soglie predefinite</button>
    </PageSection>

    <PageSection id="imp-modelli" title="Modelli di zone" :level="3" :open="sections.isOpen('imp-modelli')" :summary="zoneModelsInvalid ? 'Un limite non è valido' : modelsSummary"
      :attention="zoneModelsInvalid" guide @toggle="sections.toggle('imp-modelli')" @guide="openGuide('impostazioni-modelli')">
      <ZoneModelsEditor />
      <button type="button" class="link-btn" @click="resetModels">Ripristina i modelli predefiniti</button>
    </PageSection>

    <PageSection id="imp-password" title="La tua password" :open="sections.isOpen('imp-password')" :summary="`Entri con ${email}`" @toggle="sections.toggle('imp-password')">
      <PasswordForm plain :email="email" />
    </PageSection>

    <PageSection id="imp-info" title="Informazioni" :open="sections.isOpen('imp-info')" :summary="infoSummary" @toggle="sections.toggle('imp-info')">
      <dl class="app-info">
        <dt>Versione</dt><dd>{{ APP_VERSION }}<template v-if="APP_ENVIRONMENT"> ({{ APP_ENVIRONMENT }})</template></dd>
        <dt>Build</dt><dd><span class="mono">{{ APP_COMMIT }}</span> del {{ buildDate }}</dd>
        <dt>Server</dt>
        <dd>
          <template v-if="serverVersion">{{ serverVersion }}<template v-if="serverVersion !== APP_VERSION"> (diversa dall'app)</template></template>
          <template v-else-if="serverChecked">non disponibile</template>
          <template v-else>…</template>
        </dd>
      </dl>
    </PageSection>

    <button v-if="nextUi" type="button" class="secondary sign-out" @click="signOut"><LogOut :size="18" aria-hidden="true" />Esci</button>

    <GuidePanel v-if="guideKey" :key="guideKey" :guide-key="guideKey" @close="guideLayer.close()" />
  </div>
</template>
