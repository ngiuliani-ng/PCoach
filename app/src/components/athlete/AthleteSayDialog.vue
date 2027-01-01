<script setup lang="ts">
// Le cose che l'atleta scrive al coach (ADR 0103): che cos'ha quando sta male, che non riesce, com'e' andata. Pochi tocchi,
// due parole solo se vuole. Le sedute non cambiano: decide il coach.
import { computed, reactive, ref } from "vue";
import { CircleAlert, Minus, Plus, X } from "lucide-vue-next";
import type { ReportReason } from "@shared/access/reports.ts";
import type { OwnSession } from "@shared/access/ownView.ts";
import { addDaysISO, todayISO } from "@shared/workouts/calendar.ts";
import { useModalFocus } from "../../composables/useModalFocus";
import { showToast } from "../../composables/useToast";
import { disciplineLabel } from "../../constants";
import { BAD_CHOICES, CANNOT_CHOICES } from "../../domain/ownSay";
import { longDay } from "../../domain/ownSession";
import { RPE_SCALE, rpeFeel, rpeLabel } from "../../domain/rpe";
import { hoursText, minutesOf } from "../../domain/sessionText";
import type { Saying } from "../../services/own";
import { useOwnStore } from "../../stores/own";
import FormField from "../ui/FormField.vue";
import InfoTip from "../ui/InfoTip.vue";

const props = defineProps<{ kind: "bad" | "cannot" | "tell" | "not_done"; session?: OwnSession }>();
const emit = defineEmits<{ close: [] }>();
const own = useOwnStore();
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
const busy = ref(false);
const wrong = reactive({ first: "", second: "", all: "" });
useModalFocus(root, () => { if (!busy.value) emit("close"); }, heading);

const s = props.session;
const today = own.view?.today ?? todayISO();
/** I dati dell'attivita' ci sono: si dice solo lo sforzo. */
const recorded = !!s?.done && !s.done.mine;
/** Di un giorno passato non arriva piu' niente da solo: la durata si chiede subito. */
const late = !!s && !recorded && s.planned_date < today;
const form = reactive({
  reason: (props.kind === "cannot" ? "cannot" : "") as ReportReason | "", train: "", more: false, to: s?.planned_date ?? today, sport: "",
  words: s?.said?.words ?? "", rpe: s?.said?.rpe ?? s?.done?.rpe ?? null as number | null, alone: late || !!s?.done?.mine,
  minutes: s?.said?.minutes ?? Math.max(5, Math.round((s ? minutesOf(s, own.pace) : 0) / 5) * 5)
});
const title = { bad: "Che cosa hai?", cannot: s ? longDay(s.planned_date).replace(/^./, (c) => c.toUpperCase()) : "", tell: "Com'è andata?", not_done: "Non l'hai fatta" }[props.kind];
const to = computed(() => (form.more && form.reason === "cannot" ? form.to : s?.planned_date ?? today));
/** Si chiede quale sport solo se in quei giorni ce n'e' piu' di uno. */
const sports = computed(() => [...new Set((own.view?.sessions ?? []).filter((x) => !x.done && x.planned_date >= (s?.planned_date ?? today) && x.planned_date <= to.value).map((x) => x.discipline))]);
const step = (by: number) => { form.minutes = Math.min(900, Math.max(5, by < 0 ? Math.ceil(form.minutes / 5) * 5 - 5 : Math.floor(form.minutes / 5) * 5 + 5)); };

function check(): boolean {
  wrong.first = props.kind === "bad" && !form.reason ? "Scegli che cosa hai." : props.kind === "tell" && !form.rpe ? "Scegli un numero da 1 a 10." : "";
  wrong.second = props.kind === "bad" && !form.train ? "Scegli sì o no." : props.kind === "cannot" && form.more && form.reason === "cannot" && !(form.to > s!.planned_date) ? "Scegli un giorno dopo." : "";
  return !wrong.first && !wrong.second;
}
function saying(): Saying {
  // Il giorno del telefono: senza rete puo' partire domani, e deve valere quello in cui l'ha scritto.
  const day = todayISO(), words = form.words.trim();
  if (props.kind === "bad") return { key: `mood:${day}`, body: { action: "report", day, id: crypto.randomUUID(), reason: form.reason, from_mood: true, can_train: form.train === "yes", words } };
  if (props.kind === "cannot") return { key: `report:${s!.planned_date}:${form.sport}`, body: { action: "report", day, id: crypto.randomUUID(), reason: form.reason, from_day: s!.planned_date, to_day: to.value, ...(sports.value.includes(form.sport as never) ? { discipline: form.sport } : {}), words } };
  const said = props.kind === "tell" ? { said: "done", rpe: form.rpe, minutes: recorded || !form.alone ? null : form.minutes } : { said: "not_done" };
  return { key: `session:${s!.id}`, body: { action: "session", day, workout_id: s!.id, ...said, words } };
}
async function send() {
  if (busy.value || !check()) return;
  busy.value = true;
  const said = saying();
  wrong.all = await own.say(said);
  busy.value = false;
  if (wrong.all) return;
  showToast(own.isQueued(said.key) ? "Salvato. Parte quando torna la rete." : "Inviato al coach.");
  emit("close");
}
</script>

<template>
  <div class="nx-veil" @click.self="!busy && emit('close')">
    <form ref="root" class="nx-dialog nx-say" role="dialog" aria-modal="true" aria-labelledby="say-title" novalidate @submit.prevent="send">
      <header>
        <h2 id="say-title" ref="heading" tabindex="-1">{{ title }}</h2>
        <button v-if="!busy" type="button" class="nx-close" aria-label="Chiudi" @click="emit('close')"><X :size="20" aria-hidden="true" /></button>
      </header>
      <template v-if="kind === 'bad' || kind === 'cannot'">
        <fieldset class="nx-pick">
          <legend :class="{ 'visually-hidden': kind === 'bad' }">{{ kind === "bad" ? title : "Che cosa succede" }}<InfoTip v-if="kind === 'cannot'" label="Che cosa cambia" text="La seduta resta com'è finché non decide il tuo coach." /></legend>
          <div class="nx-choices"><label v-for="[k, text] in kind === 'bad' ? BAD_CHOICES : CANNOT_CHOICES" :key="k"><input v-model="form.reason" type="radio" name="motivo" :value="k" @change="wrong.first = ''" /><span>{{ text }}</span></label></div>
          <p v-if="wrong.first" class="nx-wrong" role="alert"><CircleAlert :size="18" aria-hidden="true" />{{ wrong.first }}</p>
        </fieldset>
        <fieldset v-if="kind === 'bad'" class="nx-pick">
          <legend>Riesci ad allenarti?</legend>
          <div class="nx-choices"><label><input v-model="form.train" type="radio" name="si-allena" value="yes" @change="wrong.second = ''" /><span>Sì</span></label><label><input v-model="form.train" type="radio" name="si-allena" value="no" @change="wrong.second = ''" /><span>No</span></label></div>
          <p v-if="wrong.second" class="nx-wrong" role="alert"><CircleAlert :size="18" aria-hidden="true" />{{ wrong.second }}</p>
        </fieldset>
        <template v-else>
          <div v-if="form.reason === 'cannot'" class="nx-say-days">
            <label class="nx-check"><input v-model="form.more" type="checkbox" @change="form.to = addDaysISO(s!.planned_date, form.more ? 1 : 0)" /><span>Più giorni</span></label>
            <FormField v-if="form.more" v-model="form.to as never" label="Fino al" type="date" :min="addDaysISO(s!.planned_date, 1)" :error="wrong.second" />
          </div>
          <fieldset v-if="sports.length > 1" class="nx-pick">
            <legend>Quale seduta</legend>
            <div class="nx-choices"><label><input v-model="form.sport" type="radio" name="sport" value="" /><span>{{ to > s!.planned_date ? "Tutte" : "Tutto il giorno" }}</span></label><label v-for="d in sports" :key="d"><input v-model="form.sport" type="radio" name="sport" :value="d" /><span>{{ disciplineLabel(d) }}</span></label></div>
          </fieldset>
        </template>
      </template>
      <template v-else-if="kind === 'tell'">
        <fieldset class="nx-pick">
          <legend>Quanto è stato duro?</legend>
          <div class="nx-efforts"><label v-for="n in 10" :key="n"><input v-model="form.rpe" type="radio" name="sforzo" :value="n" :aria-label="`${n}, ${rpeLabel(n).toLowerCase()}`" @change="wrong.first = ''" /><span>{{ n }}</span></label></div>
          <p v-if="wrong.first" class="nx-wrong" role="alert"><CircleAlert :size="18" aria-hidden="true" />{{ wrong.first }}</p>
          <p v-else class="nx-effort-word" aria-live="polite"><template v-if="form.rpe"><b>{{ rpeLabel(form.rpe) }}</b>, {{ rpeFeel(form.rpe) }}</template><template v-else>Tocca un numero</template></p>
        </fieldset>
        <details class="nx-efforts-all"><summary>Tutti i livelli</summary><ul><li v-for="l in RPE_SCALE" :key="l.from"><b>{{ l.from === l.to ? l.from : `${l.from}–${l.to}` }}</b><span><b>{{ l.label }}</b>, {{ l.feel }}</span></li></ul></details>
        <template v-if="!recorded">
          <label v-if="!late" class="nx-check"><input v-model="form.alone" type="checkbox" /><span>L'ho fatta senza orologio</span></label>
          <div v-if="form.alone" class="nx-stepper" role="group" aria-label="Quanto è durata">
            <span>Quanto è durata</span>
            <button type="button" aria-label="Meno" :disabled="form.minutes <= 5" @click="step(-5)"><Minus :size="20" aria-hidden="true" /></button>
            <output aria-live="polite">{{ hoursText(form.minutes) }}</output>
            <button type="button" aria-label="Più" :disabled="form.minutes >= 900" @click="step(5)"><Plus :size="20" aria-hidden="true" /></button>
          </div>
        </template>
      </template>
      <FormField v-model="form.words as never" label="Due parole" placeholder="Se vuoi" :maxlength="200"><InfoTip v-if="kind === 'bad'" label="Che cosa scrivere" text="Basta il fatto, senza dettagli medici. Lo legge solo il tuo coach." /></FormField>
      <p v-if="wrong.all" class="nx-wrong" role="alert"><CircleAlert :size="18" aria-hidden="true" />{{ wrong.all }}</p>
      <footer><button type="submit" class="nx-button solid" :disabled="busy">{{ busy ? "Un momento…" : "Invia al coach" }}</button></footer>
    </form>
  </div>
</template>
