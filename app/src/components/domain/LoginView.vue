<script setup lang="ts">
// Ingresso, uguale per il coach e per gli atleti (ADR 0101): chi e' entrato lo dice il database. Nessuna registrazione, nessuna email.
import { nextTick, ref } from "vue";
import { useAuthStore } from "../../stores/auth";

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
  <div class="login-wrap">
    <form class="login-card" @submit.prevent="onSubmit">
      <h1>PCoach</h1>
      <p class="helper-text">Entra con email e password.</p>
      <label class="field">
        <span class="field-label">Email</span>
        <input type="email" v-model="email" autocomplete="username" required />
      </label>
      <label class="field">
        <span class="field-label">Password</span>
        <input ref="passwordEl" type="password" v-model="password" autocomplete="current-password" required :aria-describedby="auth.error ? 'login-error' : undefined" />
      </label>
      <p v-if="auth.error" id="login-error" class="login-error" role="alert">{{ auth.error }}</p>
      <button type="submit" class="primary" :disabled="submitting">{{ submitting ? "Accesso in corso…" : "Accedi" }}</button>
      <p class="login-help">Ti alleni con un coach e non ricordi la password? Chiedigli un nuovo collegamento.</p>
    </form>
  </div>
</template>

<style scoped>
.login-wrap {
  min-height: calc(100vh - var(--titlebar-h));
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.login-card {
  width: 100%;
  max-width: 320px;
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.login-card h1 {
  margin: 0;
  font-size: var(--fs-2xl);
  font-weight: 600;
  letter-spacing: -0.01em;
}
.login-help { margin: 0; color: var(--text-muted); font-size: var(--fs-sm); }
.login-card .helper-text { margin: calc(-1 * var(--sp-2)) 0 0; }
.login-error {
  color: var(--danger);
  background: var(--danger-bg);
  border-radius: var(--radius-sm);
  padding: var(--sp-2) var(--sp-3);
  margin: 0;
}
</style>
