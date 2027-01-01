<script setup lang="ts">
// Il collegamento mandato dal coach (ADR 0101). Aprirlo non lo consuma, cosi' l'anteprima di WhatsApp non lo brucia: si
// consuma scegliendo la password. Lo stesso collegamento serve a chi l'ha dimenticata.
import { computed, nextTick, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { MIN_PASSWORD, passwordProblem } from "@shared/access/invite.ts";
import { signOut } from "../../composables/useSignOut";
import { enterWithInvite, lookInvite } from "../../services/access";
import { useAuthStore } from "../../stores/auth";
import AppMark from "../ui/AppMark.vue";
import FormField from "../ui/FormField.vue";

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const token = computed(() => String(route.params.token ?? ""));

const state = ref<"reading" | "expired" | "failed" | "form">("reading");
const invite = ref({ name: "", email: "", again: false });
const problem = ref("");
async function read() {
  state.value = "reading";
  const res = await lookInvite(token.value);
  if (res.ok) invite.value = res.data;
  else problem.value = res.error;
  state.value = res.ok ? "form" : res.code === "expired" ? "expired" : "failed";
}
/** Il coach che prova il suo collegamento lo brucerebbe, e uscirebbe da PCoach senza volerlo. */
const coachHere = computed(() => auth.isCoach);
watch([token, coachHere], () => { if (!coachHere.value) void read(); }, { immediate: true });

const password = ref("");
const shown = ref(false);
const busy = ref(false);
const error = ref("");
const box = ref<HTMLFormElement | null>(null);
async function say(text: string) {
  error.value = text;
  await nextTick();
  box.value?.querySelector<HTMLInputElement>('[data-path="password"]')?.focus();
}
async function enter() {
  if (busy.value) return;
  const wrong = passwordProblem(password.value);
  if (wrong) return say(wrong);
  busy.value = true;
  error.value = "";
  try {
    const res = await enterWithInvite(token.value, password.value);
    if (!res.ok && res.code !== "expired") return await say(res.error);
    // Chi era collegato qui, anche la stessa persona, riparte da zero.
    if (auth.isAuthenticated) await auth.signOut();
    // «Non vale più» anche se la risposta di prima si e' persa per strada: la password allora e' gia' questa.
    const login = await auth.signIn(invite.value.email, password.value);
    if (!res.ok && !login.ok) { auth.error = null; state.value = "expired"; return; }
    await router.replace({ name: "home" });
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="nx-own entry">
    <p class="nx-home"><AppMark />PCoach</p>
    <template v-if="coachHere">
      <h1>Questo collegamento è per l'atleta</h1>
      <p>Qui PCoach è aperto con il tuo accesso di coach. Mandalo all'atleta: lo apre dal suo telefono.</p>
      <p class="nx-command-row"><RouterLink class="nx-button solid" :to="{ name: 'home' }">Torna a PCoach</RouterLink><button type="button" class="nx-button" @click="signOut">Esci e continua qui</button></p>
    </template>
    <p v-else-if="state === 'reading'" class="nx-wait" role="status">Leggo l'invito</p>
    <template v-else-if="state === 'expired'">
      <h1>Questo collegamento non vale più</h1>
      <p>Vale una volta sola e per un giorno. Chiedine uno nuovo al tuo coach.</p>
      <p class="nx-command-row"><RouterLink class="nx-button" :to="{ name: 'home' }">Ho già una password</RouterLink></p>
    </template>
    <template v-else-if="state === 'failed'">
      <h1>Non riesco ad aprire l'invito</h1>
      <p role="alert">{{ problem }}</p>
      <p class="nx-command-row"><button type="button" class="nx-button solid" @click="read">Riprova</button></p>
    </template>
    <form v-else ref="box" class="nx-own-form" novalidate @submit.prevent="enter">
      <h1>{{ invite.name ? `Ciao ${invite.name}` : "Ciao" }}</h1>
      <p>{{ invite.again ? "Scegli una nuova password." : "Il tuo coach ti ha invitato in PCoach. Scegli una password." }}</p>
      <FormField label="Entri con" type="email" autocomplete="username" readonly :model-value="invite.email" />
      <FormField v-model="password" :label="`Password, almeno ${MIN_PASSWORD} caratteri`" :type="shown ? 'text' : 'password'" autocomplete="new-password" path="password" :error="error || undefined" />
      <label class="nx-check"><input v-model="shown" type="checkbox" role="switch" />Mostra la password</label>
      <p class="nx-command-row"><button type="submit" class="nx-button solid" :disabled="busy">{{ busy ? "Un momento…" : invite.again ? "Salva ed entra" : "Continua" }}</button></p>
    </form>
  </main>
</template>
