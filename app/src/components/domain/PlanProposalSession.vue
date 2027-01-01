<script setup lang="ts">
// Una seduta della proposta (ADR 0094): com'e', com'era, e i ritocchi del coach. Giorno, durata e nota si salvano con la
// proposta; nel piano non cambia nulla finche' non si applica.
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ChevronLeft, ChevronRight, CircleAlert, Minus, Plus } from "lucide-vue-next";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import type { PlanMaker } from "../../composables/usePlanMaker";
import { disciplineIcon, formatLongDate, todayISO } from "../../constants";
import { finalOf, wasText, type PlanItem } from "../../domain/planView";
import { stepMinutes, withEdit, type SessionEdit } from "../../domain/proposalEdit";
import { dayText, hoursText, mainWork, minutesOf } from "../../domain/sessionText";
import { useSettingsStore } from "../../stores/settings";
import SessionParts from "./SessionParts.vue";
import SessionShape from "./SessionShape.vue";

const props = defineProps<{ m: PlanMaker; item: PlanItem; /** «Qualità 1 di 12». */ place: string; previous: string | null; next: string | null }>();
const emit = defineEmits<{ (e: "open", key: string): void; (e: "back"): void }>();
const settings = useSettingsStore();

const i = computed(() => props.item);
const gone = computed(() => !finalOf(i.value));
const w = computed(() => finalOf(i.value) ?? i.value.old ?? i.value.aside!);
const minutes = computed(() => minutesOf(w.value, props.m.pace));
const was = computed(() => (i.value.kind === "replace" ? wasText(i.value.old!, i.value.neu!, props.m.pace) : ""));
const scale = computed(() => Math.max(minutes.value, was.value ? minutesOf(i.value.old!, props.m.pace) : 0, 1));
const state = computed(() => {
  const x = i.value;
  if (x.kind === "remove") return "tolta";
  if (x.kind === "out") return "esclusa";
  if (x.kind === "add") return props.m.candidates.length ? "nuova" : "";
  if (x.kind === "replace") return was.value;
  return x.aside || x.stayed ? "resta quella di ora" : "resta com'è";
});

// ---------- Ritocchi: solo a una seduta scritta da Claude, nel piano intero ----------
const all = computed(() => props.m.scoped === "all");
const index = computed(() => i.value.index);
const mine = computed(() => (index.value === null ? undefined : props.m.edits.sessions[index.value]));
const written = computed(() => (index.value === null ? undefined : props.m.proposal?.written.get(index.value)));
/** Minuti scritti da Claude, se PCoach li ha portati a quelli decisi dal coach. */
const claude = computed(() => (i.value.neu && written.value ? props.m.proposal?.before.get(written.value) : undefined));
const editable = computed(() => all.value && !!i.value.neu && !!written.value);
function change(patch: SessionEdit) {
  if (index.value !== null) props.m.edits = withEdit(props.m.edits, index.value, patch);
}
const changed = computed(() => editable.value && !!mine.value && (mine.value.date !== undefined || mine.value.minutes !== undefined || mine.value.notes !== undefined));

const week = computed(() => Array.from({ length: 7 }, (_, n) => addDaysISO(weekStartISO(w.value.planned_date), n)));
const inside = (d: string) => d >= props.m.fromDate && d <= props.m.endDate && d >= todayISO();
const moveTo = (d: string) => change({ date: d === written.value!.planned_date ? undefined : d });

const stepTo = (direction: 1 | -1) => (editable.value ? stepMinutes(written.value!, mine.value?.minutes, direction, settings.savedLoadRules, props.m.pace) : null);
const less = computed(() => stepTo(-1));
const more = computed(() => stepTo(1));

const note = ref(w.value.notes_for_athlete ?? "");
let timer: ReturnType<typeof setTimeout> | undefined;
/** true se c'era qualcosa da consegnare. */
function saveNote(): boolean {
  if (timer === undefined) return false;
  clearTimeout(timer);
  timer = undefined;
  change({ notes: note.value.trim() === (written.value?.notes_for_athlete ?? "").trim() ? undefined : note.value.trim() });
  return true;
}
function onNote() {
  clearTimeout(timer);
  timer = setTimeout(saveNote, 400);
}
// Salvata senza spazi in fondo: mentre si scrive il campo resta com'e'.
watch(() => w.value.notes_for_athlete, (now) => { if (timer === undefined && note.value.trim() !== (now ?? "").trim()) note.value = now ?? ""; });
onMounted(() => props.m.onFlush(saveNote));
onBeforeUnmount(() => { saveNote(); props.m.onFlush(null); });

// ---------- Tenere quella di ora, escludere, rimettere ----------
const button = computed((): { text: string; run: () => void } | null => {
  const x = i.value;
  const m = props.m;
  if (m.scoped === "quality") {
    if (x.neu) return { text: "Tieni quella di ora", run: () => m.toggleSkip(x.old!.id) };
    return x.aside ? { text: "Rimetti quella nuova", run: () => m.toggleSkip(x.old!.id) } : null;
  }
  if (m.scoped === "minutes") {
    if (x.neu) return { text: "Tieni quella di ora", run: () => { m.keep[x.old!.id] = true; } };
    return x.old && m.keep[x.old.id] && !x.old.completed_at && !(x.old as { locked?: boolean }).locked ? { text: "Rimetti quella nuova", run: () => { m.keep[x.old!.id] = false; } } : null;
  }
  if (x.kind === "replace") return { text: "Tieni quella di ora", run: () => change({ out: x.old!.id }) };
  if (x.kind === "add") return { text: "Escludi", run: () => change({ out: "" }) };
  if (x.aside) return { text: x.kind === "out" ? "Rimettila" : "Rimetti quella nuova", run: () => change({ out: undefined }) };
  if (x.kind === "remove") return { text: "Tieni quella di ora", run: () => { m.edits = { ...m.edits, stay: [...m.edits.stay, x.old!.id] }; } };
  return x.stayed ? { text: "Toglila", run: () => { m.edits = { ...m.edits, stay: m.edits.stay.filter((id) => id !== x.old!.id) }; } } : null;
});
const act = () => { saveNote(); button.value?.run(); };
</script>

<template>
  <article class="nx-session" :aria-label="w.title">
    <div class="nx-session-nav">
      <button type="button" class="nx-back" @click="emit('back')"><ChevronLeft :size="20" aria-hidden="true" />Proposta</button>
      <button type="button" class="nx-arrow" aria-label="Seduta prima" :disabled="!previous" @click="previous && emit('open', previous)"><ChevronLeft :size="20" aria-hidden="true" /></button>
      <button type="button" class="nx-arrow" aria-label="Seduta dopo" :disabled="!next" @click="next && emit('open', next)"><ChevronRight :size="20" aria-hidden="true" /></button>
    </div>
    <h2 :class="{ removed: gone }"><component :is="disciplineIcon(w.discipline)" :size="25" aria-hidden="true" />{{ w.title }}</h2>
    <p class="nx-session-facts small"><span class="nx-gray">{{ place }}</span><b v-if="state">{{ state }}</b></p>
    <p class="nx-session-facts"><span>{{ formatLongDate(w.planned_date) }}</span><b>{{ hoursText(minutes) }}</b><span v-if="mainWork(w, m.pace)">{{ mainWork(w, m.pace) }}</span><span v-if="claude !== undefined" class="nx-gray">Claude: {{ hoursText(claude) }}</span></p>
    <p v-if="i.issue" class="nx-reason"><CircleAlert :size="20" aria-hidden="true" />{{ i.issue }}</p>

    <SessionShape :workout="w" :was="was ? i.old : null" :scale="scale" :pace="m.pace" :height="170" :hollow="gone" fit />
    <SessionParts :athlete-id="m.athleteId" :workout="w" :pace="m.pace" />
    <p v-if="w.objective" class="nx-text">{{ w.objective }}</p>
    <p v-if="!editable && w.notes_for_athlete" class="nx-text">«{{ w.notes_for_athlete }}»</p>

    <div class="nx-commands">
      <template v-if="editable">
        <label class="nx-field nx-athlete-note"><span>Nota per l'atleta</span><textarea v-model="note" rows="2" @input="onNote" @blur="saveNote"></textarea></label>
        <fieldset class="nx-days">
          <legend>Giorno</legend>
          <label v-for="d in week" :key="d"><input type="radio" name="giorno-proposta" :value="d" :checked="d === w.planned_date" :disabled="!inside(d)" @change="moveTo(d)" /><span>{{ dayText(d).split(" ")[0] }}<b>{{ dayText(d).split(" ")[1] }}</b></span></label>
        </fieldset>
        <div v-if="less || more" class="nx-stepper" role="group" aria-label="Durata">
          <span>Durata</span>
          <button type="button" aria-label="Accorcia" :disabled="!less" @click="less && change({ minutes: less.minutes })"><Minus :size="20" aria-hidden="true" /></button>
          <output aria-live="polite">{{ hoursText(minutes) }}</output>
          <button type="button" aria-label="Allunga" :disabled="!more" @click="more && change({ minutes: more.minutes })"><Plus :size="20" aria-hidden="true" /></button>
        </div>
      </template>
      <div v-if="button || changed" class="nx-command-row">
        <button v-if="button" type="button" class="nx-button" @click="act">{{ button.text }}</button>
        <button v-if="changed" type="button" class="nx-link" @click="change({ date: undefined, minutes: undefined, notes: undefined })">Rimetti quella di Claude</button>
      </div>
    </div>
  </article>
</template>
