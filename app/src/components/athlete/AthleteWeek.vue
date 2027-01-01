<script setup lang="ts">
// «Settimana» dell'atleta (ADR 0102): la scorsa, questa e la prossima, com'e' sul suo calendario.
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ChevronLeft, ChevronRight, Flag } from "../ui/icons";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { usePhone } from "../../composables/usePhone";
import { useQueryLayer } from "../../composables/useQueryLayer";
import { awayOn, longDay, sessionsOn } from "../../domain/ownSession";
import { weekScale } from "../../domain/sessionShape";
import { dayText, hoursText, minutesOf } from "../../domain/sessionText";
import { weekSpan } from "../../domain/squad";
import { useOwnStore } from "../../stores/own";
import InfoTip from "../ui/InfoTip.vue";
import AthleteRow from "./AthleteRow.vue";
import AthleteSession from "./AthleteSession.vue";

const own = useOwnStore();
const phone = usePhone();
const route = useRoute();
const router = useRouter();
const view = computed(() => own.view!);
const today = computed(() => view.value.today);
const now = computed(() => weekStartISO(today.value));
/** Una settimana fuori da quelle lette, per esempio da un indirizzo vecchio, e' quella di adesso. */
const from = computed(() => { const w = String(route.query.settimana ?? ""); return /^\d{4}-\d{2}-\d{2}$/.test(w) && weekStartISO(w) === w && w >= view.value.from && w <= view.value.to ? w : now.value; });
const show = (week: string) => void router.replace({ query: week === now.value ? {} : { settimana: week } });

const days = computed(() => Array.from({ length: 7 }, (_, i) => {
  const date = addDaysISO(from.value, i);
  return { date, items: sessionsOn(view.value.sessions, date), races: view.value.races.filter((r) => r.date === date), away: awayOn(view.value.absences, date) };
}));
const list = computed(() => days.value.flatMap((d) => d.items));
const scale = computed(() => weekScale(list.value.map((s) => Math.max(minutesOf(s, own.pace), s.done?.minutes ?? 0))));
const total = computed(() => list.value.reduce((t, s) => t + minutesOf(s, own.pace), 0));
const doneCount = computed(() => list.value.filter((s) => s.done).length);

const layer = useQueryLayer("seduta");
const opened = computed(() => list.value.find((s) => s.id === layer.value.value) ?? null);
/** Sul computer accanto all'elenco ce n'e' sempre una: la prossima da fare. */
const shown = computed(() => opened.value ?? list.value.find((s) => !s.done && s.planned_date >= today.value) ?? list.value[0] ?? null);
</script>

<template>
  <section class="nx-week nx-own-page" :class="{ chosen: opened }">
    <div class="nx-week-list">
      <header class="nx-week-head">
        <button type="button" class="nx-arrow" aria-label="Settimana prima" :disabled="from <= view.from" @click="show(addDaysISO(from, -7))"><ChevronLeft :size="20" aria-hidden="true" /></button>
        <h2 aria-live="polite">{{ weekSpan(from, true) }}</h2>
        <button type="button" class="nx-arrow" aria-label="Settimana dopo" :disabled="addDaysISO(from, 7) > view.to" @click="show(addDaysISO(from, 7))"><ChevronRight :size="20" aria-hidden="true" /></button>
        <button v-if="from !== now" type="button" class="nx-link" @click="show(now)">Oggi</button>
      </header>
      <div v-if="list.length" class="nx-week-sum">
        <span v-if="from <= today"><b>{{ doneCount }} di {{ list.length }}</b> {{ list.length === 1 ? "fatta" : "fatte" }}</span>
        <span>{{ hoursText(total) }} in tutto<InfoTip label="Come si legge la settimana" :text="'Il disegno è largo quanto dura la seduta e alto quanto è forte. La barra scura sotto dice i minuti fatti.\nUna seduta è fatta quando la tua attività arriva su Intervals.icu.'" /></span>
      </div>
      <p v-if="!list.length && !days.some((d) => d.away || d.races.length)" class="nx-empty">{{ from > now ? "Il tuo coach non l'ha ancora mandata." : "Nessuna seduta in questa settimana." }}</p>
      <ol v-else class="nx-days-list">
        <li v-for="d in days" :key="d.date" :class="{ today: d.date === today, empty: !d.items.length && !d.away && !d.races.length }">
          <p class="nx-day"><template v-if="d.date === today">oggi</template><template v-else>{{ dayText(d.date).split(" ")[0] }}</template><b>{{ dayText(d.date).split(" ")[1] }}</b></p>
          <div class="nx-day-items">
            <p v-if="d.away" class="nx-own-away">Assente</p>
            <p v-for="r in d.races" :key="r.name" class="nx-day-race"><Flag :size="19" aria-hidden="true" /><span class="visually-hidden">Gara: </span><b>{{ r.name }}</b></p>
            <AthleteRow v-for="s in d.items" :key="s.id" :session="s" :scale="scale" :current="shown?.id === s.id" :replace="!!opened" />
          </div>
        </li>
      </ol>
    </div>
    <div v-if="shown" class="nx-week-side">
      <button v-if="opened" type="button" class="nx-back" @click="layer.close()"><ChevronLeft :size="20" aria-hidden="true" />{{ weekSpan(from, true) }}</button>
      <AthleteSession :key="shown.id" :session="shown" :hidden="phone && !opened" :day="shown.planned_date === today ? 'oggi' : longDay(shown.planned_date)" />
    </div>
  </section>
</template>
