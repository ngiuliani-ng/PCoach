<script setup lang="ts">
// Una seduta come la legge chi la deve fare (ADR 0102): in piedi, a un braccio di distanza. Il disegno, poi ogni parte in
// ordine con quanto dura e quanto forte, in numeri grandi.
import { computed } from "vue";
import { Check, MessageSquare } from "../ui/icons";
import type { OwnSession } from "@shared/access/ownView.ts";
import { zoneCountOf } from "@shared/workouts/zones.ts";
import { disciplineIcon, disciplineLabel } from "../../constants";
import { ownParts, ZONE_WORDS } from "../../domain/ownSession";
import { hoursText, minutesOf } from "../../domain/sessionText";
import { zoneHeight } from "../../domain/sessionShape";
import { zoneColor } from "../../domain/zoneTargets";
import { usePhone } from "../../composables/usePhone";
import { useOwnStore } from "../../stores/own";
import SessionShape from "../domain/SessionShape.vue";
import InfoTip from "../ui/InfoTip.vue";
import AthleteSay from "./AthleteSay.vue";

const props = defineProps<{ session: OwnSession; /** Il giorno, se non e' gia' scritto sopra. */ day?: string; /** Sul telefono, nell'elenco, c'e' ma non si vede. */ hidden?: boolean }>();
const own = useOwnStore();
const phone = usePhone();
const s = computed(() => props.session);
const minutes = computed(() => minutesOf(s.value, own.pace));
const parts = computed(() => ownParts(s.value, own.scalesAt(s.value.planned_date)));
const done = computed(() => s.value.done && [
  s.value.done.partial ? "In parte" : "Fatta", s.value.done.minutes ? `, ${hoursText(s.value.done.minutes)}` : "", s.value.done.rpe ? `. Sforzo ${s.value.done.rpe} su 10` : ""
].join(""));
const help = computed(() => {
  const t = own.view?.thresholds;
  const count = s.value.discipline === "running" ? zoneCountOf(t?.running?.zone_system) : s.value.discipline === "cycling" ? zoneCountOf(t?.cycling?.zone_system) : 7;
  return `Il disegno è largo quanto dura ogni parte e alto quanto è forte.\n${ZONE_WORDS.slice(0, count).map((w, i) => `Z${i + 1} ${w}`).join(", ")}.`;
});
/** Gia' passata: prima com'e' andata, poi che cosa prevedeva. Da fare: prima che cosa si fa. */
const past = computed(() => !!s.value.done || s.value.planned_date < (own.view?.today ?? ""));
/** La tacca accanto a ogni parte riprende altezza e colore del disegno. */
const TICK = 40;
const tick = (zone: number | null) => ({ height: `${zone === null ? TICK * 0.44 : zoneHeight(zone, TICK)}px`, background: zone === null ? "var(--neutral)" : zoneColor(zone) });
</script>

<template>
  <article class="nx-own-session">
    <header>
      <h2><component :is="disciplineIcon(s.discipline)" :size="25" aria-hidden="true" /><span class="visually-hidden">{{ disciplineLabel(s.discipline) }}: </span><span>{{ s.title }}<InfoTip v-if="parts.length" label="Come si legge la seduta" :text="help" /></span></h2>
      <b>{{ hoursText(minutes) }}</b>
      <p v-if="day">{{ day }}</p>
    </header>
    <p v-if="done" class="nx-own-done"><Check v-if="!s.done!.partial" :size="20" aria-hidden="true" />{{ done }}</p>
    <AthleteSay v-if="past" :session="s" :visible="!hidden" />
    <SessionShape v-if="minutes > 0" :workout="s" :scale="Math.max(minutes, s.done?.minutes ?? 0)" :pace="own.pace" :height="phone ? 96 : 132" :done="s.done?.minutes" fit />
    <ol v-if="parts.length" class="nx-own-parts">
      <li v-for="(p, i) in parts" :key="i">
        <p v-if="p.times" class="nx-own-times">{{ p.times }}</p>
        <div v-for="(x, j) in p.steps" :key="j" class="nx-own-step">
          <i :style="tick(x.zone)" aria-hidden="true"></i>
          <p class="nx-own-big"><b>{{ x.long.number }}</b>{{ ` ${x.long.unit}` }}</p>
          <p class="nx-own-big"><template v-if="x.value">{{ `${x.value.before} ` }}<b>{{ x.value.number }}</b>{{ " " }}<span>{{ x.value.unit }}</span></template></p>
          <p v-if="x.how" class="nx-own-how">{{ x.how }}</p>
        </div>
      </li>
    </ol>
    <p v-if="s.notes_for_athlete?.trim()" class="nx-own-note"><MessageSquare :size="20" aria-hidden="true" /><span class="visually-hidden">Dal tuo coach: </span><span>{{ s.notes_for_athlete.trim() }}</span></p>
    <AthleteSay v-if="!past" :session="s" :visible="!hidden" />
  </article>
</template>
