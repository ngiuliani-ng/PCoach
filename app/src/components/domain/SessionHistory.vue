<script setup lang="ts">
// Cronologia di una seduta, chiusa finche' il coach non la apre (ADR 0092). Se non si e' potuta leggere lo dice.
import { ref, watch } from "vue";
import { useWorkoutsStore, type WorkoutEventRecord } from "../../stores/workouts";
import { eventDetail, eventLabel, eventNote } from "../../domain/workoutEvents";

const props = defineProps<{ workoutId: string }>();
const store = useWorkoutsStore();
const open = ref(false);
const events = ref<WorkoutEventRecord[] | null>(null);
const state = ref<"reading" | "ready" | "failed">("reading");

async function read() {
  if (!events.value) state.value = "reading";
  const list = await store.events(props.workoutId);
  if (list) events.value = list;
  state.value = list ? "ready" : "failed";
}
// Aperta, si aggiorna a ogni salvataggio della seduta.
watch([open, () => store.byId(props.workoutId)], ([isOpen, w]) => { if (isOpen && w) void read(); });
const when = (at: string) => new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(at));
</script>

<template>
  <details class="nx-fold" @toggle="open = ($event.target as HTMLDetailsElement).open">
    <summary>Cronologia<small v-if="(store.byId(workoutId)?.revision ?? 1) > 1">versione {{ store.byId(workoutId)!.revision }}</small></summary>
    <div role="status">
      <p v-if="state === 'reading'" class="nx-note">Leggo…</p>
      <p v-else-if="state === 'failed'" class="nx-note">Cronologia non letta. <button type="button" class="nx-link" @click="read">Riprova</button></p>
      <p v-else-if="!events?.length" class="nx-note">Nessun evento.</p>
    </div>
    <ul v-if="events?.length" class="nx-history">
      <li v-for="e in events" :key="e.id">
        <time :datetime="e.at">{{ when(e.at) }}</time>
        <span><b>{{ eventLabel(e) }}</b>{{ eventDetail(e) }}<template v-if="eventNote(e)">. {{ eventNote(e) }}</template></span>
      </li>
    </ul>
  </details>
</template>
