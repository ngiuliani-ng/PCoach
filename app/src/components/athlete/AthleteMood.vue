<script setup lang="ts">
// «Come stai?» (ADR 0103): un tocco al giorno, se vuole. Nessuna risposta non vuol dire niente, e PCoach non insiste.
import { computed, nextTick, ref } from "vue";
import type { Mood } from "@shared/access/reports.ts";
import { todayISO } from "@shared/workouts/calendar.ts";
import { showToast } from "../../composables/useToast";
import { MOOD_CHOICES } from "../../domain/ownSay";
import { useOwnStore } from "../../stores/own";
import InfoTip from "../ui/InfoTip.vue";
import AthleteSayDialog from "./AthleteSayDialog.vue";

/** Ha gia' risposto e vuole cambiare: la domanda torna finche' non sceglie. */
const changing = defineModel<boolean>("changing", { default: false });
const own = useOwnStore();
const mood = computed(() => own.view?.mood ?? null);
const question = computed(() => (own.view?.better ? "Va meglio?" : "Come stai?"));
const bad = ref(false);
const busy = ref(false);
const root = ref<HTMLElement | null>(null);
async function choose(m: Mood) {
  if (m === "bad") { bad.value = true; return; }
  busy.value = true;
  const day = todayISO();
  const refused = await own.say({ key: `mood:${day}`, body: { action: "mood", day, mood: m } });
  busy.value = false;
  if (refused) return showToast(refused, "error");
  changing.value = false;
  showToast(own.isQueued(`mood:${day}`) ? "Salvato. Parte quando torna la rete." : "Segnato.");
}
function closed() { bad.value = false; if (mood.value === "bad") changing.value = false; }
defineExpose({ focus: async () => { await nextTick(); root.value?.querySelector<HTMLElement>("button[aria-pressed]")?.focus(); } });
</script>

<template>
  <div v-if="!mood || changing" ref="root" class="nx-own-mood" role="group" :aria-label="question">
    <p>{{ question }}<InfoTip label="Chi lo vede" text="Se vuoi, un tocco al giorno. Lo vede solo il tuo coach." /></p>
    <div><button v-for="[m, text] in MOOD_CHOICES" :key="m" type="button" class="nx-button" :aria-pressed="mood === m" :disabled="busy" @click="choose(m)">{{ text }}</button></div>
  </div>
  <Teleport to="body"><AthleteSayDialog v-if="bad" kind="bad" @close="closed" /></Teleport>
</template>
