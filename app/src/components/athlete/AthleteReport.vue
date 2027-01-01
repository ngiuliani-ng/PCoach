<script setup lang="ts">
// Una segnalazione dell'atleta (ADR 0103): aperta si puo' ritirare; con la risposta si legge che cosa ha deciso il coach.
import { computed, ref } from "vue";
import { todayISO } from "@shared/workouts/calendar.ts";
import { keepFocus } from "../../composables/keepFocus";
import { showToast } from "../../composables/useToast";
import { answerLines, reportTitle, type ShownReport, wordsOf } from "../../domain/ownSay";
import { useOwnStore } from "../../stores/own";

const props = defineProps<{ report: ShownReport }>();
const own = useOwnStore();
const today = computed(() => own.view?.today ?? todayISO());
const answered = computed(() => props.report.state === "answered");
const busy = ref(false);
async function act(e: Event, action: "withdraw" | "seen") {
  const focus = keepFocus(e);
  busy.value = true;
  const refused = await own.say({ key: `${action}:${props.report.id}`, body: { action, day: todayISO(), id: props.report.id } });
  busy.value = false;
  if (refused) showToast(refused, "error");
  else if (action === "withdraw") showToast(own.isQueued(`${action}:${props.report.id}`) ? "Ritirato. Il coach lo sa quando torna la rete." : "Ritirato.");
  await focus();
}
</script>

<template>
  <div class="nx-alert nx-own-report">
    <template v-if="answered">
      <b>Il coach ha risposto</b>
      <p v-for="line in answerLines(report, today)" :key="line">{{ line }}</p>
      <p><button type="button" class="nx-link" :disabled="busy" @click="act($event, 'seen')">Ho visto</button></p>
    </template>
    <template v-else>
      <b>{{ reportTitle(report, today) }}</b>
      <p v-if="wordsOf(report)">{{ wordsOf(report) }}</p>
      <p>{{ report.waiting ? "Non ancora partita: aspetta la rete." : "Decide il tuo coach." }} <button type="button" class="nx-link" :disabled="busy" @click="act($event, 'withdraw')">Ritira</button></p>
    </template>
  </div>
</template>
