<script setup lang="ts">
// «Il tuo carico» in Oggi (ADR 0104): una riga; le ultime settimane a un tocco. Senza dati bastanti non c'e'.
import { computed } from "vue";
import { weekStartISO } from "@shared/workouts/calendar.ts";
import { formatDate } from "../../constants";
import { LOAD_WORDS, loadWhy } from "../../domain/ownLoad";
import { hoursText } from "../../domain/sessionText";
import { useOwnStore } from "../../stores/own";

const own = useOwnStore();
const view = computed(() => own.view!);
const load = computed(() => view.value.load);
const why = computed(() => (load.value ? loadWhy(view.value, load.value.level, own.pace) : ""));
const most = computed(() => Math.max(1, ...(load.value?.weeks ?? []).flatMap((w) => [w.planned, w.done])));
const now = computed(() => weekStartISO(view.value.today));
const wide = (n: number) => `${Math.round((n / most.value) * 100)}%`;
const time = (n: number) => (n ? hoursText(n) : "0 min");
</script>

<template>
  <details v-if="load" class="nx-own-load">
    <summary><span>Il tuo carico: <b>{{ LOAD_WORDS[load.level] }}</b><small v-if="why">{{ why }}</small></span></summary>
    <div>
      <p class="nx-own-key" aria-hidden="true"><span><i class="done"></i>fatto</span><span><i></i>previsto</span></p>
      <ol>
        <li v-for="w in load.weeks" :key="w.week" :class="{ now: w.week === now }">
          <span>{{ formatDate(w.week, false) }}<small v-if="w.week === now">in corso</small></span>
          <span class="nx-own-bar" aria-hidden="true"><i :style="{ width: wide(w.planned) }"></i><i class="done" :style="{ width: wide(w.done) }"></i></span>
          <span><b>{{ time(w.done) }}</b> <small>di {{ time(w.planned) }}</small></span>
        </li>
      </ol>
      <p class="nx-note">Mette a confronto i tuoi ultimi sette giorni con le tue ultime sei settimane. Conta anche quanto sono dure le sedute, non solo le ore.</p>
    </div>
  </details>
</template>
