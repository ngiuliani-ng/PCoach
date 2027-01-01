<script setup lang="ts">
// Stati di una seduta come badge con icona e testo (mai solo colore). Il colore segnala solo
// cio' che richiede attenzione: --warning da revisionare o da aggiornare, --danger errori.
// Gli stati "a posto" sono neutri (ADR 0017, design-ui.md).
import { computed } from "vue";
import type { SyncRow } from "@shared/workouts/sync.ts";
import { localSyncState } from "@shared/workouts/sync.ts";
import { useAbsencesStore } from "../../stores/absences";
import { useWorkoutsStore, type WorkoutRecord } from "../../stores/workouts";
import { isActiveStatus } from "../../domain/regeneration";
import { execBadgeText, execState, STATE_LABELS } from "../../domain/workoutState";
import { todayISO } from "../../constants";
import { Ban, Check, CircleCheck, CircleDashed, Cloud, CloudOff, Gauge, PencilLine, RefreshCw, Replace, TriangleAlert, Lock } from "lucide-vue-next";

// Nella riga (`row`) restano solo gli stati che chiedono un'azione e quello d'esecuzione: «Approvata»,
// «Su Intervals.icu» e «Bloccata» sono lo stato normale e si leggono nel pannello (D-03). Nella riga
// l'esito dice i minuti svolti su quelli previsti (`plannedSeconds`) ed e' seguito dall'RPE, un chip a se'
// (ADR 0062); una seduta passata non dice piu' «Non su Intervals.icu», e una annullata o sostituita dice
// «Annullata» o «Sostituita» piu' cio' che chiede un'azione (ADR 0056, 0062). Il pannello mostra tutti i badge.
const props = defineProps<{ workout: WorkoutRecord; sync?: SyncRow | null; row?: boolean; plannedSeconds?: number }>();
const store = useWorkoutsStore();
const offStore = useAbsencesStore();
const ROW_HIDDEN = new Set(["approved", "locked", "synced"]);

type Badge = { key: string; text: string; tone: "warn" | "err" | "neutral" | "plain"; icon: unknown };

const badges = computed<Badge[]>(() => {
  const w = props.workout;
  const out: Badge[] = [];
  if (w.status === "draft") out.push({ key: "draft", text: STATE_LABELS.draft, tone: "warn", icon: PencilLine });
  if (w.status === "approved") out.push({ key: "approved", text: STATE_LABELS.approved, tone: "neutral", icon: Check });
  if (w.status === "cancelled") out.push({ key: "cancelled", text: STATE_LABELS.cancelled, tone: "plain", icon: Ban });
  if (w.status === "superseded") out.push({ key: "superseded", text: STATE_LABELS.superseded, tone: "plain", icon: Replace });
  if (w.needs_review && (w.status === "draft" || w.status === "approved")) out.push({ key: "review", text: STATE_LABELS.needsReview, tone: "warn", icon: TriangleAlert });
  if (w.locked) out.push({ key: "locked", text: "Bloccata", tone: "plain", icon: Lock });
  const today = todayISO();
  const s = localSyncState(w, props.sync, today);
  // Una passata «Mai inviata» lo dice gia' l'esito.
  const neverSent = store.neverSent(w);
  if (s === "none" && w.status === "approved" && !neverSent) out.push({ key: "notsynced", text: "Non su Intervals.icu", tone: "plain", icon: CloudOff });
  if (s === "synced") out.push({ key: "synced", text: "Su Intervals.icu", tone: "neutral", icon: Cloud });
  if (s === "outdated") out.push({ key: "s", text: "Da aggiornare su Intervals.icu", tone: "warn", icon: RefreshCw });
  if (s === "error") out.push({ key: "s", text: "Invio non riuscito", tone: "err", icon: TriangleAlert });
  if (s === "pending_delete") out.push({ key: "s", text: "Da rimuovere da Intervals.icu", tone: "warn", icon: CloudOff });
  if (s === "removed") out.push({ key: "s", text: "Rimossa da Intervals.icu", tone: "plain", icon: CloudOff });
  if (s === "unlinked") out.push({ key: "s", text: "Scollegata da Intervals.icu", tone: "plain", icon: CloudOff });
  const away = offStore.isOut(w);
  const e = execState(w, today, neverSent, away);
  const execText = execBadgeText(w, today, props.row ? props.plannedSeconds : undefined, neverSent, away);
  if (execText) out.push({ key: "e", text: execText, tone: e === "done" ? "neutral" : "plain", icon: e === "done" ? CircleCheck : CircleDashed });
  if (!props.row) return out;
  if (!isActiveStatus(w.status)) return out.filter((b) => b.key === w.status || b.tone === "warn" || b.tone === "err");
  return out.filter((b) => !ROW_HIDDEN.has(b.key) && !(execText && b.key === "notsynced"));
});
// RPE della seduta svolta, chip accanto all'esito nella riga: «RPE 8» (la parola della scala e' nel nome della riga).
const rpe = computed(() => (props.row && props.workout.completed_at && props.workout.activity_rpe != null ? props.workout.activity_rpe : null));
</script>

<template>
  <span class="workout-badges">
    <span v-for="b in badges" :key="b.key + b.text" class="w-badge" :class="b.tone">
      <component :is="b.icon" :size="14" aria-hidden="true" />{{ b.text }}
    </span>
    <span v-if="rpe != null" class="w-badge w-rpe"><Gauge :size="14" aria-hidden="true" />RPE {{ rpe }}</span>
  </span>
</template>
