<script setup lang="ts">
// Un'assenza o un limite, in due passi (ADR 0097): i giorni, poi «Che cosa cambia» con una proposta per ogni seduta. Niente cambia
// finche' il coach non conferma; l'invio lo fa il riepilogo di sempre (SendReviewDialog).
import { computed, nextTick, reactive, ref } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { ArrowRight, CircleAlert, Info, X } from "../ui/icons";
import type { AbsenceKind, TimeOff } from "@shared/workouts/absences.ts";
import { absenceToSend, type FoundAbsence } from "@shared/workouts/absenceEvent.ts";
import { addDaysISO, dayKey, weekStartISO } from "@shared/workouts/calendar.ts";
import { weekMetaOf } from "@shared/workouts/planWeek.ts";
import type { Discipline } from "@shared/workouts/structure.ts";
import { absenceItems, absenceRows, daysSpan, KIND_LABELS, limitText, minutesAfter, racesInside, restoredMinutes, restoreRows, type AbsenceChoice, type AbsenceRow, type RestoreRow, type ToSend } from "../../domain/absenceChanges";
import { isDayIssue, rulesFor } from "../../domain/availability";
import { usualFinder } from "../../domain/usualWeeks";
import { raceEvents } from "../../domain/planWeeks";
import { dayText, hoursText, minutesOf } from "../../domain/sessionText";
import { isActiveStatus } from "../../domain/regeneration";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { previewWeek } from "../../services/intervalsSync";
import { useAbsencesStore } from "../../stores/absences";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { useModalFocus } from "../../composables/useModalFocus";
import { useToday } from "../../composables/useToday";
import { showToast } from "../../composables/useToast";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";
import PopMenu from "../ui/PopMenu.vue";

const props = defineProps<{
  athleteId: string;
  /** Un limite vale per uno sport, e puo' riguardarne solo una parte. */
  limit?: boolean;
  /** L'assenza o il limite da cambiare. */
  rowId?: string | null;
  start?: string | null;
  /** Da una segnalazione dell'atleta: l'ultimo giorno e il tipo (ADR 0103). */
  end?: string | null;
  kind?: AbsenceKind | null;
  /** Scritta dall'atleta sul suo calendario. */
  found?: FoundAbsence | null;
}>();
const emit = defineEmits<{ (e: "close"): void; /** Salvata: le sedute da mandare, e il periodo che toccano. */ (e: "saved", send: ToSend | null): void }>();
const store = useWorkoutsStore();
const absences = useAbsencesStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const today = useToday();

const old = props.limit ? null : absences.absences.find((a) => a.id === props.rowId) ?? null;
const oldLimit = props.limit ? absences.limits.find((l) => l.id === props.rowId) ?? null : null;
const exists = !!(old ?? oldLimit);
const first = props.found ?? old ?? oldLimit;
const sports = (athletes.athletes[props.athleteId]?.disciplines ?? []).map((d) => d.sport as Discipline);
const form = reactive({
  kind: (old ?? props.found)?.kind ?? props.kind ?? ("away" as AbsenceKind),
  // Un limite chiede sempre fino a quando: la data la sceglie il coach.
  start: first?.start_date ?? props.start ?? today.value, end: first?.end_date ?? (props.limit ? "" : props.end ?? props.start ?? today.value),
  train: old?.max_minutes ? "some" : "no", minutes: (old?.max_minutes ?? 45) as unknown,
  sports: oldLimit?.disciplines ?? (sports.length === 1 ? [...sports] : ([] as Discipline[])), part: !oldLimit || oldLimit.avoid ? "part" : "all", avoid: oldLimit?.avoid ?? ""
});
const errors = reactive<{ start?: string; end?: string; minutes?: string; sports?: string; avoid?: string }>({});
const step = ref<"days" | "changes">("days");
const removing = ref(false);
const busy = ref(false);
const message = ref("");
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
useModalFocus(root, () => { if (!busy.value) emit("close"); }, heading);
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || !busy.value);
onBeforeRouteLeave(() => !busy.value);

const profile = computed(() => athletes.athletes[props.athleteId]);
const name = computed(() => profile.value?.identity?.nome?.trim() || "l'atleta");
const pace = computed(() => athletes.paceContexts[props.athleteId] ?? null);
const hasKey = computed(() => !!profile.value?.integrations?.intervals_icu_api_key?.trim());
/** Le altre assenze e i limiti: senza quella che si sta cambiando. */
const others = computed<TimeOff>(() => { const off = absences.offOf(props.athleteId); return { limits: off.limits.filter((l) => l.id !== oldLimit?.id), absences: off.absences.filter((a) => a.id !== old?.id) }; });
/** Un limite su una parte dello sport: PCoach non sa quali sedute la contengono. */
const partOnly = computed(() => !!props.limit && form.part === "part");
const maxMinutes = computed(() => (!props.limit && form.train === "some" ? Number(form.minutes) : null));
const span = computed(() => daysSpan(form.start, form.end));
const title = computed(() => (step.value === "days" ? (props.limit ? (exists ? "Limite" : "Aggiungi limite") : exists ? `Assenza di ${name.value}` : "Aggiungi assenza") : "Che cosa cambia"));

function check(): boolean {
  const clash = !props.limit && others.value.absences.find((a) => a.start_date <= form.end && a.end_date >= form.start);
  const minutes = Number(form.minutes);
  errors.start = !form.start ? "Serve il primo giorno." : form.end >= form.start && clash ? `C'è già: ${daysSpan(clash.start_date, clash.end_date)}.` : undefined;
  errors.end = !form.end ? (props.limit ? "Serve una scadenza." : "Serve l'ultimo giorno.") : form.end < form.start ? "Viene prima di «Dal»." : undefined;
  errors.minutes = !props.limit && form.train === "some" && !(Number.isInteger(minutes) && minutes >= 10 && minutes <= 600) ? "Da 10 a 600 minuti." : undefined;
  errors.sports = props.limit && !form.sports.length ? "Scegli lo sport." : undefined;
  errors.avoid = partOnly.value && !form.avoid.trim() ? "Scrivi che cosa evitare." : undefined;
  return !Object.values(errors).some(Boolean);
}

const rows = ref<AbsenceRow<WorkoutRecord>[]>([]);
const restores = ref<RestoreRow<WorkoutRecord>[]>([]);
async function toChanges(remove = false) {
  if (busy.value) return;
  if (!remove && !check()) {
    await nextTick();
    root.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    return;
  }
  form.avoid = form.avoid.trim();
  removing.value = remove;
  message.value = "";
  // La seduta di oggi puo' essere gia' svolta: si legge prima di proporre di toglierla.
  if (hasKey.value && !remove && !partOnly.value && form.start <= today.value && form.end >= today.value) {
    busy.value = true;
    await previewWeek(props.athleteId, weekStartISO(today.value));
    await store.reload();
    busy.value = false;
  }
  const mine = store.workouts as WorkoutRecord[];
  const rules = rulesFor(profile.value?.constraints), usual = usualFinder(profile.value?.constraints, store.plans, store.workouts);
  rows.value = remove || partOnly.value ? [] : absenceRows({
    absence: { ...(props.rowId ? { id: props.rowId } : {}), kind: props.limit ? "injury" : form.kind, start_date: form.start, end_date: form.end, max_minutes: maxMinutes.value, wasMax: old ? old.max_minutes : oldLimit && !oldLimit.avoid ? null : undefined, ...(props.limit ? { disciplines: form.sports } : {}) },
    workouts: mine, today: today.value, off: others.value, isOpen: (d) => rules(usual(weekStartISO(d)))[dayKey(d)]?.available !== false, rules: settings.savedLoadRules, pace: pace.value
  });
  const was = old ?? (oldLimit && { id: oldLimit.id, kind: "injury" as const });
  restores.value = was ? restoreRows({ absence: was, now: remove || partOnly.value ? null : { start_date: form.start, end_date: form.end }, workouts: mine, today: today.value, off: others.value, rules: settings.savedLoadRules, reducedOn: (monday) => weekMetaOf(store.plans, monday)?.reduced, pace: pace.value }) : [];
  step.value = "changes";
  await nextTick();
  heading.value?.focus();
}

// ---------- Le scelte ----------
const keyOf = (c: AbsenceChoice) => (typeof c === "string" ? c : `move:${c.move}`);
const optionsOf = (r: AbsenceRow): [string, string][] => [
  ...(r.shortTo !== null ? [["shorten", hoursText(r.shortTo)] as [string, string]] : []), ...(r.easyTo !== null ? [["easy", `facile, ${hoursText(r.easyTo)}`] as [string, string]] : []),
  ["remove", "Togli"], ["keep", "Tieni"], ...r.moveTo.map((d): [string, string] => [`move:${d}`, `Sposta a ${dayText(d)}`])
];
const restoreOptions = (r: RestoreRow): [string, string][] => [...(r.short ? [["short", `Rimetti corta, ${hoursText(restoredMinutes(r, pace.value, "short"))}`] as [string, string]] : []), ["restore", "Rimetti"], ["easy", "Rimetti facile"], ["leave", "Lascia tolta"]];
const choose = (r: AbsenceRow, v: string) => { r.choice = v.startsWith("move:") ? { move: v.slice(5) } : (v as AbsenceChoice); };
const nameOf = (w: WorkoutRecord) => `${w.title}, ${dayText(w.planned_date)}`;

/** Una parte per settimana, con il totale prima e dopo. */
const weeks = computed(() => [...new Set([...rows.value.map((r) => r.workout), ...restores.value.map((r) => r.workout)].map((w) => weekStartISO(w.planned_date)))].sort().map((monday) => {
  const inWeek = (w: { planned_date: string }) => weekStartISO(w.planned_date) === monday;
  const mine = rows.value.filter((r) => inWeek(r.workout));
  const back = restores.value.filter((r) => inWeek(r.workout));
  const before = (store.workouts as WorkoutRecord[]).filter((w) => isActiveStatus(w.status) && inWeek(w)).reduce((t, w) => t + minutesOf(w, pace.value), 0);
  const after = before + mine.reduce((t, r) => t + minutesAfter(r) - r.before, 0) + back.reduce((t, r) => t + restoredMinutes(r, pace.value), 0);
  return { monday, rows: mine, back, before: hoursText(before), after: hoursText(after), same: Math.round(before) === Math.round(after) };
}));
const races = computed(() => (removing.value ? [] : racesInside(raceEvents(profile.value?.goals?.target_events), { start_date: form.start, end_date: form.end }, today.value)));
/** Con un limite su una parte le sedute di quello sport si guardano una per una: decide il coach. */
const toLook = computed(() => (!partOnly.value || removing.value ? [] : (store.workouts as WorkoutRecord[]).filter((w) => isActiveStatus(w.status) && !w.completed_at && form.sports.includes(w.discipline as Discipline) && w.planned_date >= today.value && w.planned_date >= form.start && w.planned_date <= form.end)));
/** Sedute passate senza attivita' in quei giorni: non contano piu' fra quelle da fare. */
const past = computed(() => (removing.value || props.limit || form.train === "some" ? 0 : (store.workouts as WorkoutRecord[]).filter((w) => w.status === "approved" && !w.completed_at && !w.absence_id && w.planned_date < today.value && w.planned_date >= form.start && w.planned_date <= form.end).length));
const onCalendar = computed(() => !props.limit && hasKey.value && (removing.value ? old?.remote_event_id != null && !old.adopted : form.end > form.start && form.end >= today.value));
const touchesToday = computed(() => rows.value.some((r) => !r.done && r.choice !== "keep" && r.workout.planned_date === today.value));

async function save() {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  const id = old?.id ?? oldLimit?.id ?? crypto.randomUUID();
  const items = absenceItems({ absenceId: id, rows: rows.value, restores: restores.value, rules: settings.savedLoadRules, pace: pace.value, freeSlot: (d, w, given) => store.freeSlot(d, w, given), isDayIssue, wasSent: (w) => !!store.syncRows[w] });
  // Una bozza l'atleta non l'ha mai avuta: si cambia, ma non si manda da qui.
  const only = items.filter((i) => i.status === "approved" || store.byId(i.id)?.status === "approved").map((i) => i.id);
  const touched = [...new Set([form.start, form.end, ...items.flatMap((i) => [i.planned_date, store.byId(i.id)?.planned_date ?? i.planned_date])])].sort();
  const res = await absences.save({
    athleteId: props.athleteId, create: !exists, remove: removing.value, items, note: `${props.limit ? "Limite" : "Assenza"}${removing.value ? (props.limit ? " tolto" : " tolta") : `, ${span.value}`}`,
    ...(props.limit ? { limit: { id, disciplines: form.sports, avoid: partOnly.value ? form.avoid : null, start_date: form.start, end_date: form.end } } : { absence: { id, kind: form.kind, start_date: form.start, end_date: form.end, max_minutes: maxMinutes.value, ...(props.found ? { remote_event_id: props.found.id } : {}) } })
  });
  busy.value = false;
  if (!res.ok) {
    message.value = res.message;
    step.value = "days";
    return;
  }
  const waiting = absences.absences.some((a) => a.id === id && absenceToSend(a, today.value));
  showToast(props.limit ? (removing.value ? "Limite tolto." : "Limite segnato.") : removing.value ? "Assenza tolta." : "Assenza segnata.");
  emit("saved", hasKey.value && (only.length || waiting) ? { from: touched[0], to: touched.at(-1)!, only } : null);
}
</script>

<template>
  <div class="nx-veil" @click.self="!busy && emit('close')">
    <div ref="root" class="nx-dialog nx-absence" role="dialog" aria-modal="true" aria-labelledby="absence-title">
      <header>
        <h2 id="absence-title" ref="heading" tabindex="-1">{{ title }}</h2>
        <button v-if="!busy" type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <p v-if="message" class="nx-recheck" role="alert"><CircleAlert :size="20" aria-hidden="true" />{{ message }}</p>

      <div v-if="step === 'days'" class="nx-absence-form">
        <template v-if="limit">
          <fieldset class="nx-pick">
            <legend>Sport</legend>
            <div class="nx-choices"><label v-for="s in sports" :key="s"><input v-model="form.sports" type="checkbox" :value="s" :aria-invalid="!!errors.sports" /><span>{{ disciplineLabel(s) }}</span></label></div>
            <p v-if="errors.sports" class="nx-wrong">{{ errors.sports }}</p>
          </fieldset>
          <fieldset class="nx-pick">
            <legend>Evita</legend>
            <div class="nx-choices"><label><input v-model="form.part" type="radio" name="evita" value="part" /><span>Solo una parte</span></label><label><input v-model="form.part" type="radio" name="evita" value="all" /><span>Tutto lo sport</span></label></div>
          </fieldset>
          <FormField v-if="form.part === 'part'" v-model="form.avoid as never" label="Che cosa evitare" placeholder="salite ripide" :maxlength="80" :error="errors.avoid"><InfoTip label="Che cosa scrivere" text="Scrivi che cosa evitare, non il motivo: Claude lo legge quando prepara un piano." /></FormField>
        </template>
        <fieldset v-else class="nx-pick">
          <legend>Tipo
            <PopMenu kind="info" trigger-class="nx-info" label="A che cosa serve il tipo">
              <template #trigger><Info :size="16" aria-hidden="true" /></template>
              <p>Basta sapere quando. Il tipo serve al rientro: con malattia e infortunio si riparte più piano.</p>
              <p>A Claude e sul calendario arriva solo «assente». Il tipo si cancella 90 giorni dopo la fine.</p>
            </PopMenu>
          </legend>
          <div class="nx-choices"><label v-for="(text, k) in KIND_LABELS" :key="k"><input v-model="form.kind" type="radio" name="tipo-assenza" :value="k" /><span>{{ text }}</span></label></div>
        </fieldset>
        <div class="nx-absence-days">
          <FormField v-model="form.start as never" label="Dal" type="date" :error="errors.start" @change="form.end && form.end < form.start && (form.end = form.start)" />
          <FormField v-model="form.end as never" label="Al" type="date" :min="form.start" :error="errors.end" />
        </div>
        <fieldset v-if="!limit" class="nx-pick">
          <legend>Si allena</legend>
          <div class="nx-choices"><label><input v-model="form.train" type="radio" name="si-allena" value="no" /><span>No</span></label><label><input v-model="form.train" type="radio" name="si-allena" value="some" /><span>Poco</span></label></div>
        </fieldset>
        <FormField v-if="!limit && form.train === 'some'" v-model="form.minutes as never" label="Minuti al giorno" type="number" unit="min" :error="errors.minutes" />
      </div>

      <template v-else>
        <p v-if="limit">{{ removing ? "Non vale più: " : "" }}{{ limitText({ disciplines: form.sports, avoid: partOnly ? form.avoid : null }) }}, {{ span }}</p>
        <p v-else>{{ removing ? `${name} non è più assente, ${span}` : form.train === "some" ? `Al massimo ${form.minutes} min al giorno, ${span}` : `${name} è assente, ${span}` }}</p>
        <section v-if="toLook.length" class="nx-absence-week">
          <h3>{{ toLook.length === 1 ? "1 seduta da guardare" : `${toLook.length} sedute da guardare` }}<InfoTip label="Perché guardarle" text="PCoach non sa che cosa contengono: restano come sono, e le cambi tu dalla Settimana." /></h3>
          <ul class="nx-absence-rows"><li v-for="w in toLook.slice(0, 6)" :key="w.id"><p class="nx-line-title"><component :is="disciplineIcon(w.discipline)" :size="19" aria-hidden="true" />{{ w.title }}</p><p class="nx-note">{{ dayText(w.planned_date) }}, {{ hoursText(minutesOf(w, pace)) }}</p></li></ul>
          <p v-if="toLook.length > 6" class="nx-note">{{ toLook.length === 7 ? "e un'altra" : `e altre ${toLook.length - 6}` }}</p>
        </section>
        <p v-else-if="!weeks.length" class="nx-note">{{ removing ? "Nessuna seduta da rimettere." : "Nessuna seduta in quei giorni." }}</p>
        <section v-for="g in weeks" :key="g.monday" class="nx-absence-week">
          <h3 v-if="weeks.length > 1">{{ daysSpan(g.monday, addDaysISO(g.monday, 6)) }}</h3>
          <ul class="nx-absence-rows">
            <li v-for="r in g.rows" :key="r.workout.id">
              <div>
                <p class="nx-line-title"><component :is="disciplineIcon(r.workout.discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(r.workout.discipline) }}: </span>{{ r.workout.title }}</p>
                <p class="nx-note">{{ r.workout.planned_date === today ? "oggi" : dayText(r.workout.planned_date) }}, {{ hoursText(r.before) }}<template v-if="r.done">, già svolta: resta</template></p>
              </div>
              <FormField v-if="!r.done" :model-value="keyOf(r.choice)" :label="nameOf(r.workout)" bare type="select" :options="optionsOf(r)" @update:model-value="choose(r, $event)" />
            </li>
            <li v-for="r in g.back" :key="r.workout.id">
              <div>
                <p class="nx-line-title"><component :is="disciplineIcon(r.workout.discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(r.workout.discipline) }}: </span>{{ r.workout.title }}</p>
                <p class="nx-note">{{ dayText(r.workout.planned_date) }}, {{ hoursText(r.before) }}, era tolta</p>
              </div>
              <FormField v-model="r.choice as never" :label="nameOf(r.workout)" bare type="select" :options="restoreOptions(r)" />
            </li>
          </ul>
          <p v-if="!g.same" class="nx-total">Settimana <s>{{ g.before }}</s> <ArrowRight :size="16" aria-label="diventa" /> <b>{{ g.after }}</b></p>
        </section>
        <ul class="nx-absence-notes">
          <li v-for="r in races" :key="r.name + r.date">{{ r.name }}, {{ dayText(r.date) }}: resta in programma</li>
          <li v-if="past">{{ past === 1 ? "1 seduta passata non conta più" : `${past} sedute passate non contano più` }}</li>
          <li v-if="onCalendar">{{ removing ? "Via anche dal calendario" : form.train === "some" ? "Sul calendario: «Poco tempo»" : "Sul calendario: «Assente»" }}</li>
          <li v-if="touchesToday">Oggi: avvisa {{ name }}</li>
          <li v-if="removing && old?.max_minutes">Le sedute accorciate restano così: si cambiano dalla Settimana</li>
          <li v-if="!hasKey && rows.length">Senza la chiave Intervals.icu sul calendario non cambia niente</li>
        </ul>
      </template>

      <footer>
        <template v-if="step === 'days'">
          <button type="button" class="nx-button solid" :disabled="busy" @click="toChanges()">{{ busy ? "Leggo la seduta di oggi…" : "Rivedi" }}</button>
          <button v-if="exists" type="button" class="nx-button" :disabled="busy" @click="toChanges(true)">{{ limit ? "Togli il limite" : "Togli l'assenza" }}</button>
          <button v-else type="button" class="nx-button" :disabled="busy" @click="emit('close')">Annulla</button>
        </template>
        <template v-else>
          <button type="button" class="nx-button solid" :disabled="busy" @click="save">{{ busy ? "Salvo…" : hasKey && (rows.some((r) => !r.done) || onCalendar) ? "Conferma e invia" : "Conferma" }}</button>
          <button type="button" class="nx-button" :disabled="busy" @click="step = 'days'">Indietro</button>
        </template>
      </footer>
    </div>
  </div>
</template>
