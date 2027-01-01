<script setup lang="ts">
// Cambiare la propria password, sapendo quella di adesso: un telefono lasciato aperto non basta. Lo usano il coach, nelle
// Impostazioni, e l'atleta in «I tuoi dati».
import { nextTick, ref } from "vue";
import { MIN_PASSWORD, passwordProblem } from "@shared/access/invite.ts";
import { showToast } from "../../composables/useToast";
import { supabase } from "../../services/supabase";
import FormField from "./FormField.vue";

const props = defineProps<{
  email: string;
  /** Con lo stile dell'interfaccia di prima. */
  plain?: boolean;
}>();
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
    showToast("Password cambiata.");
    emit("done");
  } finally {
    busy.value = false;
  }
}
const nextLabel = `Password nuova, almeno ${MIN_PASSWORD} caratteri`;
</script>

<template>
  <form ref="box" :class="{ 'nx-own-form': !plain }" novalidate @submit.prevent="change">
    <!-- Dice al telefono di quale accesso e' la password che salva. -->
    <input type="text" class="visually-hidden" autocomplete="username" tabindex="-1" aria-hidden="true" readonly :value="email" />
    <template v-if="plain">
      <div class="field-row">
        <label class="field">
          <span class="field-label">Password di adesso</span>
          <input v-model="now" :type="shown ? 'text' : 'password'" autocomplete="current-password" :aria-invalid="!!wrong.now" :aria-describedby="wrong.now ? 'password-now-error' : undefined" />
          <span v-if="wrong.now" id="password-now-error" class="error-text helper-text">{{ wrong.now }}</span>
        </label>
        <label class="field">
          <span class="field-label">{{ nextLabel }}</span>
          <input v-model="next" :type="shown ? 'text' : 'password'" autocomplete="new-password" :aria-invalid="!!wrong.next" :aria-describedby="wrong.next ? 'password-next-error' : undefined" />
          <span v-if="wrong.next" id="password-next-error" class="error-text helper-text">{{ wrong.next }}</span>
        </label>
      </div>
      <label class="checkbox-line"><input v-model="shown" type="checkbox" /> Mostra le password</label>
      <button type="submit" class="secondary" :disabled="busy">{{ busy ? "Un momento…" : "Cambia la password" }}</button>
    </template>
    <template v-else>
      <FormField v-model="now" label="Password di adesso" :type="shown ? 'text' : 'password'" autocomplete="current-password" :error="wrong.now" />
      <FormField v-model="next" :label="nextLabel" :type="shown ? 'text' : 'password'" autocomplete="new-password" :error="wrong.next" />
      <label class="nx-check"><input v-model="shown" type="checkbox" />Mostra le password</label>
      <p class="nx-command-row"><button type="submit" class="nx-button" :disabled="busy">{{ busy ? "Un momento…" : "Cambia la password" }}</button></p>
    </template>
  </form>
</template>
