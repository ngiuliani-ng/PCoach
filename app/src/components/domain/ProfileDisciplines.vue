<script setup lang="ts">
// Profilo › Discipline: sport praticati, livello e anni. Il volume lo dice lo storico (ADR 0074).
import { computed } from "vue";
import { useAthletesStore } from "../../stores/athletes";
import { TRAINING_SPORT_OPTIONS, LEVEL_OPTIONS, disciplineIcon, disciplineLabel } from "../../constants";
import IconButton from "../ui/IconButton.vue";
import DisclosureMenu from "../ui/DisclosureMenu.vue";
import { Trash2 } from "lucide-vue-next";

const athletes = useAthletesStore();
const profile = computed(() => athletes.currentProfile!);

// Lo sport si sceglie aggiungendo la disciplina, fra quelli non ancora presenti; la card non ha il
// selettore «Sport», che ripeteva il titolo (ADR 0060).
const available = computed(() => TRAINING_SPORT_OPTIONS.filter(([v]) => !profile.value.disciplines.some((d) => d.sport === v)));
function addDiscipline(sport: string) {
  profile.value.disciplines.push({
    sport: sport as never, level: "principiante", years_practice: undefined
  });
}
function removeDiscipline(i: number) {
  profile.value.disciplines.splice(i, 1);
}
</script>

<template>
  <div v-for="(d, i) in profile.disciplines" :key="i" class="unit">
    <div class="unit-head">
      <span class="unit-title">
        <component :is="disciplineIcon(d.sport)" :size="16" aria-hidden="true" />
        {{ disciplineLabel(d.sport) }}
      </span>
      <IconButton :label="`Rimuovi ${disciplineLabel(d.sport)}`" @click="removeDiscipline(i)">
        <Trash2 :size="16" aria-hidden="true" />
      </IconButton>
    </div>
    <div class="field-row">
      <label class="field">
        <span class="field-label">Livello</span>
        <select v-model="d.level">
          <option v-for="[v, l] in LEVEL_OPTIONS" :key="v" :value="v">{{ l }}</option>
        </select>
      </label>
      <label class="field"><span class="field-label">Anni di pratica</span><input type="number" v-model.number="d.years_practice" /></label>
    </div>
  </div>
  <DisclosureMenu v-if="available.length" label="Aggiungi disciplina" align="start">
    <button v-for="[v, l] in available" :key="v" type="button" class="secondary" @click="addDiscipline(v)">
      <component :is="disciplineIcon(v)" :size="16" aria-hidden="true" />{{ l }}
    </button>
  </DisclosureMenu>
</template>
