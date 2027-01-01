<script setup lang="ts">
// Cambiare la propria password, sapendo quella di adesso: un telefono lasciato aperto non basta. Lo usano il coach, nelle
// Impostazioni, e l'atleta in «I tuoi dati».
import { nextTick, ref } from "vue";
import { MIN_PASSWORD, passwordProblem } from "@shared/access/invite.ts";
import { showToast } from "../../composables/useToast";
import { supabase } from "../../services/supabase";
import FormField from "./FormField.vue";

const props = defineProps<{ email: string }>();
const emit = defineEmits<{ done: [] }>();

const now = ref("");
const next = ref("");
const shown = ref(false);
const busy = ref(false);
const wrong = ref<{ now?: string; next?: string }>({});
const box = ref<HTMLFormElement | null>(null);
/** Il fuoco va sul campo da correggere: chi non vede la pagina sente l'errore. */
async function say(errors: { now?: string; next?: string }) {
  wrong.value = errors;
  await nextTick();
  box.value?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
}
async function change() {
  if (!supabase || busy.value) return;
  const problem = passwordProblem(next.value);
  if (!now.value || problem) return say({ ...(now.value ? {} : { now: "Scrivi la password di adesso." }), ...(problem ? { next: problem } : {}) });
  wrong.value = {};
  busy.value = true;
  try {
    const check = await supabase.auth.signInWithPassword({ email: props.email, password: now.value });
    if (check.error) return await say({ now: check.error.code === "invalid_credentials" ? "Non è la password di adesso." : check.error.status === 429 ? "Troppi tentativi: riprova fra qualche minuto." : "Il server non risponde: riprova." });
    const { error } = await supabase.auth.updateUser({ password: next.value });
    if (error) return await say({ next: error.code === "same_password" ? "È la stessa di adesso." : error.code === "weak_password" ? "Troppo facile da indovinare: scegline un'altra." : "Non è stata salvata: riprova." });
    now.value = next.value = "";
    shown.value = false;
    // «Esci» vale solo per questo dispositivo: gli altri si chiudono cambiando la password (ADR 0107).
    const others = await supabase.auth.signOut({ scope: "others" });
    if (others.error) showToast("Password cambiata, ma non sono riuscito a uscire dagli altri dispositivi.", "error");
    else showToast("Password cambiata. Sugli altri dispositivi si rientra con quella nuova.");
    emit("done");
  } finally {
    busy.value = false;
  }
}
const nextLabel = `Password nuova, almeno ${MIN_PASSWORD} caratteri`;
</script>

<template>
  <form ref="box" class="nx-own-form" novalidate @submit.prevent="change">
    <!-- Dice al telefono di quale accesso e' la password che salva. -->
    <input type="text" class="visually-hidden" autocomplete="username" tabindex="-1" aria-hidden="true" readonly :value="email" />
    <FormField v-model="now" label="Password di adesso" :type="shown ? 'text' : 'password'" autocomplete="current-password" :error="wrong.now" />
    <FormField v-model="next" :label="nextLabel" :type="shown ? 'text' : 'password'" autocomplete="new-password" :error="wrong.next" />
    <label class="nx-check"><input v-model="shown" type="checkbox" role="switch" />Mostra le password</label>
    <p class="nx-command-row"><button type="submit" class="nx-button" :disabled="busy">{{ busy ? "Un momento…" : "Cambia la password" }}</button></p>
  </form>
</template>
