<script setup lang="ts">
// La prima volta, sul telefono: a che cosa servono le notifiche, e poi la domanda del telefono (ADR 0104). Chi dice di no li'
// non la rivede: si chiede una volta sola, e poi si accendono da «I tuoi dati».
import { computed, ref } from "vue";
import { keepFocus } from "../../composables/keepFocus";
import { enablePush, pushBusy, pushState } from "../../composables/usePush";
import { usePhone } from "../../composables/usePhone";
import { showToast } from "../../composables/useToast";
import { PUSH_ASKED_KEY } from "../../stores/own";

const phone = usePhone();
const asked = ref((() => { try { return !!localStorage.getItem(PUSH_ASKED_KEY); } catch { return true; } })());
const shown = computed(() => phone.value && !asked.value && (pushState.value === "off" || pushState.value === "install"));
function done() {
  asked.value = true;
  try { localStorage.setItem(PUSH_ASKED_KEY, "1"); } catch { /* memoria del browser non disponibile */ }
}
async function no(e: Event) { const focus = keepFocus(e); done(); await focus(); }
async function yes(e: Event) {
  const focus = keepFocus(e);
  const problem = await enablePush();
  if (problem) { showToast(problem, "error"); return; }
  done();
  if (pushState.value === "on") showToast("Notifiche accese.");
  await focus();
}
</script>

<template>
  <section v-if="shown" class="nx-alert nx-own-report" aria-labelledby="avvisi">
    <template v-if="pushState === 'install'">
      <b id="avvisi">Vuoi un avviso se cambia qualcosa?</b>
      <p>Su iPhone funziona solo con PCoach fra le tue app: tocca Condividi, «Aggiungi alla schermata Home», poi apri PCoach da lì.</p>
      <p><button type="button" class="nx-link" @click="no">Ho capito</button></p>
    </template>
    <template v-else>
      <b id="avvisi">Vuoi un avviso se cambia qualcosa?</b>
      <p>Una seduta di oggi o domani, un messaggio o una risposta del coach. Mai dalle 21 alle 7.</p>
      <p class="nx-command-row"><button type="button" class="nx-button solid" :disabled="pushBusy" @click="yes">Sì, avvisami</button><button type="button" class="nx-button" :disabled="pushBusy" @click="no">Non ora</button></p>
    </template>
  </section>
</template>
