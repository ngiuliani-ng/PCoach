<script setup lang="ts">
// Scheda, una soglia (ADR 0095): quanto vale oggi, le differenze con Intervals.icu, le zone che ne vengono e le rilevazioni
// di prima. Le vecchie danno watt e passi delle sedute passate: si correggono solo se lo si chiede.
import { computed, nextTick, ref, toRaw, watch } from "vue";
import { ArrowRight, Plus } from "../ui/icons";
import { addDaysISO } from "@shared/workouts/calendar.ts";
import { usesZones } from "@shared/workouts/icuDiff.ts";
import { measuresOf } from "@shared/workouts/measures.ts";
import { entryOf, formatPace, heartOf, indoorFtp, indoorPctError, indoorPctOf, parsePace } from "@shared/workouts/thresholds.ts";
import { zoneCountOf } from "@shared/workouts/zones.ts";
import { BIKE_THRESHOLD_FIELDS, formatDate, fromTo, RUN_THRESHOLD_FIELDS, SOURCE_OPTIONS, SWIM_THRESHOLD_FIELDS } from "../../constants";
import { alsoIntervals, type IcuAlignment } from "../../composables/useIcuAlignment";
import { keepFocus } from "../../composables/keepFocus";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useToday } from "../../composables/useToday";
import { MAIN_THRESHOLD, type ThresholdSport } from "../../domain/profileErrors";
import { logOf, sportsWithThreshold, THRESHOLD_EXAMPLE, THRESHOLD_NAME, THRESHOLD_SPORTS, THRESHOLD_UNIT, thresholdCell, type Entry } from "../../domain/profileView";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";
import MeasurePick from "./MeasurePick.vue";
import WhichValue from "./WhichValue.vue";
import ZoneScale from "./ZoneScale.vue";

const props = defineProps<{ sport: ThresholdSport; errors: Record<string, string>; alignment: IcuAlignment }>();
const emit = defineEmits<{ open: [part: string] }>();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const today = useToday();
const root = ref<HTMLElement | null>(null);
const FIELDS = { running: RUN_THRESHOLD_FIELDS, cycling: BIKE_THRESHOLD_FIELDS, swimming: SWIM_THRESHOLD_FIELDS };
const key = computed(() => MAIN_THRESHOLD[props.sport]);
const profile = computed(() => athletes.currentProfile!);
const rows = computed(() => logOf(profile.value, props.sport));
const shown = computed(() => rows.value.map((row, index) => ({ row, index })).reverse());
/** La rilevazione da cui viene il valore di oggi: una piu' recente senza quel valore non lo cambia. */
const main = computed(() => { const e = entryOf(rows.value, key.value); return e ? rows.value.indexOf(e) : rows.value.length - 1; });
const cell = computed(() => thresholdCell(profile.value, props.sport, today.value));
const others = computed(() => shown.value.filter((s) => s.index !== main.value && !isOpen(s.row)));
const origins = computed(() => FIELDS[props.sport].find((f) => f.key === "test_type")?.options);

/** Le rilevazioni aperte per scriverle: una nuova, una da correggere, quella con un errore. */
const editing = ref(new Set<Entry>());
const isOpen = (row: Entry) => editing.value.has(toRaw(row));
// ---------- Battiti (ADR 0105) ----------
const HEART = [["lthr_bpm", "FC di soglia", "lthr"], ["max_hr_bpm", "FC massima", "max"]] as const;
const heart = computed(() => (props.sport === "swimming" ? { lthr: null, max: null } : heartOf(profile.value.physiological_thresholds, props.sport)));
const byHeart = computed(() => props.sport !== "swimming" && measuresOf(profile.value.physiological_thresholds)[props.sport] === "hr");
const heartBounds = computed(() => (props.sport === "swimming" || !heart.value.lthr ? null : settings.savedZoneModels[`${props.sport}_hr`]?.[system.value as 5 | 7]?.bounds ?? null));
/** «Battiti» di una rilevazione: i suoi, o quelli che restano se e' piu' recente della rilevazione da cui vengono. */
const beatsOf = (row: Entry, index: number) => HEART.map(([k, label, h]) => {
  const from = entryOf(rows.value, k);
  return { k, label, now: row[k] ?? null, before: !row[k] && from && index > rows.value.indexOf(from) ? heart.value[h] : null };
});
const beatsText = (row: Entry, index: number) => beatsOf(row, index).map((x, i) => (x.now ?? x.before) && `${["soglia", "massima"][i]} ${x.now ?? x.before}`).filter(Boolean).join(", ");
const stays = (v: string | number | null) => (v ? `resta ${v}` : undefined);

const hasMore = (row: Entry) => !!row.note || !!row.test_type || row.source === "intervals_icu_sync";
/** «Altri dati» aperti: all'inizio se c'e' qualcosa, poi solo come vuole chi scrive. Seguendo i valori si chiuderebbero svuotandone uno. */
const more = ref(new Set<Entry>());
const setMore = (row: Entry, on: boolean) => { const next = new Set(more.value); if (on) next.add(toRaw(row)); else next.delete(toRaw(row)); more.value = next; };
/** «Battiti», allo stesso modo. */
const beats = ref(new Set<Entry>());
const setBeats = (row: Entry, on: boolean) => { const next = new Set(beats.value); if (on) next.add(toRaw(row)); else next.delete(toRaw(row)); beats.value = next; };
const edit = (row: Entry) => { if (!isOpen(row)) { setMore(row, hasMore(row)); setBeats(row, props.sport === "running" || byHeart.value || !!row.lthr_bpm || !!row.max_hr_bpm); } editing.value = new Set([...editing.value, toRaw(row)]); };
watch(() => athletes.baselineSnapshot, () => { editing.value = new Set(); });
watch(() => props.errors, (e) => rows.value.forEach((r, i) => { if (Object.keys(e).some((p) => p.startsWith(`thresholds.${props.sport}.${i}.`))) {
  edit(r);
  if (HEART.some(([k]) => e[`thresholds.${props.sport}.${i}.${k}`])) setBeats(r, true);
} }), { immediate: true });
const focusValue = (i: number) => void nextTick(() => root.value?.querySelector<HTMLElement>(`[data-path="thresholds.${props.sport}.${i}.${key.value}"]`)?.focus());
function correct(row: Entry, i: number) { edit(row); focusValue(i); }
function add() {
  // Un valore lasciato vuoto resta quello di prima (ADR 0096): i battiti di solito non cambiano con il passo o con l'FTP.
  const row: Entry = { date: today.value, source: "manual", note: "" };
  rows.value.push(row);
  edit(rows.value.at(-1)!);
  focusValue(rows.value.length - 1);
}
/** Una rilevazione gia' salvata non sparisce con un tocco. */
async function remove(e: Event, row: Entry, i: number) {
  const focus = keepFocus(e);
  const known = (saved.value?.physiological_thresholds?.[props.sport]?.thresholds_log ?? []).length;
  if (i < known && !(await confirmDialog(`Togliere la rilevazione${row.date ? ` ${fromTo(row.date, "del", true)}` : ""}?`, { confirmLabel: "Togli la rilevazione", cancelLabel: "Mantieni" }))) return;
  const at = rows.value.indexOf(row);
  if (at >= 0) rows.value.splice(at, 1);
  await focus();
}
const set = (row: Entry, k: string, v: unknown) => { if (v === undefined || v === "") delete row[k]; else row[k] = v; };
/** Gli sport senza soglia in elenco: la loro si puo' scrivere lo stesso. */
const otherSports = computed(() => THRESHOLD_SPORTS.filter((s) => s !== props.sport && !sportsWithThreshold(profile.value).includes(s)));
/** Ogni rilevazione con i suoi valori. Quella in testa senza i battiti: quelli di oggi possono venire da un'altra. */
const brief = (row: Entry, without = "") => [
  ...(without ? [] : HEART.filter(([k]) => row[k]).map(([k, l]) => `${l} ${row[k]}`)),
  ...FIELDS[props.sport].filter((f) => f.key !== without && f.key !== "lthr_bpm" && row[f.key] !== undefined && row[f.key] !== null && row[f.key] !== "").map((f) => f.brief(f.options?.find(([v]) => v === row[f.key])?.[1] ?? String(row[f.key]))),
  ...(row.source === "intervals_icu_sync" ? ["da Intervals.icu"] : [])
].join(", ") || (without ? "" : "nessun valore");

// ---------- Vasca ----------
const POOLS: [number, string][] = [[25, "25 m"], [50, "50 m"], [0, "Tutte e due"]];
const pool = computed({
  get: () => profile.value.physiological_thresholds?.swimming?.pool_length_m ?? 0,
  set: (n) => { const t = (profile.value.physiological_thresholds ??= {}); const s = (t.swimming ??= {}); if (n) s.pool_length_m = n as 25; else delete s.pool_length_m; }
});

// ---------- Zone ----------
const system = computed({
  get: () => (props.sport === "swimming" ? 7 : zoneCountOf(profile.value.physiological_thresholds?.[props.sport]?.zone_system)),
  set: (n) => { if (props.sport !== "swimming") profile.value.physiological_thresholds![props.sport]!.zone_system = `${n}-zone` as "5-zone"; }
});
const MODEL = { running: "running_pace", cycling: "cycling_power", swimming: "swimming_pace" } as const;
const bounds = computed(() => (settings.savedZoneModels[MODEL[props.sport]] as Record<number, { bounds: number[] } | undefined>)[system.value]?.bounds ?? null);
const threshold = computed(() => (props.sport === "cycling" ? Number(cell.value.value) || null : parsePace(cell.value.value)));
const write = (pct: number, of = threshold.value!) => (props.sport === "cycling" ? String(Math.round((of * pct) / 100)) : formatPace((of * 100) / pct));
// ---------- Rispetto a Intervals.icu, e prima di salvare (ADR 0096) ----------
const differs = computed(() => props.alignment.compares.value.find((c) => c.sport === props.sport) ?? null);
/** Con la scheda da salvare non si sceglie: il valore scritto qui potrebbe non essere quello di prima. */
const compare = computed(() => (athletes.isDirty ? null : differs.value));
const toWrite = computed(() => props.alignment.pending.value.filter((d) => d.discipline === props.sport));
const saved = computed(() => athletes.athletes[athletes.currentId ?? ""] ?? null);
const pct = computed(() => indoorPctOf(profile.value.physiological_thresholds, settings.savedZoneModels.indoor_pct));
const ownPct = computed(() => profile.value.physiological_thresholds?.cycling?.indoor_pct as unknown);
const indoorWatts = (ftp: number, p = pct.value) => `${indoorFtp(ftp, p)} W`;
function setPct(v: unknown) { const c = profile.value.physiological_thresholds!.cycling!; if (v === undefined || v === "") delete c.indoor_pct; else c.indoor_pct = v as number; }
/** Che cosa cambia nelle sedute con la soglia in modifica. */
const effect = computed(() => {
  if (!athletes.isDirty || !saved.value || !threshold.value || !bounds.value) return null;
  const old = thresholdCell(saved.value, props.sport, today.value).value;
  const was = props.sport === "cycling" ? Number(old) || null : parsePace(old);
  if (!was || was === threshold.value) return null;
  const unit = props.sport === "cycling" ? " W" : ` ${THRESHOLD_UNIT[props.sport]}`;
  const z4 = (v: number) => `${write(bounds.value![2], v)}–${write(bounds.value![3], v)}${unit}`;
  const touched = props.alignment.ahead.value.filter((w) => w.discipline === props.sport && w.primary_target === (props.sport === "cycling" ? "power" : "pace") && usesZones(w)).map((w) => w.planned_date).sort();
  const soon = touched[0] === today.value ? "Oggi" : touched[0] === addDaysISO(today.value, 1) ? "Domani" : null;
  return { n: touched.length, from: z4(was), to: z4(threshold.value), soon, indoor: props.sport === "cycling" ? { from: indoorWatts(was, indoorPctOf(saved.value.physiological_thresholds, settings.savedZoneModels.indoor_pct)), to: indoorWatts(threshold.value) } : null };
});
const sweetSpot = computed(() => {
  const s = settings.savedZoneModels.sweet_spot;
  return props.sport === "cycling" && threshold.value ? `Sweet Spot ${Math.round((threshold.value * s.min) / 100)}–${Math.round((threshold.value * s.max) / 100)} W` : null;
});
</script>

<template>
  <div ref="root" class="nx-part">
    <p v-if="differs?.rows.length && !compare" class="nx-note">Su Intervals.icu è diversa. Salva o annulla le modifiche, poi scegli quale vale.</p>
    <WhichValue v-if="compare?.rows.length" :c="compare" :busy="alignment.busy.value" @resolve="(...x) => alignment.resolve(...x)" @accept="alignment.accept(compare)" />

    <template v-for="{ row, index } in shown" :key="index">
      <div v-if="index === main || isOpen(row)" :class="{ 'nx-entry': isOpen(row) }">
        <template v-if="isOpen(row)">
          <h3 v-if="index < main">Rilevazione di prima</h3>
          <div class="nx-fields">
            <FormField :label="THRESHOLD_NAME[sport]" :type="sport === 'cycling' ? 'number' : 'text'" :unit="THRESHOLD_UNIT[sport]" :placeholder="(index > main && stays(cell.value)) || THRESHOLD_EXAMPLE[sport]" :path="`thresholds.${sport}.${index}.${key}`"
              :error="errors[`thresholds.${sport}.${index}.${key}`]" :model-value="row[key]" @update:model-value="set(row, key, $event)" />
            <FormField label="Data" type="date" :max="today" :path="`thresholds.${sport}.${index}.date`" :error="errors[`thresholds.${sport}.${index}.date`]" :model-value="row.date" @update:model-value="row.date = $event" />
          </div>
          <details v-if="sport !== 'swimming'" class="nx-fold" :open="beats.has(toRaw(row))" @toggle="setBeats(row, ($event.target as HTMLDetailsElement).open)">
            <summary>Battiti<small>{{ beatsText(row, index) || "servono per le sedute a frequenza" }}</small></summary>
            <div class="nx-fields">
              <FormField v-for="{ k, label, before } in beatsOf(row, index)" :key="k" :label="label" type="number" unit="bpm" :placeholder="stays(before)" :path="`thresholds.${sport}.${index}.${k}`" :error="errors[`thresholds.${sport}.${index}.${k}`]" :model-value="row[k]" @update:model-value="set(row, k, $event)" />
            </div>
          </details>
          <details class="nx-fold" :open="more.has(toRaw(row))" @toggle="setMore(row, ($event.target as HTMLDetailsElement).open)">
            <summary>Altri dati</summary>
            <div class="nx-part">
              <div class="nx-fields">
                <FormField v-if="origins" label="Da dove viene" type="select" :options="[['', 'Non indicato'], ...origins]" :model-value="row.test_type" @update:model-value="set(row, 'test_type', $event)" />
                <FormField label="Fonte" type="select" :options="SOURCE_OPTIONS" :model-value="row.source" @update:model-value="row.source = $event" />
              </div>
              <FormField label="Nota" :model-value="row.note" @update:model-value="row.note = $event" />
            </div>
          </details>
          <p class="nx-command-row"><button type="button" class="nx-link" @click="remove($event, row, index)">Togli la rilevazione</button></p>
        </template>
        <template v-else>
          <p class="nx-threshold"><b>{{ cell.value ?? "Nessun valore" }} <small v-if="cell.value">{{ THRESHOLD_UNIT[sport] }}</small></b><span>{{ [row.date ? formatDate(row.date) : "senza data", brief(row, key), heart.lthr && `FC di soglia ${heart.lthr}`].filter(Boolean).join(", ") }}</span></p>
          <p v-if="row.note" class="nx-gray">{{ row.note }}</p>
          <p class="nx-command-row"><button type="button" class="nx-button" @click="add"><Plus :size="18" aria-hidden="true" />Nuova rilevazione</button><button type="button" class="nx-link" @click="correct(row, index)">Correggi</button></p>
        </template>
      </div>
    </template>
    <div v-if="!rows.length">
      <p>{{ sport === "cycling" ? "Nessun FTP: le sedute si scrivono a frequenza, e serve la FC di soglia." : "Senza, le sedute di questo sport non partono e non si giudicano." }}</p>
      <p class="nx-command-row"><button type="button" class="nx-button" @click="add"><Plus :size="18" aria-hidden="true" />Aggiungi la soglia</button></p>
    </div>

    <template v-if="compare">
      <p v-for="d in compare.oneSided" :key="d.value" class="nx-command-row nx-onesided"><span>{{ d.pcoach === null ? `Su Intervals.icu: ${d.name} ${d.intervals}` : `${d.name}: su Intervals.icu manca` }}</span><button v-if="d.pcoach !== null || d.take !== null" type="button" class="nx-link" :disabled="alignment.busy.value" @click="alignment.resolve([d], d.pcoach === null ? [d.value] : [], today)">{{ d.pcoach === null ? "Prendi" : "Aggiungilo" }}</button></p>
    </template>

    <div v-if="sport === 'cycling' && threshold" class="nx-indoor">
      <FormField label="Rulli, in meno della strada" type="number" unit="%" path="thresholds.cycling.indoor_pct" :placeholder="String(settings.savedZoneModels.indoor_pct).replace('.', ',')" :error="errors['thresholds.cycling.indoor_pct']" :model-value="ownPct" @update:model-value="setPct($event)"><InfoTip label="I rulli" text="Sui rulli di solito si fanno meno watt che su strada. Quando cambia l'FTP, i watt sui rulli cambiano da soli. Vuoto: vale la percentuale delle Impostazioni, uguale per tutti." /></FormField>
      <p v-if="ownPct === undefined || ownPct === null || !indoorPctError(ownPct)"><b>{{ indoorWatts(threshold) }}</b></p>
    </div>

    <fieldset v-if="sport === 'swimming'" class="nx-pick">
      <legend>Vasca<InfoTip label="La vasca" text="Le distanze degli step devono finire a bordo. Con «Tutte e due» sono multipli di 50 m. Claude lo sa; una seduta che non ci sta è da verificare." /></legend>
      <div class="nx-choices short"><label v-for="[v, l] in POOLS" :key="l"><input v-model="pool" type="radio" name="vasca" :value="v" /><span>{{ l }}</span></label></div>
    </fieldset>

    <MeasurePick v-if="sport === 'running' ? rows.length : sport === 'cycling' && threshold" :sport="sport as 'running' | 'cycling'" />
    <p v-else-if="sport === 'cycling' && rows.length && !heart.lthr" class="nx-note">Senza FTP le sedute vanno a frequenza, e manca la FC di soglia: non partono.</p>

    <div v-if="effect" class="nx-impact" role="status">
      <p>{{ effect.n === 1 ? "Una seduta cambia. " : effect.n ? `${effect.n} sedute cambiano. ` : "" }}Z4: <s>{{ effect.from }}</s> <ArrowRight :size="16" aria-label="diventa" /> <b>{{ effect.to }}</b></p>
      <p v-if="effect.indoor && effect.indoor.from !== effect.indoor.to">Rulli: <s>{{ effect.indoor.from }}</s> <ArrowRight :size="16" aria-label="diventa" /> <b>{{ effect.indoor.to }}</b></p>
      <p v-if="effect.soon" class="nx-gray">{{ effect.soon }} ha una seduta: avvisa l'atleta.</p>
    </div>
    <label v-if="toWrite.length" class="nx-check"><input v-model="alsoIntervals" type="checkbox" role="switch" /><span>Aggiorna anche Intervals.icu</span></label>
    <p v-if="toWrite.length && !alsoIntervals" class="nx-note">Le sedute che usano quel valore non partono finché i due sono diversi.</p>

    <section v-if="sport !== 'swimming' || threshold" class="nx-set">
      <div class="nx-set-head"><h3>Zone<InfoTip label="Le zone" :text="sport === 'swimming' ? 'Il nuoto ha sempre 7 zone. I limiti stanno nelle Impostazioni.' : 'In quante zone si dividono le sedute. Il numero deve essere uguale su Intervals.icu; i limiti stanno nelle Impostazioni.'" /></h3>
      <div v-if="sport !== 'swimming'" class="nx-choices short" role="group" aria-label="Quante zone"><label v-for="n in [5, 7] as const" :key="n"><input v-model="system" type="radio" :name="`zone-${sport}`" :value="n" /><span>{{ n }}<span class="visually-hidden"> zone</span></span></label></div></div>
      <ZoneScale v-if="threshold && bounds" :bounds="bounds" :write="(p: number) => write(p)" :note="sweetSpot" />
      <details v-if="heartBounds" class="nx-fold" :open="byHeart">
        <summary>In battiti<small>FC di soglia {{ heart.lthr }}</small></summary>
        <ZoneScale :bounds="heartBounds" :write="(p: number) => String(Math.round((heart.lthr! * p) / 100))" />
      </details>
      <p v-if="compare?.waiting" class="nx-note">Su Intervals.icu le zone cambiano con il primo invio di una seduta verificata.</p>
    </section>

    <section v-if="others.length" class="nx-set">
      <h3>{{ others.some((s) => s.index > main) ? "Altre rilevazioni" : "Prima" }}</h3>
      <ul class="nx-older">
        <template v-for="{ row, index } in others" :key="index"><li><span>{{ brief(row) }}<small>{{ [row.date ? formatDate(row.date) : "senza data", row.note].filter(Boolean).join(", ") }}</small></span><button type="button" class="nx-link" :aria-label="row.date ? `Correggi la rilevazione ${fromTo(row.date, 'del', true)}` : 'Correggi la rilevazione senza data'" @click="correct(row, index)">Correggi</button></li></template>
      </ul>
    </section>
    <p v-if="otherSports.length" class="nx-command-row"><button v-for="s in otherSports" :key="s" type="button" class="nx-link" @click="emit('open', `soglia-${s}`)">Soglia {{ s === "swimming" ? "del nuoto" : s === "cycling" ? "della bici" : "della corsa" }}</button></p>
  </div>
</template>
