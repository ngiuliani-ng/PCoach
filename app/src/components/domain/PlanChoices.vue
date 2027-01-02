<script setup lang="ts">
// Le scelte prima di chiedere un piano (ADR 0094): che cosa rifare, il periodo, una settimana di carico e una nota. Il
// resto sta in «Altre scelte», che dice accanto che cosa e' acceso.
import { computed, ref } from "vue";
import { CircleAlert, Info, Minus, Plus } from "../ui/icons";
import type { Discipline } from "@shared/workouts/structure.ts";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { WEEK_CHOICES, type PlanMaker } from "../../composables/usePlanMaker";
import { DAY_LABELS, disciplineIcon, disciplineLabel, formatDate, fromTo, todayISO } from "../../constants";
import { USUAL } from "../../domain/usualWeeks";
import type { ReplanScope } from "../../domain/replanScope";
import { hoursText } from "../../domain/sessionText";
import { useAbsencesStore } from "../../stores/absences";
import { useSettingsStore } from "../../stores/settings";
import PopMenu from "../ui/PopMenu.vue";

const props = defineProps<{ m: PlanMaker }>();
const emit = defineEmits<{ (e: "sport", sport: Discipline): void; (e: "go-profile", section: string, sport?: string): void }>();
const settings = useSettingsStore();
const absences = useAbsencesStore();
const guide = useQueryLayer("guida");
const SCOPES: [ReplanScope, string][] = [["all", "Tutto"], ["minutes", "Solo i minuti"], ["quality", "Solo la qualità"]];
const STEP = 10;

const levels = computed(() => props.m.disciplines.map((d) => {
  const { level, sessions, longDay } = props.m.targets;
  const v = level[d];
  const n = sessions[d];
  const on = longDay[d];
  return {
    sport: d, total: v?.total ?? null,
    text: !v ? "Scrivi i minuti" : [n ? `${n} ${n === 1 ? "seduta" : "sedute"}` : "sedute libere", v.long ? `lungo${on === undefined ? "" : ` ${DAY_LABELS[on][1].slice(0, 3).toLowerCase()}`} ${hoursText(v.long)}` : ""].filter(Boolean).join(", ")
  };
}));
function step(d: Discipline, by: number) {
  const now = props.m.targets.level[d]!;
  const total = Math.max(STEP, now.total + by);
  props.m.targets.level[d] = { total, long: now.long === null ? null : Math.min(now.long, total) };
  props.m.levelEdited = true;
}
/** Quanto fanno le settimane con questi minuti: sul telefono le righe sono fuori vista. */
const totals = computed(() => props.m.planned.flatMap((w) => {
  const n = props.m.plannedMinutes?.get(w.weekStart);
  return n === undefined ? [] : [{ start: w.weekStart, date: formatDate(w.from, false), hours: hoursText(n) }];
}));

/** Solo quelle che si vedono: cambiando periodo le altre aspettano. */
const fixed = computed(() => Object.values(props.m.targets.own).flatMap((x) => Object.keys(x ?? {})).filter((start) => props.m.planned.some((w) => w.weekStart === start)).length);
/** PCoach ha acceso qualcosa da solo: si vede senza cercarlo. Scelto all'apertura, poi lo apre e lo chiude il coach. */
const chosenForYou = ref(props.m.canGoOn || (props.m.targets.comeback && !props.m.targets.comebackOwn));
const returning = computed(() => new Intl.ListFormat("it").format((Object.keys(props.m.absent.returns) as Discipline[]).map((d) => disciplineLabel(d).toLowerCase())));
const restarting = computed(() => props.m.restart && props.m.canRestart && props.m.scoped !== "quality");
const on = computed(() => [
  restarting.value || (props.m.canGoOn && !props.m.targets.goOn && props.m.scoped !== "quality") ? "ciclo da carico 1" : "", props.m.targets.comeback && props.m.scoped !== "quality" ? "rientro prudente" : "",
  fixed.value && props.m.scoped !== "quality" ? (fixed.value === 1 ? "1 valore fissato" : `${fixed.value} valori fissati`) : ""
].filter(Boolean).join(", "));
function free() {
  for (const d of Object.keys(props.m.targets.own) as Discipline[]) delete props.m.targets.own[d];
}
async function restartAll() {
  if (await confirmDialog("Ricominciare da capo? Periodo, minuti, nota e sedute da tenere tornano quelli proposti.", { confirmLabel: "Ricomincia", cancelLabel: "Continua così" })) props.m.reset();
}
const longPause = computed(() => (props.m.levelEdited ? "" : (Object.keys(props.m.absent.returns) as Discipline[]).filter((d) => !props.m.targets.level[d] && props.m.absent.returns[d]!.some((r) => r.long)).map((d) => disciplineLabel(d).toLowerCase()).join(", ")));
const light = computed(() => 100 - settings.savedLoadRules.light_pct);
</script>

<template>
  <div class="nx-choices-side">
    <div v-if="m.waiting" class="nx-alert"><b>C'è una proposta da leggere</b><p><button type="button" class="nx-link" @click="m.backToProposal()">Torna alla proposta</button></p></div>
    <div v-if="m.raceNote" class="nx-alert"><b>Gare cambiate</b><p>{{ m.raceNote }}</p></div>
    <div v-if="m.raceDay.length" class="nx-alert">
      <b>{{ m.raceDay.map((w) => `«${w.title}», ${formatDate(w.planned_date, false)}`).join("; ") }}: quel giorno c'è una gara</b>
      <p>I soli minuti non {{ m.raceDay.length === 1 ? "la tolgono" : "le tolgono" }}. <button type="button" class="nx-link" @click="m.scope = 'all'">Rifai tutto</button></p>
    </div>
    <div v-if="m.replan && m.planOver" class="nx-alert"><b>Dopo domenica il piano finisce</b><p><button type="button" class="nx-link" @click="m.switchToContinue()">Prosegui il piano</button></p></div>
    <div v-if="m.absencesUnread" class="nx-alert"><b>Non riesco a leggere assenze e limiti</b><p>Il piano non ne terrebbe conto. <button type="button" class="nx-link" @click="absences.refresh()">Riprova</button></p></div>
    <div v-if="longPause" class="nx-alert"><b>Pausa lunga: scegli il livello</b><p>Dopo quattro settimane ferme i minuti di prima non valgono più ({{ longPause }}).</p></div>
    <div v-if="m.oldThreshold" class="nx-alert"><b>{{ m.oldThreshold.text }}</b><p>Zone, passi e watt partono da lì. <button type="button" class="nx-link" @click="emit('go-profile', 'sec-soglie', m.oldThreshold!.sport)">Apri le soglie</button></p></div>
    <div v-if="m.patternMissing" class="nx-alert"><b>Schema di carico non riconosciuto</b><p>Le settimane restano senza fase e i minuti li decide Claude. <button type="button" class="nx-link" @click="emit('go-profile', 'sec-metodologia')">Scegli lo schema</button></p></div>

    <fieldset v-if="m.replan" class="nx-pick">
      <legend>Che cosa rifare
        <PopMenu kind="info" trigger-class="nx-info" label="Che cosa cambia">
          <template #trigger><Info :size="16" aria-hidden="true" /></template>
          <p>Tutto: Claude riscrive le settimane.</p>
          <p>Solo i minuti: PCoach allunga o accorcia le parti facili, senza Claude.</p>
          <p>Solo la qualità: Claude riscrive le sedute oltre la Z2; giorni e minuti restano.</p>
        </PopMenu>
      </legend>
      <div class="nx-choices"><label v-for="[v, text] in SCOPES" :key="v"><input v-model="m.scope" type="radio" name="piano-cosa" :value="v" /><span>{{ text }}</span></label></div>
    </fieldset>
    <div class="nx-plan-when">
      <label class="nx-field"><span>{{ m.replan ? "Dal" : "Primo giorno" }}</span><input type="date" :min="todayISO()" :value="m.fromDate" @change="m.setFromDate(($event.target as HTMLInputElement).value || m.fromDate); ($event.target as HTMLInputElement).value = m.fromDate" /></label>
      <fieldset class="nx-pick">
        <legend>Settimane</legend>
        <div class="nx-choices"><label v-for="n in WEEK_CHOICES" :key="n"><input v-model="m.weeks" type="radio" name="piano-settimane" :value="n" /><span>{{ n }}</span></label></div>
      </fieldset>
    </div>

    <fieldset v-if="m.usual && m.scoped === 'all'" class="nx-pick">
      <legend>Settimana tipo
        <PopMenu kind="info" trigger-class="nx-info" label="Le settimane tipo">
          <template #trigger><Info :size="16" aria-hidden="true" /></template>
          <p>Giorni, tempi e sport di ogni settimana, dalla Disponibilità.</p>
          <p>PCoach propone quella che la settimana ha già, o quella della stessa settimana del ciclo prima.</p>
        </PopMenu>
      </legend>
      <div v-for="w in m.planned" :key="w.weekStart" class="nx-usual-week" role="radiogroup" :aria-label="`Settimana ${fromTo(w.weekStart, 'del')}`">
        <span>{{ formatDate(w.from, false) }}</span>
        <div class="nx-choices"><label v-for="n in USUAL" :key="n"><input type="radio" :name="`piano-tipo-${w.weekStart}`" :value="n" :checked="w.usual === n" @change="m.setUsual(w.weekStart, n)" /><span>{{ m.usualText[n] }}</span></label></div>
      </div>
    </fieldset>

    <p v-if="m.after.length && !m.candidates.length" class="nx-note">Dopo {{ fromTo(m.endDate, "il") }} non cambia nulla.</p>

    <section v-if="m.scoped !== 'quality' && m.disciplines.length && m.phases.length" aria-labelledby="piano-livello">
      <h3 id="piano-livello">Una settimana di carico
        <PopMenu kind="info" trigger-class="nx-info" label="Da dove vengono i minuti">
          <template #trigger><Info :size="16" aria-hidden="true" /></template>
          <p>I minuti di una settimana piena, lungo compreso: PCoach calcola le altre dalle fasi.</p>
          <template v-if="!m.levelEdited"><p v-for="n in m.level.notes" :key="n">{{ n }}</p><p v-for="n in m.level.sums" :key="n">{{ n }}</p></template>
          <p v-if="m.targets.level.running && !m.runsKnown">Nessuna corsa nei 30 giorni prima: il lungo non ha un tetto.</p>
        </PopMenu>
      </h3>
      <dl v-if="totals.length" class="nx-effect" aria-live="polite"><div v-for="t in totals" :key="t.start"><dt>{{ t.date }}</dt><dd>{{ t.hours }}</dd></div></dl>
      <ul class="nx-levels">
        <li v-for="l in levels" :key="l.sport">
          <div><b><component :is="disciplineIcon(l.sport)" :size="19" aria-hidden="true" />{{ disciplineLabel(l.sport) }}</b><button type="button" class="nx-link" :aria-label="`${disciplineLabel(l.sport)}, minuti, sedute e lungo: ${l.text}`" @click="emit('sport', l.sport)">{{ l.text }}</button></div>
          <div v-if="l.total !== null" class="nx-stepper" role="group" :aria-label="`${disciplineLabel(l.sport)}, minuti a settimana`">
            <button type="button" :aria-label="`${disciplineLabel(l.sport)}, 10 minuti in meno`" :disabled="l.total <= STEP" @click="step(l.sport, -STEP)"><Minus :size="20" aria-hidden="true" /></button>
            <output aria-live="polite">{{ hoursText(l.total) }}</output>
            <button type="button" :aria-label="`${disciplineLabel(l.sport)}, 10 minuti in più`" @click="step(l.sport, STEP)"><Plus :size="20" aria-hidden="true" /></button>
          </div>
          <span v-else class="nx-gray">{{ m.scoped === "minutes" ? "come ora" : "decide Claude" }}</span>
        </li>
      </ul>
      <p v-for="i in m.minutesIssues" :key="i" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />{{ i }}</p>
    </section>

    <label v-if="m.scoped !== 'minutes'" class="nx-field"><span>{{ m.replan ? "Che cosa è cambiato" : "Indicazioni per Claude" }}</span><textarea v-model="m.reason" rows="2" placeholder="Facoltativo" aria-describedby="piano-nota"></textarea><small id="piano-nota" class="nx-note">Va a Claude: niente motivi di salute.</small></label>

    <p v-if="m.scoped === 'minutes' && !m.canGenerate && !m.raceDay.length" class="nx-note">Servono i minuti di almeno uno sport e una seduta da svolgere nel periodo.</p>
    <p v-if="m.scoped === 'quality' && !m.canGenerate" class="nx-note">Nel periodo non c'è qualità da riscrivere: scegli «Tutto» o cambia periodo.</p>

    <details class="nx-fold" :open="chosenForYou">
      <summary>Altre scelte<small v-if="on">{{ on }}</small></summary>
      <div class="nx-more-choices">
        <fieldset v-if="(m.canGoOn || m.targets.goOn) && m.scoped !== 'quality'" class="nx-pick">
          <legend>Dopo la pausa
            <PopMenu kind="info" trigger-class="nx-info" label="Il ciclo dopo una pausa"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>Con almeno 4 giorni di assenza e più di metà dei minuti persi la settimana è una pausa, e quella dopo riparte da carico 1.</p></PopMenu>
          </legend>
          <div class="nx-choices">
            <label><input v-model="m.targets.goOn" type="radio" name="piano-pausa" :value="undefined" /><span>Riparte da carico 1</span></label>
            <label><input v-model="m.targets.goOn" type="radio" name="piano-pausa" :value="true" /><span>Prosegue</span></label>
          </div>
        </fieldset>
        <fieldset v-else-if="m.canRestart && m.scoped !== 'quality'" class="nx-pick">
          <legend>Ciclo
            <PopMenu kind="info" trigger-class="nx-info" label="Il ciclo di carico e scarico"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>Di solito le settimane di carico e di scarico proseguono da dove erano arrivate. Lo schema si sceglie nella Scheda.</p></PopMenu>
          </legend>
          <div class="nx-choices">
            <label><input v-model="m.restart" type="radio" name="piano-ciclo" :value="false" /><span>Prosegue</span></label>
            <label><input v-model="m.restart" type="radio" name="piano-ciclo" :value="true" /><span>Riparte da carico 1</span></label>
          </div>
          <p v-if="restarting && m.after.length" class="nx-note">Le settimane dopo {{ fromTo(m.endDate, "il") }} tengono le fasi di prima.</p>
        </fieldset>
        <div v-if="m.scoped !== 'quality' && m.phases.length" class="nx-check-line"><label class="nx-check"><input type="checkbox" role="switch" :checked="m.targets.comeback" @change="m.setComeback(($event.target as HTMLInputElement).checked)" />Rientro prudente</label>
          <PopMenu kind="info" trigger-class="nx-info" label="Rientro prudente"><template #trigger><Info :size="16" aria-hidden="true" /></template><p>Riparte dal {{ light }}% senza qualità e torna ai tuoi minuti con al massimo il {{ settings.savedLoadRules.comeback_growth_pct }}% in più a settimana. La palestra non cambia.</p><p v-if="m.absent.days">Pausa di {{ m.absent.days }} giorni: riguarda {{ returning }}.</p></PopMenu>
        </div>
        <div class="nx-command-row">
          <button v-if="fixed && m.scoped !== 'quality'" type="button" class="nx-link" @click="free">Togli i minuti fissati</button>
          <button v-if="m.scoped !== 'minutes' && settings.hasClaudeKey" type="button" class="nx-link" :disabled="m.starting || !m.canGenerate" @click="m.generate(true)">Usa Claude a mano</button>
          <button v-if="m.touched" type="button" class="nx-link" @click="restartAll">Ricomincia da capo</button>
          <button type="button" class="nx-link" @click="guide.open('piano')">Come si fa un piano</button>
        </div>
      </div>
    </details>
  </div>
</template>
