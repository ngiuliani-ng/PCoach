<script setup lang="ts">
// "Sincronizza settimana" (ADR 0017): anteprima con lo stato remoto, scelte del coach per
// conflitti e rimozioni, esecuzione una seduta alla volta con esito per riga, nuovo tentativo
// solo sulle non riuscite. Nulla parte verso Intervals.icu finche' il coach non conferma.
import { computed, onMounted, ref } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import type { RemoteSnapshot, SyncOp, SyncOpKind } from "@shared/workouts/sync.ts";
import { changedRemotely, classifyWeek, isRunnable } from "@shared/workouts/sync.ts";
import { eventOf, waitsFor } from "../../domain/sendPlan";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { useWorkoutsStore } from "../../stores/workouts";
import { useAthletesStore } from "../../stores/athletes";
import { useModalFocus } from "../../composables/useModalFocus";
import { applyOperation, finishSend, previewWeek, type ApplyOp } from "../../services/intervalsSync";
import { disciplineIcon, disciplineLabel, formatDate, todayISO } from "../../constants";
import { Check, CloudUpload, LoaderCircle, RotateCcw, TriangleAlert, X } from "lucide-vue-next";

const props = defineProps<{ weekStart: string }>();
const emit = defineEmits<{ (e: "close"): void }>();

const store = useWorkoutsStore();
const athletes = useAthletesStore();
const root = ref<HTMLElement | null>(null);
const busyPhase = computed(() => phase.value === "running" || phase.value === "checking");
useModalFocus(root, () => { if (!busyPhase.value) emit("close"); });
// Durante l'invio a Intervals.icu il dialogo non si chiude, nemmeno con «indietro».
onBeforeRouteUpdate((to) => to.query.dialogo !== undefined || !busyPhase.value);
onBeforeRouteLeave(() => !busyPhase.value);

/** `checking`: rilettura prima di partire (ADR 0090). */
type Phase = "loading" | "error" | "preview" | "checking" | "running" | "done";
/** `changed`: l'atleta l'ha cambiata dopo l'anteprima. Riprovare non serve: si rilegge e si sceglie (ADR 0089). */
type Outcome = { state: "run" | "ok" | "ko"; text: string; warning?: string | null; changed?: boolean };
const phase = ref<Phase>("loading");
const loadError = ref("");
const ops = ref<SyncOp[]>([]);
const outcomes = ref<Record<string, Outcome>>({});
/** Fra l'anteprima e la conferma qualcosa e' cambiato: non e' partito nulla. */
const recheck = ref(false);
const weekEnd = computed(() => addDaysISO(props.weekStart, 6));

/** Operazioni della settimana com'e' adesso; null se non si e' potuta leggere (`loadError`). */
async function read(): Promise<SyncOp[] | null> {
  const res = await previewWeek(athletes.currentId!, props.weekStart);
  // La preview puo' aver registrato sedute svolte.
  if (res.ok) await store.reload();
  loadError.value = res.ok ? store.loadError : res.error;
  if (!res.ok || store.loadError) {
    phase.value = "error";
    return null;
  }
  return classify(res.data.remote, res.data.blocked ?? null, res.data.blocked_sweet_spot ?? null);
}
async function load() {
  phase.value = "loading";
  recheck.value = false;
  const list = await read();
  if (list) show(list);
}

/** Che cosa partirebbe per una seduta: se cambia fra anteprima e conferma, il coach riguarda. */
const signature = (op: SyncOp) => {
  const w = store.byId(op.workoutId);
  return [op.kind, op.detail, w?.revision, w?.planned_date].join("|");
};
let shown: Record<string, string> = {};
function show(list: SyncOp[]) {
  ops.value = list;
  shown = Object.fromEntries(list.map((o) => [o.workoutId, signature(o)]));
  outcomes.value = {};
  phase.value = "preview";
}

/** «Sincronizza»: si rilegge tutto, e se qualcosa da inviare e' cambiato non parte nulla (ADR 0090). */
async function confirm() {
  phase.value = "checking";
  const chosen = new Map(ops.value.map((o) => [o.workoutId, o.selected]));
  const acts = new Set(ops.value.filter(actionable).map((o) => o.workoutId));
  const list = await read();
  if (!list) return;
  const moved = (o: SyncOp) => shown[o.workoutId] !== signature(o);
  const now = new Set(list.filter(actionable).map((o) => o.workoutId));
  const changed = list.some((o) => actionable(o) && moved(o)) || [...acts].some((id) => !now.has(id));
  // Le scelte gia' fatte restano sulle righe rimaste uguali.
  for (const o of list) if (!moved(o) && chosen.has(o.workoutId)) o.selected = chosen.get(o.workoutId)!;
  recheck.value = changed;
  show(list);
  if (!changed) await run();
}
function classify(remote: RemoteSnapshot, blocked: string | null, sweetSpotBlocked: string | null): SyncOp[] {
  // Le sedute della settimana, piu' quelle spostate altrove il cui evento e' ancora in questa.
  const scope = store.workouts.filter((w) => {
    const row = store.syncRows[w.id];
    return (w.planned_date >= props.weekStart && w.planned_date <= weekEnd.value)
      || (row?.synced_date && row.synced_date >= props.weekStart && row.synced_date <= weekEnd.value && row.remote_event_id != null);
  });
  // Zone o soglie non allineate (ADR 0033): da creare e da aggiornare restano bloccate;
  // con la sola SS diversa, solo le sedute che la usano (ADR 0063).
  const list = classifyWeek(scope, store.syncRows, remote, blocked, sweetSpotBlocked, todayISO());
  // Rimozioni non preselezionate (ADR 0082): l'evento e' stato cambiato a mano, o la sostituta non e' sul calendario
  // e non parte nemmeno adesso. Il coach puo' sceglierle lo stesso.
  for (const op of list.filter((o) => o.kind === "delete")) {
    if (changedRemotely(store.syncRows[op.workoutId], eventOf(store.syncRows[op.workoutId], remote))) Object.assign(op, { detail: "changed", selected: false });
    else {
      const heir = waitsFor(workout(op.workoutId), store.byId, store.syncRows, remote.missingIds);
      if (heir && !list.some((o) => o.workoutId === heir && isRunnable(o))) Object.assign(op, { detail: "waiting", selected: false });
    }
  }
  return list;
}
onMounted(load);

const GROUPS: [SyncOpKind, string][] = [
  ["conflict", "Modificate su Intervals.icu"],
  ["remote_missing", "Sparite da Intervals.icu"],
  ["create", "Da creare"],
  ["update", "Da aggiornare"],
  ["delete", "Da rimuovere da Intervals.icu"],
  ["blocked", "Bloccate, da correggere"],
  ["skip_draft", "Non verranno inviate"],
  ["skip_past", "Giorno passato, non si inviano più"],
  ["same", "Già allineate"]
];
const groups = computed(() => GROUPS.map(([kind, label]) => ({ kind, label, items: ops.value.filter((o) => o.kind === kind) })).filter((g) => g.items.length));
const ACTIONS: SyncOpKind[] = ["conflict", "remote_missing", "create", "update", "delete"];
const actionable = (o: SyncOp) => ACTIONS.includes(o.kind);
const runnable = computed(() => ops.value.filter(isRunnable));
const deletions = computed(() => runnable.value.filter((o) => o.kind === "delete").length);
const failed = computed(() => ops.value.filter((o) => outcomes.value[o.workoutId]?.state === "ko"));
const mustReread = computed(() => failed.value.some((o) => outcomes.value[o.workoutId]?.changed));
const succeeded = computed(() => ops.value.filter((o) => outcomes.value[o.workoutId]?.state === "ok"));

function workout(id: string) {
  return store.byId(id)!;
}
function detail(op: SyncOp): string {
  const w = workout(op.workoutId);
  switch (op.kind) {
    case "create":
      return op.detail === "uncertain" ? "Il tentativo precedente non ha avuto risposta: prima di crearla controllo se esiste già, per non duplicarla."
        : op.detail === "retry" ? "Il tentativo precedente non è riuscito." : "Approvata, non ancora su Intervals.icu.";
    case "update": {
      if (op.detail === "moved") return "Spostata di data dopo l'invio.";
      if (op.detail === "retry") return "Il tentativo precedente non è riuscito.";
      if (op.detail === "format") return "PCoach la converte in modo diverso da quando è stata inviata: va inviata di nuovo.";
      const [from, to] = op.detail.split(":");
      return `Modificata dopo l'invio (versione ${from} → ${to}).`;
    }
    case "conflict": return "Su Intervals.icu è stata cambiata dopo l'ultimo invio.";
    case "remote_missing": return "Su Intervals.icu non esiste più: forse l'ha rimossa l'atleta.";
    case "delete":
      if (w.status === "approved" && op.detail !== "changed") {
        const day = store.syncRows[w.id]?.synced_date;
        return `${w.completed_at ? "Già svolta" : "Il suo giorno è passato"}, ma l'atleta la vede ancora${day && day !== w.planned_date ? ` ${dayText(day)}` : " sul calendario"}.`;
      }
      return op.detail === "changed" ? "Su Intervals.icu è stata cambiata dopo l'ultimo invio: se la rimuovi, quella modifica si perde."
        : op.detail === "waiting" ? "La sostituta non è ancora su Intervals.icu: se la rimuovi, l'atleta resta senza."
          : w.status === "superseded" ? "Sostituita da una rigenerazione." : "Annullata in PCoach.";
    case "blocked": return op.detail;
    case "skip_past": return store.neverSent(w) ? "L'atleta non l'ha mai avuta: non conta come saltata." : "All'atleta resta quella che ha già: conta così com'era.";
    case "skip_draft": return w.needs_review || "Bozza: approvala per inviarla.";
    default:
      return op.detail === "completed" ? "Svolta: non si modifica su Intervals.icu." : op.detail === "unlinked" ? "Scollegata da Intervals.icu." : "Nessuna differenza dall'ultimo invio.";
  }
}
function applyKind(op: SyncOp): ApplyOp {
  return op.kind === "conflict" ? "overwrite" : op.kind === "remote_missing" ? "recreate" : op.kind === "delete" ? "delete" : op.kind === "create" ? "create" : "update";
}
/** Un invio alla volta per atleta (ADR 0090): questa finestra e' un invio solo, anche quando riprova. */
const sendId = crypto.randomUUID();
const DONE_TEXT: Record<ApplyOp, string> = { create: "Creata", update: "Aggiornata", overwrite: "Sovrascritta", recreate: "Ricreata", delete: "Rimossa" };

async function run(only?: SyncOp[]) {
  // Le rimozioni per ultime: se la sostituta non parte, l'atleta tiene la seduta di prima (ADR 0082).
  const todo = [...(only ?? runnable.value)].sort((a, b) => Number(a.kind === "delete") - Number(b.kind === "delete"));
  phase.value = "running";
  let busy = "";
  for (const op of todo) {
    const w = workout(op.workoutId);
    if (busy) {
      outcomes.value[op.workoutId] = { state: "ko", text: busy };
      continue;
    }
    const heir = op.kind === "delete" ? waitsFor(w, store.byId, store.syncRows) : null;
    if (heir && outcomes.value[heir]?.state === "ko") {
      outcomes.value[op.workoutId] = { state: "ko", text: "Resta dov'è: la sostituta non è partita." };
      continue;
    }
    outcomes.value[op.workoutId] = { state: "run", text: "In corso" };
    const kind = applyKind(op);
    const res = await applyOperation(w.athlete_id, w.id, kind, w.revision, sendId);
    if (!res.ok && res.code === "busy") busy = res.error;
    outcomes.value[op.workoutId] = res.ok
      ? { state: "ok", text: DONE_TEXT[kind], warning: res.data.warning }
      : { state: "ko", text: res.error, changed: res.code === "changed" };
  }
  await finishSend(athletes.currentId!, sendId);
  await store.reload();
  phase.value = "done";
}

function dayText(date: string) {
  return `${new Intl.DateTimeFormat("it-IT", { weekday: "long" }).format(new Date(date + "T12:00:00"))} ${formatDate(date, false)}`;
}
const title = computed(() => `Sincronizza la settimana ${formatDate(props.weekStart, false)} – ${formatDate(weekEnd.value, false)}`);
</script>

<template>
  <div class="sheet-backdrop" @click="!busyPhase && emit('close')"></div>
  <div class="dialog-wrap">
    <div ref="root" class="dialog-box" role="dialog" aria-modal="true" aria-labelledby="sync-title">
      <header class="dialog-head">
        <div>
          <h2 id="sync-title">{{ title }}</h2>
          <p>{{ phase === "done" ? "Esito di ogni operazione." : "Ecco cosa verrà inviato a Intervals.icu. Nulla parte finché non confermi." }}</p>
        </div>
        <button v-if="!busyPhase" type="button" class="icon-btn" aria-label="Chiudi" @click="emit('close')"><X :size="18" aria-hidden="true" /></button>
      </header>

      <div class="dialog-body" aria-live="polite">
        <p v-if="phase === 'loading'" class="progress-line"><LoaderCircle :size="18" class="spin" aria-hidden="true" />Leggo il calendario di Intervals.icu…</p>
        <div v-else-if="phase === 'error'" class="drawer-note error">{{ loadError }}</div>
        <template v-else>
          <div v-if="recheck && phase === 'preview'" class="drawer-note warn" role="alert">È cambiato qualcosa: ricontrolla. Non è partito nulla.</div>
          <p v-if="phase === 'done'" class="summary-line">
            {{ failed.length ? `${succeeded.length} riuscit${succeeded.length === 1 ? "a" : "e"}, ${failed.length} non riuscit${failed.length === 1 ? "a" : "e"}` : succeeded.length === 1 ? "L'operazione è riuscita." : `Tutte le ${succeeded.length} operazioni sono riuscite.` }}
          </p>
          <p v-if="!ops.length" class="helper-text">Nessuna seduta in questa settimana.</p>
          <div v-for="g in groups" :key="g.kind" class="op-group">
            <h3>{{ g.label }} <span class="count">{{ g.items.length }}</span></h3>
            <ul class="op-list">
              <li v-for="op in g.items" :key="op.workoutId">
                <component :is="disciplineIcon(workout(op.workoutId).discipline)" :size="16" class="op-icon" role="img" :aria-label="disciplineLabel(workout(op.workoutId).discipline)" />
                <div>
                  <span class="op-what">{{ dayText(workout(op.workoutId).planned_date) }}, {{ workout(op.workoutId).title }}</span>
                  <span class="op-why">{{ detail(op) }}</span>
                </div>
                <span v-if="outcomes[op.workoutId]" class="outcome" :class="outcomes[op.workoutId].state">
                  <LoaderCircle v-if="outcomes[op.workoutId].state === 'run'" :size="14" class="spin" aria-hidden="true" />
                  <Check v-else-if="outcomes[op.workoutId].state === 'ok'" :size="14" aria-hidden="true" />
                  <TriangleAlert v-else :size="14" aria-hidden="true" />
                  {{ outcomes[op.workoutId].state === "ko" ? "Non riuscita" : outcomes[op.workoutId].text }}
                </span>
                <div v-if="phase === 'preview' && op.kind === 'conflict'" class="op-choice">
                  <label><input type="radio" :name="`c-${op.workoutId}`" :checked="op.selected" @change="op.selected = true" />Sovrascrivi con la versione di PCoach</label>
                  <label><input type="radio" :name="`c-${op.workoutId}`" :checked="!op.selected" @change="op.selected = false" />Lascia quella di Intervals.icu per ora</label>
                </div>
                <div v-if="phase === 'preview' && op.kind === 'remote_missing'" class="op-choice">
                  <label><input type="radio" :name="`m-${op.workoutId}`" :checked="op.selected" @change="op.selected = true" />Ricreala su Intervals.icu</label>
                  <label><input type="radio" :name="`m-${op.workoutId}`" :checked="!op.selected" @change="op.selected = false" />Non inviarla per ora</label>
                </div>
                <div v-if="phase === 'preview' && op.kind === 'delete'" class="op-choice">
                  <label><input type="checkbox" v-model="op.selected" />Rimuovi da Intervals.icu</label>
                </div>
                <p v-if="outcomes[op.workoutId]?.state === 'ko'" class="op-error">{{ outcomes[op.workoutId].text }}</p>
                <p v-if="outcomes[op.workoutId]?.warning" class="op-warning">{{ outcomes[op.workoutId].warning }}</p>
              </li>
            </ul>
          </div>
        </template>
      </div>

      <footer class="dialog-foot">
        <template v-if="phase === 'error'">
          <button type="button" class="secondary" @click="emit('close')">Chiudi</button>
          <button type="button" class="primary" @click="load"><RotateCcw :size="16" aria-hidden="true" />Riprova</button>
        </template>
        <template v-else-if="phase === 'preview' || phase === 'loading'">
          <button type="button" class="secondary" @click="emit('close')">Annulla</button>
          <button type="button" class="primary" :disabled="phase === 'loading' || !runnable.length" @click="confirm">
            <CloudUpload :size="16" aria-hidden="true" />
            <template v-if="runnable.length">Sincronizza {{ runnable.length }} {{ runnable.length === 1 ? "seduta" : "sedute" }}<template v-if="deletions">, di cui {{ deletions }} da rimuovere</template></template>
            <template v-else>Niente da sincronizzare</template>
          </button>
        </template>
        <button v-else-if="busyPhase" type="button" class="secondary" disabled>{{ phase === "checking" ? "Ricontrollo il calendario…" : "Sincronizzazione in corso…" }}</button>
        <template v-else>
          <button v-if="mustReread" type="button" class="secondary" @click="load"><RotateCcw :size="16" aria-hidden="true" />Rileggi la settimana</button>
          <button v-else-if="failed.length" type="button" class="secondary" @click="run(failed)">
            <RotateCcw :size="16" aria-hidden="true" />Riprova {{ failed.length === 1 ? "la non riuscita" : `le ${failed.length} non riuscite` }}
          </button>
          <button type="button" class="primary" @click="emit('close')">Chiudi</button>
        </template>
      </footer>
    </div>
  </div>
</template>
