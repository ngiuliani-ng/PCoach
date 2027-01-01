<script setup lang="ts">
// «Aggiungi RPE» (ADR 0086): per una seduta abbinata a un'attivita' senza fatica percepita. Il valore, chiesto
// all'atleta, si salva sull'attivita' in Intervals.icu; se nel frattempo l'atleta ha messo il suo, resta quello.
// Il dialogo sta nel body: dentro un contenitore con le container query sarebbe fermo al contenitore, non allo schermo.
import { nextTick, ref } from "vue";
import { useWorkoutsStore } from "../../stores/workouts";
import { showToast } from "../../composables/useToast";
import MarkDoneDialog from "./MarkDoneDialog.vue";

// `after` e' una funzione e non un evento: con l'RPE salvato chi contiene il pulsante lo toglie, e un componente
// smontato non puo' piu' emettere.
const props = defineProps<{ workoutId: string; title: string; after?: () => void }>();
const store = useWorkoutsStore();
const asking = ref(false);
const saving = ref(false);
const button = ref<HTMLButtonElement | null>(null);

async function save(rpe: number) {
  asking.value = false;
  saving.value = true;
  const r = await store.addRpe(props.workoutId, rpe);
  saving.value = false;
  if (!r.ok) {
    showToast(r.message, "error");
    await nextTick();
    return button.value?.focus();
  }
  showToast(r.value.kept ? `L'atleta aveva già messo il suo RPE, ${r.value.rpe}: resta quello.` : `RPE ${r.value.rpe} salvato su Intervals.icu.`);
  await nextTick();
  props.after?.();
}
</script>

<template>
  <button ref="button" type="button" class="nx-link" :disabled="saving" :aria-label="`Aggiungi RPE a ${title}`" @click="asking = true">{{ saving ? "Salvo…" : "Aggiungi RPE" }}</button>
  <Teleport to="body">
    <MarkDoneDialog v-if="asking" :title="title" action="Aggiungi RPE" confirm-label="Salva su Intervals.icu" info="workout.rpe_add" @confirm="save" @cancel="asking = false" />
  </Teleport>
</template>
