<script setup lang="ts">
// Che cosa chiede l'atleta, in cima alla parte della Scheda che riguarda (ADR 0104): com'e' adesso e come sarebbe. «Metti
// nella scheda» la scrive fra le modifiche da salvare, con tutti i controlli di sempre.
import { computed, nextTick, ref } from "vue";
import { ArrowRight } from "lucide-vue-next";
import { keepFocus } from "../../composables/keepFocus";
import { showToast } from "../../composables/useToast";
import { asksNow, type CoachProposal, isAlready, proposalRows, proposalType, raceNameOf } from "../../domain/proposals";
import { useAthletesStore } from "../../stores/athletes";
import { useProposalsStore } from "../../stores/proposals";

const props = defineProps<{ proposal: CoachProposal }>();
const emit = defineEmits<{ applied: [] }>();
const athletes = useAthletesStore();
const proposals = useProposalsStore();
const card = computed(() => athletes.currentProfile!);
const name = computed(() => card.value.identity.nome?.trim() || "L'atleta");
const asks = computed(() => asksNow(props.proposal, card.value));
const type = computed(() => proposalType(asks.value));
const rows = computed(() => proposalRows(asks.value));
/** Gia' scritta nella scheda aperta: manca «Salva». */
const inside = computed(() => isAlready(props.proposal, card.value));
const title = computed(() => (inside.value ? "Nella scheda: adesso salva" : type.value === "race-new" ? `${name.value} vuole aggiungere ${raceNameOf(asks.value)}` : type.value === "race-removed" ? `${name.value} non la fa più` : `${name.value} chiede`));

const busy = ref(false);
const heading = ref<HTMLElement | null>(null);
async function put() {
  proposals.apply(props.proposal, card.value, athletes.athletes[athletes.currentId!]);
  emit("applied");
  await nextTick();
  // «Nella scheda: adesso salva»: il pulsante non c'e' piu'.
  heading.value?.focus({ preventScroll: true });
}
async function leave(e: Event) {
  const focus = keepFocus(e);
  busy.value = true;
  const done = await proposals.answer(props.proposal, "refused");
  busy.value = false;
  showToast({ done: `Resta com'è. ${name.value} lo legge in PCoach.`, withdrawn: `${name.value} intanto l'ha ritirata: non c'è più niente da decidere.`, replaced: `${name.value} intanto l'ha cambiata: guarda quella nuova.`, failed: "Non salvato: il server non ha risposto. Riprova." }[done], done === "failed" ? "error" : undefined);
  await focus();
}
</script>

<template>
  <div class="nx-alert nx-asked" role="group" aria-label="Richiesta dell'atleta">
    <b ref="heading" tabindex="-1">{{ title }}</b>
    <template v-if="!inside">
      <ul v-if="rows.length" class="nx-asks"><li v-for="r in rows" :key="r.name"><span v-if="r.name">{{ r.name }}</span> <template v-if="r.before !== null"><s>{{ r.before }}</s> <ArrowRight :size="16" aria-label="diventa" /> </template><b>{{ r.after }}</b></li></ul>
      <p class="nx-command-row"><button type="button" class="nx-button solid" :disabled="busy" @click="put">{{ type === "race-removed" ? "Togli dalla scheda" : "Metti nella scheda" }}</button><button type="button" class="nx-button" :disabled="busy" @click="leave">{{ type === "race-new" ? "Non aggiungerla" : "Lascia com'è" }}</button></p>
    </template>
  </div>
</template>
