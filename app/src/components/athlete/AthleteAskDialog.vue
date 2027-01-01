<script setup lang="ts">
// Le finestre di «I tuoi dati» (ADR 0104), una cosa per volta: nome, email, eta' e peso si salvano subito; giorni, gare e
// «Da sapere» partono come proposte, e decide il coach.
import { computed, reactive, ref } from "vue";
import { TriangleAlert, X } from "../ui/icons";
import { type AboutAsk, cardValue, type DayAsk, IDENTITY_KEYS, NOTE_MAX, type ProposalKind, RACE_SPORTS, type RaceAsk, readIdentity, readProposal, sameThing, SEXES, type Sex, withAsked } from "@shared/access/proposals.ts";
import { todayISO } from "@shared/workouts/calendar.ts";
import { useModalFocus } from "../../composables/useModalFocus";
import { showToast } from "../../composables/useToast";
import { DAY_LABELS, disciplineLabel } from "../../constants";
import { FACTOR_CHOICES, PRIORITY_CHOICES } from "../../domain/proposals";
import { hoursText } from "../../domain/sessionText";
import { useOwnStore } from "../../stores/own";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";

export type AskKind = "name" | "email" | "age" | "weight" | ProposalKind;
const props = defineProps<{ kind: AskKind; /** La gara; senza, una nuova. */ raceId?: string }>();
const emit = defineEmits<{ close: [] }>();
const own = useOwnStore();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const busy = ref(false);
/** Che cosa non va, e in quale campo; senza campo, in fondo. */
const wrong = ref<{ text: string; field: string } | null>(null);
const wrongIn = (field: string) => (wrong.value?.field === field ? wrong.value.text : undefined);
useModalFocus(root, () => { if (!busy.value) emit("close"); }, heading);

const me = own.view!.me, who = me.identity;
const asks = props.kind === "days" || props.kind === "about" || props.kind === "race";
/** L'identificativo che la gara nuova avra' anche nella scheda. */
const raceId = props.kind === "race" ? props.raceId ?? crypto.randomUUID() : null;
const open = asks ? own.view!.proposals.find((p) => p.state === "open" && sameThing(p, { kind: props.kind as ProposalKind, race_id: raceId })) : undefined;
const now = asks ? cardValue(me, props.kind as ProposalKind, raceId) : null;
/** Si riparte da cio' che ha gia' chiesto, sopra a com'e' adesso: intanto il coach puo' aver cambiato il resto. */
const start = JSON.parse(JSON.stringify((open && withAsked(open, now)) ?? now));
const sports = me.sports.filter((s) => (RACE_SPORTS as readonly string[]).includes(s));
const known = now as RaceAsk | null;
const form = reactive({
  ...who, days: (props.kind === "days" ? start : []) as DayAsk[], about: (props.kind === "about" ? start : { factors: [], note: "" }) as AboutAsk,
  race: (props.kind === "race" && start ? start : { name: "", date: "", discipline: sports.length > 2 ? "triathlon" : sports[0] ?? "running", distance: "", priority: "", goal: "" }) as RaceAsk
});
const title = { name: "Nome", email: "Email", age: "Età e sesso", weight: "Peso", days: "I tuoi giorni", about: "Da sapere", race: form.race.name || "Una gara nuova" }[props.kind];

const SEX_CHOICES: Record<Sex, string> = { female: "Donna", male: "Uomo", unspecified: "Non indicato" };
const TIMES = [30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300];
const timesOf = (d: DayAsk): [string, string][] => [...[...new Set([...TIMES, ...(d.minutes ? [d.minutes] : [])])].sort((a, b) => a - b).map((n): [string, string] => [String(n), `fino a ${hoursText(n)}`]), ["", "senza limite"]];
const dayName = Object.fromEntries(DAY_LABELS) as Record<string, string>;
const usual = Object.fromEntries(me.days.map((d) => [d.day, d.usual]));
const sportChoices = computed((): [string, string][] => [...new Set<string>([...RACE_SPORTS, ...(known?.discipline ? [known.discipline] : [])])].map((s) => [s, disciplineLabel(s)]));

const FIELDS = { name: ["name", "surname"], email: ["email"], age: ["birth_year", "sex"], weight: ["weight_kg"] } as const;
/** Cio' che e' stato cambiato, e basta. Un campo svuotato parte vuoto, e lo ferma il controllo. */
const changed = () => Object.fromEntries(FIELDS[props.kind as keyof typeof FIELDS].filter((k) => (form[k] ?? null) !== (who[k] ?? null)).map((k) => [k, form[k] ?? null]));

async function say(key: string, body: Record<string, unknown> & { action: "profile" | "propose" }, done: string) {
  busy.value = true;
  const refused = await own.say({ key, body: { ...body, day: todayISO() } });
  busy.value = false;
  if (refused) { wrong.value = { text: refused, field: props.kind === "email" ? "email" : "" }; return; }
  showToast(own.isQueued(key) ? "Salvato. Parte quando torna la rete." : done);
  emit("close");
}
function same() { showToast("È già così."); emit("close"); }
async function save() {
  const fields = changed();
  if (!Object.keys(fields).length) return same();
  const read = readIdentity(fields, todayISO());
  if (!read.ok) { wrong.value = { text: read.error, field: read.field ?? FIELDS[props.kind as keyof typeof FIELDS][0] }; return; }
  // Come finiranno nella scheda: «60,25» e' 60,3, e l'email e' minuscola.
  const names = Object.keys(fields) as (keyof typeof who)[];
  await say(`profile:${names.join("+")}`, { ...Object.fromEntries(names.map((k) => [k, read.value[IDENTITY_KEYS[k]]])), action: "profile", seen: Object.fromEntries(names.map((k) => [k, who[k]])) }, "Salvato.");
}
/** `gone`: la gara non la fa piu'. */
async function propose(gone = false) {
  const body = { action: "propose" as const, id: crypto.randomUUID(), kind: props.kind, race_id: raceId, seen: now, value: gone ? null : JSON.parse(JSON.stringify(props.kind === "days" ? form.days : props.kind === "about" ? form.about : form.race)) };
  const read = readProposal(body, me, todayISO());
  if (!read.ok) { wrong.value = { text: read.error, field: read.field ?? "" }; return; }
  // Uguale a com'e' adesso: se aveva chiesto altro, parte lo stesso e quella richiesta cade.
  if (read.value.same && !open) return same();
  await say(`propose:${props.kind}:${raceId ?? ""}`, body, read.value.same ? "Ritirata: resta com'è." : "Inviato al coach.");
}
async function submit() {
  if (busy.value) return;
  wrong.value = null;
  await (asks ? propose() : save());
  // Il fuoco sul campo da correggere.
  if (wrong.value) requestAnimationFrame(() => root.value?.querySelector<HTMLElement>('[aria-invalid="true"], .nx-pick.wrong input')?.focus());
}
</script>

<template>
  <div class="nx-veil" @click.self="!busy && emit('close')">
    <form ref="root" class="nx-dialog nx-say" role="dialog" aria-modal="true" aria-labelledby="ask-title" novalidate @submit.prevent="submit">
      <header>
        <h2 id="ask-title" ref="heading" tabindex="-1">{{ title }}</h2>
        <button v-if="!busy" type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <template v-if="kind === 'name'">
        <FormField v-model="form.name as never" label="Nome" :maxlength="60" autocomplete="given-name" :error="wrongIn('name')" />
        <FormField v-model="form.surname as never" label="Cognome" :maxlength="60" autocomplete="family-name" :error="wrongIn('surname')" />
      </template>
      <FormField v-else-if="kind === 'email'" v-model="form.email as never" label="Email" type="email" :maxlength="254" autocomplete="email" :error="wrongIn('email')"><InfoTip label="A che cosa serve" text="È quella con cui entri in PCoach." /></FormField>
      <template v-else-if="kind === 'age'">
        <FormField v-model="form.birth_year as never" label="Anno di nascita" type="number" :maxlength="4" :error="wrongIn('birth_year')" />
        <fieldset class="nx-pick">
          <legend>Sesso</legend>
          <div class="nx-choices"><label v-for="s in SEXES" :key="s"><input v-model="form.sex" type="radio" name="sesso" :value="s" /><span>{{ SEX_CHOICES[s] }}</span></label></div>
        </fieldset>
      </template>
      <FormField v-else-if="kind === 'weight'" v-model="form.weight_kg as never" label="Peso" type="number" unit="kg" :maxlength="5" :error="wrongIn('weight_kg')" />
      <ul v-else-if="kind === 'days'" class="nx-ask-days">
        <li v-for="d in form.days" :key="d.day">
          <label class="nx-check"><input v-model="d.active" type="checkbox" /><span>{{ dayName[d.day] }}</span></label>
          <FormField :label="`${dayName[d.day]}, quanto tempo`" bare type="select" :options="timesOf(d)" :disabled="!d.active" :model-value="d.minutes ?? ''" @update:model-value="d.minutes = Number($event) || null" />
          <small v-if="usual[d.day]">{{ usual[d.day] }}</small>
        </li>
      </ul>
      <template v-else-if="kind === 'about'">
        <fieldset class="nx-pick nx-ask-about">
          <legend class="visually-hidden">Che cosa ti riguarda</legend>
          <label v-for="[k, text] in FACTOR_CHOICES" :key="k" class="nx-check"><input v-model="form.about.factors" type="checkbox" :value="k" /><span>{{ text }}</span></label>
        </fieldset>
        <FormField v-model="form.about.note as never" label="Due parole" type="area" :rows="3" :maxlength="Math.max(NOTE_MAX, form.about.note.length)" placeholder="Se vuoi"><InfoTip label="Che cosa scrivere" text="Quello che rende più pesante allenarsi: il coach ne tiene conto. Basta il fatto, senza dettagli medici." /></FormField>
      </template>
      <template v-else>
        <FormField v-model="form.race.name as never" label="Nome" :maxlength="80" :error="wrongIn('name')" />
        <div class="nx-ask-two">
          <FormField v-model="form.race.date as never" label="Data" type="date" :min="todayISO()" :error="wrongIn('date')" />
          <FormField v-model="form.race.discipline as never" label="Sport" type="select" :options="sportChoices" :error="wrongIn('discipline')" />
        </div>
        <fieldset class="nx-pick" :class="{ wrong: wrongIn('priority') }">
          <legend>Quanto conta</legend>
          <div class="nx-choices"><label v-for="[k, text] in PRIORITY_CHOICES" :key="k"><input v-model="form.race.priority" type="radio" name="conta" :value="k" /><span>{{ text }}</span></label></div>
          <p v-if="wrongIn('priority')" class="nx-wrong" role="alert"><TriangleAlert :size="18" aria-hidden="true" />{{ wrongIn("priority") }}</p>
        </fieldset>
        <div class="nx-ask-two">
          <FormField v-model="form.race.distance as never" label="Distanza" placeholder="10 km" :maxlength="60" />
          <FormField v-model="form.race.goal as never" label="Obiettivo" placeholder="Se vuoi" :maxlength="60" />
        </div>
      </template>
      <p v-if="wrong && !wrong.field" class="nx-wrong" role="alert"><TriangleAlert :size="18" aria-hidden="true" />{{ wrong.text }}</p>
      <footer>
        <button type="submit" class="nx-button solid" :disabled="busy">{{ busy ? "Un momento…" : asks ? "Invia al coach" : "Salva" }}</button>
        <button v-if="kind === 'race' && known && (!open || open.value)" type="button" class="nx-button" :disabled="busy" @click="propose(true)">Non la faccio più</button>
        <button v-else type="button" class="nx-button" :disabled="busy" @click="$emit('close')">Annulla</button>
      </footer>
    </form>
  </div>
</template>
