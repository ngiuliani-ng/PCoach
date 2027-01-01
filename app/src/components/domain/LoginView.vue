<script setup lang="ts">
// Ingresso, uguale per il coach e per gli atleti (ADR 0101): chi e' entrato lo dice il database. Nessuna registrazione, nessuna email.
import { nextTick, ref } from "vue";
import { TriangleAlert } from "../ui/icons";
import { useAuthStore } from "../../stores/auth";
import AppMark from "../ui/AppMark.vue";

const auth = useAuthStore();
const email = ref("");
const password = ref("");
const submitting = ref(false);
const passwordEl = ref<HTMLInputElement | null>(null);

async function onSubmit() {
  if (submitting.value) return;
  submitting.value = true;
  const result = await auth.signIn(email.value.trim(), password.value);
  submitting.value = false;
  // Il pulsante era disattivato durante l'invio e il focus si e' perso: torna sulla password (audit A-15).
  if (!result.ok) {
    await nextTick();
    passwordEl.value?.focus();
    passwordEl.value?.select();
  }
}
</script>

<template>
  <main class="nx-own entry">
    <h1 class="nx-home"><AppMark />PCoach</h1>
    <form class="nx-own-form" @submit.prevent="onSubmit">
      <label class="nx-field"><span>Email</span><input v-model="email" type="email" autocomplete="username" required /></label>
      <label class="nx-field"><span>Password</span><input ref="passwordEl" v-model="password" type="password" autocomplete="current-password" required :aria-describedby="auth.error ? 'login-error' : undefined" /></label>
      <p v-if="auth.error" id="login-error" class="nx-wrong" role="alert"><TriangleAlert :size="20" aria-hidden="true" />{{ auth.error }}</p>
      <p class="nx-command-row"><button type="submit" class="nx-button solid" :disabled="submitting">{{ submitting ? "Un momento…" : "Accedi" }}</button></p>
      <p class="nx-note">Ti alleni con un coach e non ricordi la password? Chiedigli un nuovo collegamento.</p>
    </form>
  </main>
</template>
