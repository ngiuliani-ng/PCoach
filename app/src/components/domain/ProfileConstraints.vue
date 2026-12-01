<script setup lang="ts">
// Profilo › Vincoli e disponibilità: giorni disponibili, durata massima e attività abituale per giorno.
import { computed } from "vue";
import { useAthletesStore } from "../../stores/athletes";
import { DAY_LABELS } from "../../constants";

const athletes = useAthletesStore();
const profile = computed(() => athletes.currentProfile!);
const dayName = (key?: string) => DAY_LABELS.find(([k]) => k === key)?.[1] ?? key ?? "";
</script>

<template>
  <!-- Una tabella, con le intestazioni una volta sola (ADR 0060); ogni campo ha il nome con il giorno.
       Sul telefono ogni giorno e' un blocco con le etichette. -->
  <table class="avail-table">
    <thead>
      <tr><th scope="col">Giorno</th><th scope="col">Disponibile</th><th scope="col">Durata massima (min)</th><th scope="col">Attività abituale</th></tr>
    </thead>
    <tbody>
      <tr v-for="day in profile.constraints.days_available" :key="day.day" :class="{ inactive: !day.active }">
        <th scope="row">{{ dayName(day.day) }}</th>
        <td data-label="Disponibile"><input type="checkbox" v-model="day.active" :aria-label="`${dayName(day.day)}: disponibile`" /></td>
        <td data-label="Durata massima (min)"><input type="number" v-model.number="day.max_duration_minutes" :aria-label="`${dayName(day.day)}: durata massima (min)`" /></td>
        <td data-label="Attività abituale"><input type="text" v-model="day.fixed_activity" :aria-label="`${dayName(day.day)}: attività abituale`" /></td>
      </tr>
    </tbody>
  </table>
  <div class="field-row">
    <label class="field"><span class="field-label">Sessioni a settimana (obiettivo)</span><input type="number" v-model.number="profile.constraints.sessions_per_week_target" /></label>
  </div>
</template>
