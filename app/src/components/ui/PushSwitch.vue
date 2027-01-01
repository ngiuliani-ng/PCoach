<script setup lang="ts">
// Le notifiche su questo dispositivo (ADR 0098), per il coach e per l'atleta: si accendono e si spengono subito, senza «Salva».
import { onMounted, onUnmounted, ref } from "vue";
import { usePhone } from "../../composables/usePhone";
import { disablePush, enablePush, pushBusy, pushState, readPush, testPush } from "../../composables/usePush";

const phone = usePhone();
const note = ref("");
async function change(box: HTMLInputElement) {
  note.value = "";
  if (!box.checked) await disablePush();
  else {
    const problem = await enablePush();
    // Domanda del permesso chiusa senza scegliere: lo stato non cambia, e senza una frase sembrerebbe rotto.
    note.value = problem ?? (pushState.value === "off" ? "Manca il permesso: riprova e scegli «Consenti»." : "");
  }
  // Se non e' riuscito lo stato e' quello di prima, e la spunta va rimessa a mano.
  box.checked = pushState.value === "on";
}
/** Tornando dalle impostazioni del telefono il permesso puo' essere cambiato. */
const again = () => { if (document.visibilityState === "visible" && !pushBusy.value) void readPush(); };
onMounted(() => { void readPush(); document.addEventListener("visibilitychange", again); });
onUnmounted(() => document.removeEventListener("visibilitychange", again));
async function tryIt() {
  note.value = "";
  note.value = (await testPush()) ?? "Mandata: arriva fra pochi secondi.";
}
</script>

<template>
  <div>
    <p v-if="pushState === 'install'">Su iPhone e iPad arrivano solo all'app nella schermata Home: in Safari tocca Condividi, «Aggiungi alla schermata Home», poi apri PCoach da lì e torna qui.</p>
    <p v-else-if="pushState === 'none'">Questo browser non ha le notifiche. Prova con Chrome, Edge, Firefox o Safari.</p>
    <p v-else-if="pushState === 'denied'">Il browser le blocca. Permettile a PCoach nelle impostazioni {{ phone ? "del telefono" : "del browser" }}, poi torna qui.</p>
    <div v-else class="nx-check-line"><label class="nx-check"><input type="checkbox" role="switch" :checked="pushState === 'on'" :disabled="pushBusy" @change="change($event.target as HTMLInputElement)" />{{ phone ? "Su questo telefono" : "Su questo computer" }}</label><button v-if="pushState === 'on'" type="button" class="nx-link" @click="tryIt">Manda una prova</button></div>
    <p class="nx-note" role="status">{{ note }}</p>
  </div>
</template>
