<script setup lang="ts">
// «Oggi» (ADR 0102, 0103, 0104): come sta, se vuole dirlo, e che cosa fare adesso. Poi la seduta che viene dopo, l'ultimo
// messaggio del coach e il suo carico.
import { computed, ref } from "vue";
import { addDaysISO, weekStartISO } from "@shared/workouts/calendar.ts";
import { Check } from "../ui/icons";
import type { OwnSession } from "@shared/access/ownView.ts";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { awayOn, inDays, longDay, nextRace, nextSessions, sessionsOn } from "../../domain/ownSession";
import { weekScale } from "../../domain/sessionShape";
import { MOOD_WORDS, reportOn } from "../../domain/ownSay";
import { minutesOf } from "../../domain/sessionText";
import { useOwnStore } from "../../stores/own";
import AthleteLoad from "./AthleteLoad.vue";
import AthleteMood from "./AthleteMood.vue";
import AthleteProposal from "./AthleteProposal.vue";
import AthletePushAsk from "./AthletePushAsk.vue";
import AthleteReport from "./AthleteReport.vue";
import AthleteRow from "./AthleteRow.vue";
import AthleteSession from "./AthleteSession.vue";

const own = useOwnStore();
const view = computed(() => own.view!);
const today = computed(() => view.value.today);
const sessions = computed(() => sessionsOn(view.value.sessions, today.value));
/** Con due sedute si apre la prima da fare; l'altra e' a un tocco. */
const picked = ref<string | null>(null);
const shown = computed(() => sessions.value.find((s) => s.id === picked.value) ?? sessions.value.find((s) => !s.done) ?? sessions.value[0] ?? null);

/** Basta lo sport; con due sedute dello stesso sport serve il titolo. */
const pickName = (s: OwnSession) => (sessions.value.filter((x) => x.discipline === s.discipline).length > 1 ? s.title : disciplineLabel(s.discipline));

const week = computed(() => { const from = weekStartISO(today.value), to = addDaysISO(from, 6); return view.value.sessions.filter((s) => s.planned_date >= from && s.planned_date <= to); });
const doneCount = computed(() => week.value.filter((s) => s.done).length);
const race = computed(() => nextRace(view.value.races, today.value));
const racesToday = computed(() => view.value.races.filter((r) => r.date === today.value));
const away = computed(() => awayOn(view.value.absences, today.value));
const after = computed(() => nextSessions(view.value.sessions, today.value));
const afterDay = computed(() => { const d = after.value[0].planned_date; return d === addDaysISO(today.value, 1) ? "Domani" : longDay(d).replace(/^./, (c) => c.toUpperCase()); });
const scale = computed(() => weekScale(after.value.map((s) => minutesOf(s, own.pace))));
const message = computed(() => own.latest);
/** Un messaggio ancora da leggere viene prima. */
const blocks = computed(() => { const list = [after.value.length ? "next" : "", message.value ? "message" : ""].filter(Boolean); return own.unread ? list.reverse() : list; });
/** Le risposte del coach alle sue proposte, finche' non tocca «Ho visto». */
const answers = computed(() => view.value.proposals.filter((p) => p.state !== "open"));

const changing = ref(false);
const moodEl = ref<InstanceType<typeof AthleteMood> | null>(null);
async function change() { changing.value = !changing.value; if (changing.value) await moodEl.value?.focus(); }
/** Le risposte da leggere, e le segnalazioni di oggi che non si leggono gia' sotto una seduta. */
const reports = computed(() => view.value.reports.filter((r) => (r.state === "answered" ? !r.seen
  : r.from_day <= today.value && (r.from_mood || !sessions.value.some((s) => !s.done && reportOn(s, [r]))))));
</script>

<template>
  <section class="nx-week both nx-own-page">
    <div class="nx-week-list">
      <p class="nx-own-facts">
        <span class="nx-own-wide"><b>{{ longDay(today) }}</b></span>
        <span v-if="week.length"><b>{{ doneCount }} di {{ week.length }}</b> {{ week.length === 1 ? "fatta" : "fatte" }} questa settimana</span>
        <span v-if="race">gara <b>{{ inDays(race.date, today) }}</b></span>
        <span v-if="view.mood"><button type="button" class="nx-link" :aria-expanded="changing" @click="change">{{ MOOD_WORDS[view.mood] }}<span class="visually-hidden">. Cambia</span></button></span>
      </p>
      <AthleteMood ref="moodEl" v-model:changing="changing" />
      <AthleteReport v-for="r in reports" :key="r.id" :report="r" />
      <AthleteProposal v-for="p in answers" :key="p.id" :proposal="p" />
      <AthletePushAsk />
      <div v-for="r in racesToday" :key="r.name" class="nx-own-calm"><h2>Oggi si gara</h2><p>{{ r.name }}</p></div>
      <template v-if="shown">
        <div v-if="sessions.length > 1" class="nx-own-pick" role="group" aria-label="Le sedute di oggi">
          <button v-for="s in sessions" :key="s.id" type="button" :aria-pressed="s.id === shown.id" @click="picked = s.id"><component :is="disciplineIcon(s.discipline)" :size="20" aria-hidden="true" /><span>{{ pickName(s) }}</span><Check v-if="s.done" :size="18" aria-label="fatta" /></button>
        </div>
        <AthleteSession :key="shown.id" :session="shown" />
      </template>
      <div v-else-if="away" class="nx-own-calm"><h2>Assente</h2><p>{{ away.to > today ? `Fino a ${longDay(away.to)}.` : "Solo oggi." }}</p></div>
      <div v-else-if="!racesToday.length" class="nx-own-calm"><h2>Oggi riposo</h2><p v-if="!after.length">Le prossime sedute compaiono qui quando il tuo coach le manda.</p></div>
      <AthleteLoad />
    </div>
    <div v-if="after.length || message" class="nx-week-side">
      <template v-for="block in blocks" :key="block">
        <template v-if="block === 'next'">
          <h2 class="nx-own-sub">{{ afterDay }}</h2>
          <AthleteRow v-for="s in after" :key="s.id" :session="s" :scale="scale" />
        </template>
        <template v-else>
          <h2 class="nx-own-sub">{{ own.unread ? "Nuovo messaggio" : "Ultimo messaggio" }}</h2>
          <p class="nx-own-brief">{{ message!.text }}</p>
          <p><RouterLink class="nx-link" :to="{ name: 'own-messages' }">Leggi tutto</RouterLink></p>
        </template>
      </template>
    </div>
  </section>
</template>
