<script setup lang="ts">
// Il carico nel Percorso (ADR 0108): in alto fitness, fatica e forma di oggi, grandi; sotto, le due linee e la forma a
// colonne attorno allo zero, ognuna con il suo asse. Gli ultimi 90 giorni, e davanti solo le gare vicine: nessuna stima.
// Passando o toccando un giorno cambiano i numeri in alto: niente riquadro che copre il disegno. Le x vengono dalle date
// (ADR 0055). Un'unità del disegno è un pixel, così i testi restano di 14 px a ogni larghezza.
import { computed, onBeforeUnmount, onMounted, ref, useId } from "vue";
import { formatDate, formatSigned, fromTo, todayISO } from "../../constants";
import { chartDomain, chartScale, chartWindow, dateRatio, eventsInDomain, LOAD_CHART_DAYS, monthStarts } from "../../domain/loadChart";
import InfoTip from "../ui/InfoTip.vue";

type Entry = { date: string; ctl?: number | null; atl?: number | null; tsb?: number | null; workouts_count?: number };
type Race = { date: string; name: string; priority: string };

const props = withDefaults(defineProps<{ log: Entry[]; races?: Race[]; today?: string }>(), { races: () => [], today: () => todayISO() });
const summaryId = useId();

/** Un giorno senza nessuno dei tre valori non ha niente da mostrare. */
const entries = computed(() => chartWindow(props.log.filter((e) => e.ctl != null || e.atl != null || e.tsb != null), LOAD_CHART_DAYS, props.today));
const domain = computed(() => chartDomain(entries.value, props.today, props.races));

// ---------- Misure ----------
const LEFT = 32, TOP = 30, GAP = 26, FOOT = 22, INSET = 6, BADGE = 22, LABEL = 34;
const box = ref<HTMLElement | null>(null);
const width = ref(0);
const tall = ref(window.innerHeight);
const lines = computed(() => Math.round(Math.max(190, Math.min(300, tall.value * 0.25))));
const form = computed(() => Math.round(lines.value / 2));
const height = computed(() => TOP + lines.value + GAP + form.value + FOOT);
const bottom = computed(() => height.value - FOOT);
const measure = () => { width.value = box.value?.clientWidth ?? 0; tall.value = window.innerHeight; };
const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
onMounted(() => { measure(); if (box.value) observer?.observe(box.value); window.addEventListener("resize", measure); });
onBeforeUnmount(() => { observer?.disconnect(); window.removeEventListener("resize", measure); });

// ---------- Assi ----------
const plot = computed(() => Math.max(1, width.value - LEFT - 24));
const x = (date: string) => LEFT + 8 + (domain.value ? dateRatio(date, domain.value) : 0) * plot.value;
const scale = computed(() => chartScale(entries.value.flatMap((e) => [e.ctl, e.atl]).filter((v): v is number => v != null)));
const y = (v: number) => TOP + INSET + (1 - (v - scale.value.min) / (scale.value.max - scale.value.min)) * (lines.value - 2 * INSET);
const zero = computed(() => TOP + lines.value + GAP + form.value / 2);
const most = computed(() => Math.max(5, ...entries.value.map((e) => Math.abs(e.tsb ?? 0))) * 1.1);
const months = computed(() => {
  if (!domain.value) return [];
  return monthStarts(domain.value, LABEL / plot.value).map((d) => ({ d, x: x(d), text: formatDate(d, false).split(" ")[1] })).filter((m, i, all) => m.x < width.value - 10 && (!i || m.x - all[i - 1].x >= LABEL));
});

// ---------- Disegno ----------
const path = (key: "ctl" | "atl") => entries.value.filter((e) => e[key] != null).map((e, i) => `${i ? "L" : "M"}${x(e.date).toFixed(1)} ${y(e[key]!).toFixed(1)}`).join("");
const bars = computed(() => {
  const days = domain.value ? Math.max(1, (Date.parse(domain.value.end) - Date.parse(domain.value.start)) / 864e5) : 1;
  const w = Math.max(1, Math.min(16, (plot.value / days) * 0.7));
  return entries.value.filter((e) => e.tsb != null).map((e) => {
    const h = (Math.abs(e.tsb!) / most.value) * (form.value / 2);
    return { date: e.date, x: x(e.date) - w / 2, y: e.tsb! > 0 ? zero.value - h : zero.value, w, h: Math.max(1, h) };
  });
});
/** Due gare vicine: la lettera della più importante; dell'altra resta la linea. */
const marks = computed(() => {
  if (!domain.value) return [];
  const placed: number[] = [];
  return eventsInDomain(props.races, domain.value).sort((a, b) => a.priority.localeCompare(b.priority) || a.date.localeCompare(b.date)).map((r) => {
    const at = x(r.date), badge = placed.every((p) => Math.abs(p - at) >= BADGE + 4);
    if (badge) placed.push(at);
    return { ...r, x: at, badge };
  });
});
/** «oggi» sta sopra la sua linea; accanto a una gara si sposta, e senza posto non si scrive: lo dice il titolo. */
const todayMark = computed(() => {
  const at = x(props.today), half = 18;
  const free = (from: number, to: number) => from >= 0 && to <= width.value && marks.value.every((m) => !m.badge || to < m.x - BADGE / 2 - 3 || from > m.x + BADGE / 2 + 3);
  const anchor = free(at - half, at + half) ? "middle" : free(at - 2 * half, at) ? "end" : free(at, at + 2 * half) ? "start" : null;
  return { x: at, anchor };
});

// ---------- Il giorno che si legge ----------
/** Il giorno toccato, o scelto con la tastiera, resta; con il mouse si guarda passando. Nessuno: l'ultimo. */
const fixed = ref<string | null>(null);
const over = ref<string | null>(null);
const last = computed(() => entries.value.length - 1);
const index = computed(() => {
  const i = entries.value.findIndex((e) => e.date === (over.value ?? fixed.value));
  return i < 0 ? last.value : i;
});
const day = computed(() => entries.value[index.value]);
const whole = (v: number | null | undefined) => (v == null ? "—" : String(Math.round(v)));
const signed = (v: number | null | undefined) => (v == null ? "—" : formatSigned(v));
const activities = (e: Entry) => { const n = e.workouts_count ?? 0; return n === 0 ? "nessuna attività" : n === 1 ? "1 attività" : `${n} attività`; };
const racesOn = (date: string) => props.races.filter((r) => r.date === date).map((r) => r.name);
const when = computed(() => {
  if (!day.value) return "";
  if (index.value === last.value) return day.value.date === props.today ? "oggi" : fromTo(day.value.date, "al");
  return [formatDate(day.value.date, false), ...racesOn(day.value.date), activities(day.value)].join(", ");
});
const numbers = computed(() => [
  { key: "ctl", name: "Fitness", value: whole(day.value?.ctl), info: "Il carico medio di circa 42 giorni (CTL), letto da Intervals.icu." },
  { key: "atl", name: "Fatica", value: whole(day.value?.atl), info: "Il carico medio di circa 7 giorni (ATL), letto da Intervals.icu." },
  { key: "tsb", name: "Forma", value: signed(day.value?.tsb), info: "Fitness meno fatica (TSB).\nSopra zero è riposato, sotto zero ha caricato da poco." }
]);

const nearest = (e: PointerEvent) => {
  const at = e.clientX - (e.currentTarget as Element).getBoundingClientRect().left;
  return entries.value.reduce((best, n) => (Math.abs(x(n.date) - at) < Math.abs(x(best.date) - at) ? n : best)).date;
};
function onMove(e: PointerEvent) { if (e.pointerType === "mouse") over.value = nearest(e); else fixed.value = nearest(e); }
function onDown(e: PointerEvent) { fixed.value = nearest(e); }
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -7, PageUp: 7 };
function onKeydown(e: KeyboardEvent) {
  const to = e.key === "Home" ? 0 : e.key === "End" ? last.value : STEPS[e.key] ? index.value + STEPS[e.key] : null;
  if (to === null) return;
  e.preventDefault();
  over.value = null;
  fixed.value = entries.value[Math.max(0, Math.min(last.value, to))].date;
}

// ---------- A parole ----------
const spoken = computed(() => day.value && [`${formatDate(day.value.date)}: fitness ${whole(day.value.ctl)}, fatica ${whole(day.value.atl)}, forma ${signed(day.value.tsb)}`, activities(day.value), ...racesOn(day.value.date).map((n) => `gara ${n}`)].join(", "));
const summary = computed(() => {
  const end = entries.value.at(-1)!.date;
  const list = [...marks.value].sort((a, b) => a.date.localeCompare(b.date)).map((m) => `${m.name} ${fromTo(m.date, "il", true)}`);
  return `Carico ${fromTo(domain.value!.start, "dal", true)} ${fromTo(end, "al", true)}.` + (end < props.today ? ` Nessun dato dopo ${fromTo(end, "il", true)}.` : "") + (list.length ? ` Gare: ${list.join(", ")}.` : "");
});
</script>

<template>
  <section class="nx-load">
    <h2 class="nx-side-title">Carico <small v-if="day">{{ when }}</small></h2>
    <slot v-if="!entries.length" name="empty"><p>Nessun dato di carico.</p></slot>
    <template v-else>
      <dl class="nx-load-now">
        <div v-for="n in numbers" :key="n.key">
          <dt><i :class="n.key" aria-hidden="true"></i>{{ n.name }}<InfoTip :label="`Che cosa vuol dire ${n.name.toLowerCase()}`" :text="n.info" /></dt>
          <dd>{{ n.value }}</dd>
        </div>
      </dl>
      <p :id="summaryId" class="visually-hidden">{{ summary }}</p>
      <div ref="box" class="nx-load-box" :style="{ height: `${height}px` }">
        <svg v-if="width" class="nx-load-chart" :viewBox="`0 0 ${width} ${height}`" :width="width" :height="height" role="slider" tabindex="0" aria-label="Carico giorno per giorno" :aria-describedby="summaryId"
          aria-valuemin="0" :aria-valuemax="last" :aria-valuenow="index" :aria-valuetext="spoken" @pointermove="onMove" @pointerdown="onDown" @pointerleave="over = null" @keydown="onKeydown">
          <g v-for="t in scale.ticks" :key="t">
            <path class="grid" :d="`M${LEFT} ${y(t)}H${width}`" />
            <text :x="LEFT - 6" :y="y(t) + 5" text-anchor="end">{{ t }}</text>
          </g>
          <path class="zero" :d="`M${LEFT} ${zero}H${width}`" />
          <text :x="LEFT - 6" :y="zero + 5" text-anchor="end">0</text>
          <rect v-for="b in bars" :key="b.date" class="tsb" :x="b.x" :y="b.y" :width="b.w" :height="b.h" />
          <path class="atl" :d="path('atl')" />
          <path class="ctl" :d="path('ctl')" />
          <text v-for="m in months" :key="m.d" :x="m.x" :y="height - 4" :text-anchor="m.x < LEFT + 20 ? 'start' : 'middle'">{{ m.text }}</text>
          <path class="today" :d="`M${todayMark.x} 24V${bottom}`" />
          <text v-if="todayMark.anchor" class="strong" :x="todayMark.x" y="18" :text-anchor="todayMark.anchor">oggi</text>
          <g v-for="m in marks" :key="m.date + m.name" class="race" :class="{ goal: m.priority === 'A' }">
            <path :d="`M${m.x} 24V${bottom}`" />
            <template v-if="m.badge"><rect :x="m.x - BADGE / 2" y="2" :width="BADGE" :height="BADGE" rx="2" /><text :x="m.x" y="18" text-anchor="middle">{{ m.priority }}</text></template>
          </g>
          <g v-if="day" class="day">
            <path :d="`M${x(day.date)} 24V${bottom}`" />
            <circle v-if="day.atl != null" class="atl" :cx="x(day.date)" :cy="y(day.atl)" r="4.5" />
            <circle v-if="day.ctl != null" class="ctl" :cx="x(day.date)" :cy="y(day.ctl)" r="5.5" />
          </g>
        </svg>
      </div>
    </template>
  </section>
</template>
