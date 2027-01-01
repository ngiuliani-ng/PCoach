<script setup lang="ts">
// «I tuoi dati»: cio' che il database fa leggere all'atleta di se' (`my_profile`), la password e il consenso (ADR 0101).
import { computed, nextTick, onMounted, ref } from "vue";
import { Download } from "lucide-vue-next";
import { MIN_PASSWORD, passwordProblem } from "@shared/access/invite.ts";
import { DAY_LABELS, disciplineLabel, formatDate, todayISO } from "../../constants";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { showToast } from "../../composables/useToast";
import { hoursText } from "../../domain/sessionText";
import { localDate } from "../../domain/access";
import { withdrawConsent } from "../../services/access";
import { downloadJson } from "../../services/download";
import { supabase } from "../../services/supabase";
import { useAuthStore } from "../../stores/auth";
import FactRow from "../ui/FactRow.vue";
import FormField from "../ui/FormField.vue";
import LoadError from "../ui/LoadError.vue";
import PrivacyText from "./PrivacyText.vue";

interface MyProfile {
  identity: { nome?: string; cognome?: string; email?: string; birth_year?: number; weight_kg?: number; biological_sex?: string };
  sports: string[];
  races: { name: string | null; date: string | null }[];
  days: { day: string; active: boolean | null; max_duration_minutes: number | null }[];
}
const auth = useAuthStore();
const data = ref<MyProfile | null>(null);
const failed = ref(false);
const reading = ref(false);
async function load() {
  if (!supabase) return;
  reading.value = true;
  const res = await supabase.rpc("my_profile");
  failed.value = !!res.error;
  if (res.data) data.value = res.data as MyProfile;
  // Niente dati e nessun errore: il coach ha tolto l'accesso nel frattempo.
  else if (!res.error) await auth.readRole();
  reading.value = false;
}
onMounted(load);

const who = computed(() => [data.value?.identity.nome, data.value?.identity.cognome].filter(Boolean).join(" "));
const SEX: Record<string, string> = { male: "maschile", female: "femminile" };
const body = computed(() => {
  const i = data.value?.identity;
  return ([["Nascita", i?.birth_year], ["Peso", i?.weight_kg && `${String(i.weight_kg).replace(".", ",")} kg`], ["Sesso", SEX[i?.biological_sex ?? ""]]] as const).filter(([, v]) => v);
});
const today = todayISO();
const races = computed(() => (data.value?.races ?? []).filter((r) => !r.date || r.date >= today));
const days = computed(() => DAY_LABELS.flatMap(([day, label]) => {
  const d = data.value?.days.find((x) => x.day === day);
  return d?.active ? [`${label.slice(0, 3).toLowerCase()}${d.max_duration_minutes ? ` ${hoursText(d.max_duration_minutes)}` : ""}`] : [];
}).join(", "));

// ---------- Password ----------
const now = ref("");
const next = ref("");
const shown = ref(false);
const busy = ref(false);
const wrong = ref<{ now?: string; next?: string }>({});
const fold = ref(false);
const box = ref<HTMLFormElement | null>(null);
/** Il fuoco va sul campo da correggere: chi non vede la pagina sente l'errore. */
async function say(errors: { now?: string; next?: string }) {
  wrong.value = errors;
  await nextTick();
  box.value?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
}
async function changePassword() {
  if (!supabase || busy.value) return;
  const problem = passwordProblem(next.value);
  if (!now.value || problem) return say({ ...(now.value ? {} : { now: "Scrivi la password di adesso." }), ...(problem ? { next: problem } : {}) });
  wrong.value = {};
  busy.value = true;
  try {
    // Un telefono lasciato aperto non basta per cambiarla.
    const check = await supabase.auth.signInWithPassword({ email: data.value?.identity.email ?? "", password: now.value });
    if (check.error) return await say({ now: check.error.name === "AuthRetryableFetchError" ? "Il server non risponde: riprova." : "Non è la password di adesso." });
    const { error } = await supabase.auth.updateUser({ password: next.value });
    if (error) return await say({ next: error.code === "same_password" ? "È la stessa di adesso." : error.code === "weak_password" ? "Troppo facile da indovinare: scegline un'altra." : "Non è stata salvata: riprova." });
    now.value = next.value = "";
    fold.value = false;
    showToast("Password cambiata.");
  } finally {
    busy.value = false;
  }
}

// ---------- Copia e consenso ----------
const contact = computed(() => auth.me?.privacy_contact ?? "");
function save() {
  downloadJson(`pcoach-i-tuoi-dati-${today}.json`, { scaricato_il: today, ...data.value, consenso: { dato_il: auth.me?.consent_at, testo: auth.me?.consent_version } });
}
async function withdraw() {
  const sure = await confirmDialog("Ritirare il consenso? PCoach smette di leggere i tuoi dati e il tuo coach non può più usarla per i tuoi allenamenti.", { confirmLabel: "Ritira il consenso", cancelLabel: "Resta" });
  if (!sure) return;
  const res = await withdrawConsent();
  if (!res.ok) { showToast(res.error, "error"); return; }
  await auth.readRole();
}
</script>

<template>
  <div class="nx-own-form">
    <h1>I tuoi dati</h1>
    <p class="nx-gray">Gli allenamenti li trovi sul tuo calendario di Intervals.icu.</p>
    <LoadError v-if="failed && !data" text="Non riesco a leggere i tuoi dati: controlla la connessione e riprova." :busy="reading" @retry="load" />
    <p v-else-if="!data" class="nx-wait" role="status">Leggo i tuoi dati</p>
    <template v-else>
      <div class="nx-facts">
        <FactRow name="Nome"><b>{{ who || "manca" }}</b></FactRow>
        <FactRow name="Entri con"><b>{{ data.identity.email }}</b></FactRow>
        <FactRow v-for="[name, v] in body" :key="name" :name="name"><b>{{ v }}</b></FactRow>
        <FactRow name="Sport"><b>{{ data.sports.map((s) => disciplineLabel(s).toLowerCase()).join(", ") || "nessuno" }}</b></FactRow>
        <FactRow name="Gare" :tall="races.length > 1"><div v-if="races.length" class="nx-told"><p v-for="(r, i) in races" :key="i"><b>{{ r.name || "Gara" }}</b> <span class="nx-gray">{{ r.date ? formatDate(r.date) : "senza data" }}</span></p></div><span v-else class="nx-gray">nessuna in programma</span></FactRow>
        <FactRow name="Giorni"><b>{{ days || "nessuno" }}</b></FactRow>
      </div>
      <p>Qualcosa non torna? Scrivi al tuo coach: {{ contact }}.</p>
      <div class="nx-folds">
        <details class="nx-fold" :open="fold" @toggle="fold = ($event.target as HTMLDetailsElement).open">
          <summary>Cambia la password</summary>
          <form ref="box" class="nx-own-form" novalidate @submit.prevent="changePassword">
            <input type="text" class="visually-hidden" autocomplete="username" tabindex="-1" aria-hidden="true" readonly :value="data.identity.email" />
            <FormField v-model="now" label="Password di adesso" :type="shown ? 'text' : 'password'" autocomplete="current-password" :error="wrong.now" />
            <FormField v-model="next" :label="`Password nuova, almeno ${MIN_PASSWORD} caratteri`" :type="shown ? 'text' : 'password'" autocomplete="new-password" :error="wrong.next" />
            <label class="nx-check"><input v-model="shown" type="checkbox" />Mostra le password</label>
            <p class="nx-command-row"><button type="submit" class="nx-button" :disabled="busy">{{ busy ? "Un momento…" : "Cambia la password" }}</button></p>
          </form>
        </details>
        <details class="nx-fold">
          <summary>Che cosa vede il tuo coach<small>accettato il {{ formatDate(localDate(auth.me?.consent_at)) }}</small></summary>
          <div class="nx-own-form">
            <PrivacyText :name="auth.me?.privacy_name ?? 'Il tuo coach'" :contact="contact" />
            <p class="nx-command-row"><button type="button" class="nx-button" @click="save"><Download :size="18" aria-hidden="true" />Scarica i tuoi dati</button><button type="button" class="nx-button" @click="withdraw">Ritira il consenso</button></p>
            <p class="nx-note">Il file ha ciò che leggi in questa pagina. Il resto chiedilo al tuo coach.</p>
          </div>
        </details>
      </div>
    </template>
  </div>
</template>
