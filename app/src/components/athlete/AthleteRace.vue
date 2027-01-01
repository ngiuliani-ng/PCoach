<script setup lang="ts">
// «Gara» (ADR 0102): quanto manca e che cosa si fa da qui ad allora, in parole.
import { computed } from "vue";
import { Flag } from "lucide-vue-next";
import { formatDate } from "../../constants";
import { inDays, longDay, nextRace, PHASE_HELP, raceFacts, road } from "../../domain/ownSession";
import { daysSpan } from "../../domain/absenceChanges";
import { useOwnStore } from "../../stores/own";
import InfoTip from "../ui/InfoTip.vue";

const own = useOwnStore();
const view = computed(() => own.view!);
const today = computed(() => view.value.today);
const main = computed(() => nextRace(view.value.races, today.value));
const rows = computed(() => road(view.value.weeks, view.value.races, today.value));
/** Quelle che non sono gia' nella strada. */
const others = computed(() => view.value.races.filter((r) => r.date >= today.value && r !== main.value && !rows.value.some((x) => x.kind === "race" && x.race === r)));
const thisWeek = (weeks: { now: boolean }[]) => `settimana ${weeks.findIndex((w) => w.now) + 1} di ${weeks.length}`;
</script>

<template>
  <section class="nx-week both nx-own-page">
    <div class="nx-week-list">
      <header v-if="main" class="nx-own-race"><h2>{{ main.name }}</h2><p>{{ inDays(main.date, today).replace(/^./, (c) => c.toUpperCase()) }}</p></header>
      <header v-else class="nx-own-race"><h2>{{ rows.length ? "Il tuo piano" : others.length ? "Nessuna gara principale" : "Nessuna gara in programma" }}</h2><small v-if="!rows.length && !others.length">Ne hai una in mente? <RouterLink class="nx-link" :to="{ name: 'own-data' }">Proponila al tuo coach</RouterLink></small></header>
      <ol v-if="rows.length" class="nx-own-road">
        <li v-for="(r, i) in rows" :key="i" :class="{ now: r.kind === 'phase' && r.now, past: r.past }">
          <template v-if="r.kind === 'phase'">
            <span class="nx-own-weeks" aria-hidden="true"><i v-for="w in r.weeks" :key="w.week" :class="{ now: w.now, past: w.past }"></i></span>
            <p><b>{{ r.name }}</b><InfoTip v-if="r.now" label="Che cosa vogliono dire" :text="PHASE_HELP" /><small>{{ daysSpan(r.from, r.to) }}<template v-if="r.now && r.weeks.length > 1">, {{ thisWeek(r.weeks) }}</template></small></p>
          </template>
          <template v-else>
            <span><Flag :size="24" aria-hidden="true" /><span class="visually-hidden">Gara: </span></span>
            <p><b>{{ r.race.name }}</b><small>{{ longDay(r.race.date) }}<template v-if="raceFacts(r.race)">. {{ raceFacts(r.race) }}</template></small></p>
          </template>
        </li>
      </ol>
      <p v-else-if="main" class="nx-gray">Le settimane fino alla gara compaiono qui quando il tuo coach scrive il piano.</p>
    </div>
    <div v-if="main || others.length" class="nx-week-side">
      <template v-if="main">
        <h2 class="nx-own-sub">La gara</h2>
        <dl class="nx-own-card">
          <div><dt>Quando</dt><dd>{{ longDay(main.date) }}</dd></div>
          <div v-if="main.distance"><dt>Quanto</dt><dd>{{ main.distance }}</dd></div>
          <div v-if="main.goal"><dt>Obiettivo</dt><dd>{{ main.goal }}</dd></div>
        </dl>
      </template>
      <template v-if="others.length">
        <h2 class="nx-own-sub">Altre gare</h2>
        <dl class="nx-own-card"><div v-for="r in others" :key="r.name + r.date"><dt>{{ formatDate(r.date) }}</dt><dd>{{ r.name }}<small v-if="raceFacts(r)">{{ raceFacts(r) }}</small></dd></div></dl>
      </template>
    </div>
  </section>
</template>
