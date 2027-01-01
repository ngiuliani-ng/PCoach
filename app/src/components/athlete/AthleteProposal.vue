<script setup lang="ts">
// Una proposta dell'atleta (ADR 0104): aperta, sotto la sua riga, con che cosa cambia e «Ritira»; con la risposta, in Oggi.
import { computed, ref } from "vue";
import { ArrowRight } from "lucide-vue-next";
import { todayISO } from "@shared/workouts/calendar.ts";
import { keepFocus } from "../../composables/keepFocus";
import { showToast } from "../../composables/useToast";
import type { ShownProposal } from "../../domain/ownSay";
import { proposalAnswer, proposalRows, proposalType } from "../../domain/proposals";
import { useOwnStore } from "../../stores/own";

const props = defineProps<{ proposal: ShownProposal }>();
const own = useOwnStore();
const busy = ref(false);
/** Di una gara nuova la riga sopra dice gia' tutto, tranne l'obiettivo. */
const rows = computed(() => proposalRows(props.proposal).filter((r) => proposalType(props.proposal) !== "race-new" || r.name === "Obiettivo"));
async function act(e: Event, action: "unpropose" | "proposal_seen") {
  const focus = keepFocus(e);
  busy.value = true;
  const refused = await own.say({ key: `${action}:${props.proposal.id}`, body: { action, day: todayISO(), id: props.proposal.id } });
  busy.value = false;
  if (refused) showToast(refused, "error");
  else if (action === "unpropose") showToast(own.isQueued(`${action}:${props.proposal.id}`) ? "Ritirata. Il coach lo sa quando torna la rete." : "Ritirata.");
  await focus();
}
</script>

<template>
  <div class="nx-alert nx-own-report">
    <template v-if="proposal.state !== 'open'">
      <b>Il coach ha risposto</b>
      <p>{{ proposalAnswer(proposal) }}.</p>
      <p><button type="button" class="nx-link" :disabled="busy" @click="act($event, 'proposal_seen')">Ho visto</button></p>
    </template>
    <template v-else>
      <b>{{ proposalType(proposal) === "race-removed" ? "Hai chiesto di toglierla" : proposalType(proposal) === "race-new" ? "Hai chiesto di aggiungerla" : "Hai chiesto" }}</b>
      <ul v-if="rows.length" class="nx-asks"><li v-for="r in rows" :key="r.name"><span v-if="r.name">{{ r.name }}</span> <template v-if="r.before !== null"><s>{{ r.before }}</s> <ArrowRight :size="16" aria-label="diventa" /> </template><b>{{ r.after }}</b></li></ul>
      <p>{{ proposal.waiting ? "Non ancora partita: aspetta la rete." : "Decide il tuo coach." }} <button type="button" class="nx-link" :disabled="busy" @click="act($event, 'unpropose')">Ritira</button></p>
    </template>
  </div>
</template>
