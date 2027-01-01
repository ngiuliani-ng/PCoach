<script setup lang="ts">
// Scheda, gare da decidere (ADR 0099): quelle scritte solo sul calendario dell'atleta, che entrano in PCoach se lo decide il
// coach, con «Salva»; e quelle che l'atleta ha spostato o tolto, che restano come sono finche' non si sceglie.
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowRight } from "lucide-vue-next";
import { type FoundRace, type Race, raceId, sameRace } from "@shared/workouts/raceEvent.ts";
import { disciplineLabel } from "../../constants";
import { dayMonthText } from "../../domain/sessionText";
import { showToast } from "../../composables/useToast";
import { useAthletesStore } from "../../stores/athletes";
import { useRacesStore } from "../../stores/races";
import RaceBadge from "./RaceBadge.vue";

const emit = defineEmits<{ open: [part: string] }>();
const athletes = useAthletesStore();
const store = useRacesStore();
const goals = computed(() => athletes.currentProfile!.goals);
const list = computed(() => (goals.value.target_events ?? []) as Race[]);
const found = computed(() => store.foundOf(athletes.currentId, list.value).map((f) => ({ f, mine: f.race ? list.value.find((r) => raceId(r) === f.race) ?? null : null, same: f.race ? null : sameRace(f, list.value, store.rows.filter((r) => r.athlete_id === athletes.currentId)) })));

function join(f: FoundRace, race: Race) {
  race.intervals_event_id = f.id;
  emit("open", `gara-${list.value.indexOf(race)}`);
}
function add(f: FoundRace) {
  const races = (goals.value.target_events ??= []);
  races.push({ id: crypto.randomUUID(), intervals_event_id: f.id, name: f.name, date: f.date, discipline: f.discipline, distance_or_duration: f.distance, priority: f.priority, target_result: "" } as never);
  emit("open", `gara-${races.length - 1}`);
}
const busy = ref(0);
const route = useRoute();
const router = useRouter();
const failed = () => showToast("Non sono riuscito a salvare: riprova.", "error");
/** Il giorno che ha messo l'atleta: entra nella scheda con «Salva». */
function accept(f: FoundRace, race: Race) {
  race.date = f.date;
  emit("open", `gara-${list.value.indexOf(race)}`);
}
/** Com'e' nella scheda: si riscrive sul suo calendario, dopo il riepilogo. */
async function putBack(f: FoundRace) {
  busy.value = f.id;
  const ok = await store.putBack(athletes.currentId!, f);
  busy.value = 0;
  if (ok) void router.push({ query: { ...route.query, dialogo: "gara", gara: f.race } }); else failed();
}
async function removeHere(f: FoundRace, race: Race) {
  busy.value = f.id;
  const ok = await store.dropRow(athletes.currentId!, f);
  busy.value = 0;
  if (ok) list.value.splice(list.value.indexOf(race), 1); else failed();
}
async function ignore(f: FoundRace) {
  busy.value = f.id;
  if (!(await store.ignore(athletes.currentId!, f.id))) failed();
  busy.value = 0;
}
</script>

<template>
  <div class="nx-part">
    <p v-if="!found.length" class="nx-gray">Niente da decidere.</p>
    <div v-for="{ f, same, mine } in found" :key="f.id" class="nx-alert" role="status">
      <template v-if="mine">
        <p class="nx-race-line"><RaceBadge :priority="f.priority" /><b>{{ mine.name?.trim() || "Gara senza nome" }}</b>{{ " " }}<span v-if="f.gone">{{ dayMonthText(mine.date!) }}</span><span v-else><s>{{ dayMonthText(mine.date!) }}</s><ArrowRight :size="16" aria-label="diventa" />{{ dayMonthText(f.date) }}</span></p>
        <p>{{ f.gone ? "Non c'è più sul suo calendario." : "Sul suo calendario ha cambiato giorno." }}</p>
        <p v-if="f.gone" class="nx-command-row">
          <button type="button" class="nx-button" :disabled="busy === f.id" @click="removeHere(f, mine)">Togli la gara</button>
          <button type="button" class="nx-link" :disabled="busy === f.id" @click="putBack(f)">Rimettila</button>
          <button type="button" class="nx-link" :disabled="busy === f.id" @click="ignore(f)">Ignora</button>
        </p>
        <p v-else class="nx-command-row">
          <button type="button" class="nx-button" @click="accept(f, mine)">Usa {{ dayMonthText(f.date) }}</button>
          <button type="button" class="nx-link" :disabled="busy === f.id" @click="putBack(f)">Rimetti {{ dayMonthText(mine.date!) }}</button>
        </p>
      </template>
      <template v-else>
      <p class="nx-race-line"><RaceBadge :priority="f.priority" /><b>{{ f.name }}</b>{{ " " }}<span>{{ dayMonthText(f.date) }}, {{ disciplineLabel(f.discipline).toLowerCase() }}</span></p>
      <p v-if="same">È la stessa di «{{ same.name?.trim() || "Gara senza nome" }}», {{ dayMonthText(same.date!) }}?</p>
      <p class="nx-command-row">
        <button v-if="same" type="button" class="nx-button" @click="join(f, same)">Sì, è la stessa</button>
        <button type="button" :class="same ? 'nx-link' : 'nx-button'" @click="add(f)">{{ same ? "No, aggiungila" : "Aggiungi" }}</button>
        <button type="button" class="nx-link" :disabled="busy === f.id" @click="ignore(f)">Ignora</button>
      </p>
      </template>
    </div>
  </div>
</template>
