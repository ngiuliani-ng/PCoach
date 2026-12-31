<script setup lang="ts">
// Grafico carico in SVG puro (ADR 0016): CTL (fitness) come linea piena color inchiostro,
// ATL (fatica) come linea sottile, TSB (forma) come banda tra lo zero e il valore, cosi'
// il segno si legge dalla posizione rispetto allo zero senza un colore dedicato. Gli
// allenamenti al giorno stanno in una striscia separata sotto il grafico. Crosshair e
// tooltip al passaggio del mouse o al tocco. Nessun preserveAspectRatio="none": il box CSS
// mantiene lo stesso rapporto del viewBox (aspect-ratio in base.css), quindi niente distorsione.
// Mostra gli ultimi 90 giorni fino a oggi, con l'asse y stretto sui valori, oggi (se il log e' fermo da
// giorni) e le gare del periodo (ADR 0055). Le x vengono dalle date, non dall'ordine delle voci.
import { computed, ref } from "vue";
import { formatDate, formatSigned, todayISO } from "../../constants";
import { nextUi } from "../../composables/useNextUi";
import { chartDomain, chartScale, chartWindow, dateRatio, eventsInDomain, LOAD_CHART_DAYS } from "../../domain/loadChart";

type Entry = { date: string; ctl?: number; atl?: number; tsb?: number; workouts_count?: number };
type ChartEvent = { date: string; name: string };

const props = withDefaults(defineProps<{ log: Entry[]; events?: ChartEvent[]; today?: string }>(), {
  events: () => [],
  today: () => todayISO()
});

// Le date stanno in una riga HTML sotto l'SVG (ADR 0055): dentro il viewBox, su un telefono lo spazio a loro
// riservato si rimpiccioliva sotto l'altezza del testo e le date coprivano la striscia degli allenamenti.
const W = 600, H = 184, padL = 34, padR = 8, padT = 10;
const STRIP_H = 14, STRIP_GAP = 8;
const innerW = W - padL - padR;
const innerH = H - padT - STRIP_GAP - STRIP_H;
const stripTop = padT + innerH + STRIP_GAP;

const sorted = computed(() => chartWindow(props.log, LOAD_CHART_DAYS, props.today));
const domain = computed(() => chartDomain(sorted.value, props.today));

const scale = computed(() => {
  const values: number[] = [];
  sorted.value.forEach((e) => {
    if (e.ctl != null) values.push(e.ctl);
    if (e.atl != null) values.push(e.atl);
    if (e.tsb != null) values.push(e.tsb);
  });
  return chartScale(values);
});

function xAt(date: string): number {
  return domain.value ? padL + dateRatio(date, domain.value) * innerW : padL + innerW / 2;
}
function x(i: number): number {
  return xAt(sorted.value[i].date);
}
// Oggi: una linea solo se il log e' fermo da giorni; con il log aggiornato oggi e' il bordo destro.
const todayX = computed(() => {
  const last = sorted.value.at(-1)?.date;
  return last && props.today > last ? xAt(props.today) : null;
});
const eventMarks = computed(() =>
  domain.value ? eventsInDomain(props.events, domain.value).map((e) => ({ ...e, x: xAt(e.date) })) : []
);
function y(v: number): number {
  const { min, max } = scale.value;
  const ratio = (v - min) / (max - min || 1);
  return padT + innerH - ratio * innerH;
}
const maxWorkouts = computed(() => Math.max(1, ...sorted.value.map((e) => e.workouts_count || 0)));
function barHeight(count: number): number {
  return (count / maxWorkouts.value) * STRIP_H;
}

function pathFor(key: "ctl" | "atl"): string {
  const pts = sorted.value
    .map((e, i) => (e[key] != null ? `${x(i)},${y(e[key] as number)}` : null))
    .filter(Boolean);
  return pts.length ? "M" + pts.join(" L") : "";
}

const tsbArea = computed(() => {
  const pts = sorted.value
    .map((e, i) => (e.tsb != null ? { x: x(i), y: y(e.tsb) } : null))
    .filter((p): p is { x: number; y: number } => p !== null);
  if (pts.length < 2) return "";
  const zero = y(0);
  return `M${pts[0].x},${zero} ` + pts.map((p) => `L${p.x},${p.y}`).join(" ") + ` L${pts.at(-1)!.x},${zero} Z`;
});

// Ultimo valore noto di ciascuna serie, mostrato nella legenda.
function latest(key: "ctl" | "atl" | "tsb"): number | null {
  for (let i = sorted.value.length - 1; i >= 0; i--) {
    const v = sorted.value[i][key];
    if (v != null) return v;
  }
  return null;
}
const current = computed(() => ({ ctl: latest("ctl"), atl: latest("atl"), tsb: latest("tsb") }));
const summary = computed(() => {
  const c = current.value;
  const parts = [];
  if (c.ctl != null) parts.push(`fitness ${Math.round(c.ctl)}`);
  if (c.atl != null) parts.push(`fatica ${Math.round(c.atl)}`);
  if (c.tsb != null) parts.push(`forma ${formatSigned(c.tsb)}`);
  const races = eventMarks.value.map((e) => `${e.name} il ${formatDate(e.date)}`);
  return `Grafico del carico dal ${formatDate(domain.value?.start)} al ${formatDate(domain.value?.end)}. Valori attuali: ${parts.join(", ")}.` +
    (todayX.value !== null ? ` Nessun dato dopo il ${formatDate(sorted.value.at(-1)?.date)}.` : "") +
    (races.length ? ` Gare: ${races.join(", ")}.` : "");
});

const hoverIndex = ref<number | null>(null);
const tooltipX = ref(50); // percentuale, non px: il box renderizzato è più stretto del viewBox su mobile

function relXFromClientX(svg: SVGSVGElement, clientX: number): number {
  const rect = svg.getBoundingClientRect();
  return ((clientX - rect.left) / rect.width) * W;
}
function updateHover(relX: number) {
  const n = sorted.value.length;
  if (n === 0) return;
  let nearest = 0;
  let best = Infinity;
  for (let i = 0; i < n; i++) {
    const d = Math.abs(x(i) - relX);
    if (d < best) {
      best = d;
      nearest = i;
    }
  }
  hoverIndex.value = nearest;
  const clampedX = Math.min(Math.max(x(nearest), 70), W - 70);
  tooltipX.value = (clampedX / W) * 100;
}
function onMouseMove(ev: MouseEvent) {
  updateHover(relXFromClientX(ev.currentTarget as SVGSVGElement, ev.clientX));
}
function onLeave() {
  hoverIndex.value = null;
}
function onTouchMove(ev: TouchEvent) {
  const touch = ev.touches[0];
  if (!touch) return;
  updateHover(relXFromClientX(ev.currentTarget as SVGSVGElement, touch.clientX));
}

// Da tastiera (ADR 0093): il grafico e' un cursore sui giorni, con gli stessi valori che si leggono passandoci sopra.
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -7, PageUp: 7 };
function moveTo(i: number) {
  updateHover(x(Math.max(0, Math.min(sorted.value.length - 1, i))));
}
function onKeydown(e: KeyboardEvent) {
  const end = sorted.value.length - 1;
  const to = e.key === "Home" ? 0 : e.key === "End" ? end : STEPS[e.key] ? (hoverIndex.value ?? end) + STEPS[e.key] : null;
  if (to === null) return;
  e.preventDefault();
  moveTo(to);
}
const slider = computed(() => {
  if (!nextUi.value) return { role: "img", "aria-label": summary.value };
  const i = hoverIndex.value ?? sorted.value.length - 1;
  const e = sorted.value[i];
  return {
    role: "slider", tabindex: 0, "aria-label": "Carico giorno per giorno", "aria-describedby": "load-summary", "aria-valuemin": 0, "aria-valuemax": sorted.value.length - 1, "aria-valuenow": i,
    "aria-valuetext": e ? `${formatDate(e.date)}: fitness ${fmt(e.ctl)}, fatica ${fmt(e.atl)}, forma ${e.tsb == null ? "—" : formatSigned(e.tsb)}` : "",
    onKeydown, onFocus: () => moveTo(hoverIndex.value ?? sorted.value.length - 1), onBlur: onLeave
  };
});

const hoverEntry = computed(() => (hoverIndex.value !== null ? sorted.value[hoverIndex.value] : null));
const hoverEvents = computed(() => (hoverEntry.value ? eventMarks.value.filter((e) => e.date === hoverEntry.value!.date) : []));
function fmt(v: number | undefined): string {
  return v == null ? "—" : String(Math.round(v));
}
</script>

<template>
  <div class="chart-wrap">
    <div v-if="!sorted.length" class="chart-empty">
      <slot name="empty"><p>Nessun dato di carico.</p></slot>
    </div>
    <template v-else>
      <!-- Etichette di assi e date in HTML sopra l'SVG: dentro l'SVG scalerebbero con il grafico e su
           un telefono scenderebbero sotto i 7px. Le posizioni sono percentuali del viewBox. -->
      <div class="chart-plot">
      <svg
        class="load-chart"
        :viewBox="`0 0 ${W} ${H}`"
        v-bind="slider"
        @mousemove="onMouseMove"
        @mouseleave="onLeave"
        @touchstart="onTouchMove"
        @touchmove="onTouchMove"
        @touchend="onLeave"
        @touchcancel="onLeave"
      >
        <g v-for="t in scale.ticks" :key="'tick-' + t">
          <line
            :x1="padL" :x2="W - padR" :y1="y(t)" :y2="y(t)"
            :stroke="t === 0 ? 'var(--text-muted)' : 'var(--border)'"
            :stroke-width="t === 0 ? 1 : 0.75"
          />
        </g>
        <path v-if="tsbArea" :d="tsbArea" fill="var(--chart-tsb)" />
        <path :d="pathFor('atl')" fill="none" stroke="var(--chart-atl)" stroke-width="1.25" />
        <path :d="pathFor('ctl')" fill="none" stroke="var(--chart-ctl)" stroke-width="2.25" />
        <rect
          v-for="(e, i) in sorted"
          :key="'bar-' + i"
          :x="x(i) - 1.5"
          :width="3"
          :y="stripTop + STRIP_H - barHeight(e.workouts_count || 0)"
          :height="barHeight(e.workouts_count || 0)"
          fill="var(--chart-bar)"
        />
        <line v-for="e in eventMarks" :key="'race-' + e.date" class="chart-race" :x1="e.x" :x2="e.x" :y1="padT" :y2="stripTop + STRIP_H" stroke="var(--text-muted)" stroke-width="1" />
        <line v-if="todayX !== null" class="chart-today" :x1="todayX" :x2="todayX" :y1="padT" :y2="stripTop + STRIP_H" stroke="var(--border-control)" stroke-dasharray="4,3" />
        <line v-if="hoverIndex !== null" :x1="x(hoverIndex)" :x2="x(hoverIndex)" :y1="padT" :y2="stripTop + STRIP_H" stroke="var(--border-control)" />
      </svg>
      <div class="chart-labels" aria-hidden="true">
        <span v-for="t in scale.ticks" :key="'label-' + t" class="chart-tick chart-num" :style="{ top: (y(t) / H) * 100 + '%', right: (1 - (padL - 6) / W) * 100 + '%' }">{{ t }}</span>
      </div>
      </div>
      <p v-if="nextUi" id="load-summary" class="visually-hidden">{{ summary }}</p>
      <div class="chart-dates" aria-hidden="true" :style="{ paddingLeft: (padL / W) * 100 + '%', paddingRight: (padR / W) * 100 + '%' }">
        <span class="chart-date">{{ formatDate(domain?.start) }}</span>
        <span class="chart-date">{{ formatDate(domain?.end) }}</span>
      </div>
      <div class="chart-tooltip" :class="{ visible: hoverEntry }" :style="{ left: tooltipX + '%' }" aria-hidden="true">
        <template v-if="hoverEntry">
          <div class="chart-tooltip-date">{{ formatDate(hoverEntry.date) }}</div>
          <dl>
            <dt>Fitness (CTL)</dt><dd>{{ fmt(hoverEntry.ctl) }}</dd>
            <dt>Fatica (ATL)</dt><dd>{{ fmt(hoverEntry.atl) }}</dd>
            <dt>Forma (TSB)</dt><dd>{{ hoverEntry.tsb == null ? "—" : formatSigned(hoverEntry.tsb) }}</dd>
            <dt>Allenamenti</dt><dd>{{ hoverEntry.workouts_count ?? 0 }}</dd>
            <template v-for="e in hoverEvents" :key="e.date + e.name"><dt>Gara</dt><dd>{{ e.name }}</dd></template>
          </dl>
        </template>
      </div>
      <ul class="chart-legend">
        <li><i class="swatch swatch-line" style="background: var(--chart-ctl)"></i>Fitness (CTL)<strong v-if="current.ctl != null">{{ Math.round(current.ctl) }}</strong></li>
        <li><i class="swatch swatch-line swatch-thin" style="background: var(--chart-atl)"></i>Fatica (ATL)<strong v-if="current.atl != null">{{ Math.round(current.atl) }}</strong></li>
        <li><i class="swatch" style="background: var(--chart-tsb)"></i>Forma (TSB)<strong v-if="current.tsb != null">{{ formatSigned(current.tsb) }}</strong></li>
        <li><i class="swatch swatch-bar" style="background: var(--chart-bar)"></i>Allenamenti al giorno</li>
        <li v-if="eventMarks.length"><i class="swatch swatch-race"></i>{{ eventMarks.length === 1 ? "Gara" : "Gare" }}</li>
        <li v-if="todayX !== null"><i class="swatch swatch-today"></i>Oggi</li>
      </ul>
    </template>
  </div>
</template>
