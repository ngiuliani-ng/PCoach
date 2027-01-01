<script setup lang="ts">
// «Segna come svolta» accanto a una seduta senza attivita' (ADR 0093): chiede l'RPE, come nella seduta aperta.
import { ref } from "vue";
import { useMarkDone } from "../../composables/useMarkDone";
import EffortForm from "./EffortForm.vue";

const props = defineProps<{ workoutId: string; title: string }>();
const markDone = useMarkDone();
const asking = ref(false);
const saving = ref(false);
async function save(rpe: number) {
  asking.value = false;
  saving.value = true;
  await markDone(props.workoutId, rpe);
  saving.value = false;
}
</script>

<template>
  <button v-show="!asking" type="button" class="nx-link" :disabled="saving" :aria-label="`Segna come svolta: ${title}`" @click="asking = true">{{ saving ? "Salvo…" : "Segna come svolta" }}</button>
  <EffortForm v-if="asking" :title="title" @confirm="save" @cancel="asking = false" />
</template>
