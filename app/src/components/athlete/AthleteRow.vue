<script setup lang="ts">
// Una seduta in una riga: disegno, titolo, il valore da tenere e quanto dura. Si apre nella Settimana.
import { computed } from "vue";
import type { OwnSession } from "@shared/access/ownView.ts";
import { weekStartISO } from "@shared/workouts/calendar.ts";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { mainValue, ownWord } from "../../domain/ownSession";
import { hoursText, minutesOf, offPlan } from "../../domain/sessionText";
import { useOwnStore } from "../../stores/own";
import SessionShape from "../domain/SessionShape.vue";

const props = defineProps<{ session: OwnSession; /** Minuti che occupano tutta la larghezza. */ scale: number; current?: boolean; /** Dalla Settimana stessa: un'altra seduta prende il posto di quella aperta. */ replace?: boolean }>();
const own = useOwnStore();
const s = computed(() => props.session);
const word = computed(() => ownWord(s.value, own.view!.today));
const planned = computed(() => minutesOf(s.value, own.pace));
const done = computed(() => s.value.done?.minutes ?? null);
const value = computed(() => mainValue(s.value, own.scalesAt(s.value.planned_date), own.pace));
/** La settimana di adesso non si scrive nell'indirizzo: «indietro» torna allo stesso elenco. */
const to = computed(() => { const week = weekStartISO(s.value.planned_date); return { name: "own-week", query: { ...(week === weekStartISO(own.view!.today) ? {} : { settimana: week }), seduta: s.value.id } }; });
</script>

<template>
  <RouterLink class="nx-row" :to="to" :replace="replace" :aria-current="current ? 'true' : undefined">
    <SessionShape :workout="s" :scale="scale" :pace="own.pace" :height="30" :done="done" :hollow="word === 'non arrivata'" />
    <span class="nx-row-text">
      <span class="nx-row-title"><component :is="disciplineIcon(s.discipline)" :size="19" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(s.discipline) }}: </span>{{ s.title }}</span>
      <span class="nx-row-sub"><b v-if="word">{{ word }}</b><span v-if="value">{{ value }}</span></span>
    </span>
    <span class="nx-row-time">{{ hoursText(done ?? planned) }}<small v-if="done !== null && offPlan(done, planned)">di {{ hoursText(planned) }}</small></span>
  </RouterLink>
</template>
