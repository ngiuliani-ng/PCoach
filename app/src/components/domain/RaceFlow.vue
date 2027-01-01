<script setup lang="ts">
// Le gare appena cambiate nella Scheda, da portare sul calendario (ADR 0099): prima il riepilogo, poi l'invio nello stesso
// posto. Sta nell'indirizzo, e «indietro» lo chiude: ?dialogo=gara&gara=<id>,<id>
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { useToday } from "../../composables/useToday";
import { useRacesStore } from "../../stores/races";
import { useWorkoutsStore } from "../../stores/workouts";
import RaceDialog, { type RaceSend } from "./RaceDialog.vue";
import SendReviewDialog from "./SendReviewDialog.vue";

const props = defineProps<{ athleteId: string }>();
const route = useRoute();
const store = useRacesStore();
const workouts = useWorkoutsStore();
const today = useToday();
const layer = useQueryLayer("dialogo", ["gara"]);
const shown = computed(() => layer.value.value === "gara");
const ids = computed(() => String(route.query.gara ?? "").split(","));
const ready = computed(() => store.loaded && workouts.isLoadedFor(props.athleteId));
const tasks = computed(() => store.tasksOf(props.athleteId, today.value).filter((t) => ids.value.includes(t.id)));
/** Gia' confermate: qui partono e si vede com'e' andata. */
const sending = ref<RaceSend | null>(null);
watch(shown, (on) => { if (!on) sending.value = null; });
// Un link vecchio, o una gara mandata da un'altra parte: la finestra non ha piu' niente da dire.
watch([shown, ready, tasks], () => { if (shown.value && ready.value && !tasks.value.length && !sending.value) layer.close(); }, { immediate: true });
</script>

<template>
  <template v-if="shown && ready">
    <SendReviewDialog v-if="sending" :athlete-id="athleteId" :from="sending.from" :to="sending.to" :only="sending.only" :races="sending.races" confirmed @close="layer.close()" />
    <RaceDialog v-else-if="tasks.length" :key="ids.join()" :athlete-id="athleteId" :tasks="tasks" @close="layer.close()" @saved="sending = $event" />
  </template>
</template>
