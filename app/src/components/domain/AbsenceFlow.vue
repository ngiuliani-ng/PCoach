<script setup lang="ts">
// Le finestre di assenze, limiti e rientro di un atleta (ADR 0097), nell'indirizzo: «indietro» le chiude. Si aprono dalla
// Settimana, dalla Scheda e da Squadra; salvato, lo stesso posto mostra l'invio.
//   ?dialogo=assenza&assenza=<id | data | cal-<evento>>[&segnalazione=<id>]   ?dialogo=limite&assenza=<id>   ?dialogo=rientro&assenza=<id>
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { isISODate } from "@shared/workouts/calendar.ts";
import type { ToSend } from "../../domain/absenceChanges";
import { showToast } from "../../composables/useToast";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { absenceKindOf } from "../../domain/athleteReports";
import { useReportsStore } from "../../stores/reports";
import { useAbsencesStore } from "../../stores/absences";
import { useWorkoutsStore } from "../../stores/workouts";
import AbsenceDialog from "./AbsenceDialog.vue";
import ReturnDialog from "./ReturnDialog.vue";
import SendReviewDialog from "./SendReviewDialog.vue";

const props = defineProps<{ athleteId: string }>();
const route = useRoute();
const router = useRouter();
const absences = useAbsencesStore();
const workouts = useWorkoutsStore();
const layer = useQueryLayer("dialogo", ["assenza", "segnalazione"]);
const KINDS = ["assenza", "limite", "rientro"];
const kind = computed(() => (KINDS.includes(layer.value.value ?? "") ? layer.value.value : null));
const asked = computed(() => (typeof route.query.assenza === "string" ? route.query.assenza : ""));
/** Aperta da un link, aspetta le sedute e le assenze: «Che cosa cambia» le usa. */
const ready = computed(() => absences.loaded && workouts.isLoadedFor(props.athleteId));
const row = computed(() => absences.absences.find((a) => a.id === asked.value && a.athlete_id === props.athleteId && !a.pending_delete) ?? null);
const found = computed(() => (absences.found[props.athleteId] ?? []).find((f) => `cal-${f.id}` === asked.value) ?? null);
/** «Segna assente» da una segnalazione: giorni e tipo sono gia' scelti (ADR 0103). */
const report = computed(() => useReportsStore().rows.find((r) => r.id === route.query.segnalazione && r.athlete_id === props.athleteId) ?? null);
/** L'atleta ha cambiato le date di un'assenza gia' aggiunta: si cambia quella. */
const rowId = computed(() => (found.value && absences.absences.find((a) => a.remote_event_id === found.value!.id && !a.pending_delete)?.id) || asked.value);
/** Gia' confermate nella finestra prima: qui partono e si vede com'e' andata. */
const sending = ref<ToSend | null>(null);
watch(kind, (k) => { if (!k) sending.value = null; });
function onSaved(send: ToSend | null) {
  if (send) sending.value = send; else layer.close();
}
const go = (query: Record<string, string>) => void router.replace({ query: { ...route.query, ...query } });
const replan = (da: string) => void router.replace({ name: "athlete", params: { id: props.athleteId, tab: "piano" }, query: { dialogo: "ripianifica", da } });
// Assenze non lette: si riprova, e se non va si dice. Aprire la finestra senza sapere quali ci sono farebbe scrivere doppioni.
watch(() => !!kind.value && !absences.loaded && !!absences.error, async (stuck) => {
  if (!stuck || await absences.refresh() || !absences.error) return;
  showToast(absences.error, "error");
  layer.close();
}, { immediate: true });
// Un rientro gia' confermato, o un'assenza tolta nel frattempo: la finestra non ha piu' niente da dire.
watch([kind, ready, row], () => { if (kind.value === "rientro" && ready.value && !row.value && !sending.value) layer.close(); }, { immediate: true });
</script>

<template>
  <template v-if="kind && ready">
    <SendReviewDialog v-if="sending" :athlete-id="athleteId" :from="sending.from" :to="sending.to" :only="sending.only" confirmed @close="layer.close()" />
    <ReturnDialog v-else-if="kind === 'rientro' && row" :key="asked" :absence="row" @close="layer.close()" @saved="onSaved" @extend="go({ dialogo: 'assenza' })" @replan="replan" />
    <AbsenceDialog v-else-if="kind !== 'rientro'" :key="`${kind}-${asked}`" :athlete-id="athleteId" :limit="kind === 'limite'" :row-id="rowId" :start="isISODate(asked) ? asked : null" :end="report && report.to_day >= asked ? report.to_day : null" :kind="report ? absenceKindOf(report) : null" :found="found" @close="layer.close()" @saved="onSaved" />
  </template>
</template>
