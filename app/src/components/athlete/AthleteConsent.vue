<script setup lang="ts">
// Prima di tutto il resto: che cosa vede il coach, e il consenso per i dati sulla salute (ADR 0101).
import { ref } from "vue";
import { useRouter } from "vue-router";
import { CONSENT_VERSION } from "@shared/access/invite.ts";
import { giveConsent, withdrawConsent } from "../../services/access";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { useAuthStore } from "../../stores/auth";
import { TriangleAlert } from "../ui/icons";
import PrivacyText from "./PrivacyText.vue";

const auth = useAuthStore();
const router = useRouter();
const agreed = ref(false);
const busy = ref(false);
const error = ref("");
async function accept() {
  if (busy.value) return;
  if (!agreed.value) { error.value = "Per entrare serve il tuo sì: metti la spunta qui sopra."; return; }
  busy.value = true;
  error.value = "";
  // La prima volta si guardano i dati scritti dal coach; chi rilegge un testo cambiato torna dov'era.
  const first = !auth.me?.consent_at && !auth.me?.consent_withdrawn_at;
  const res = await giveConsent(CONSENT_VERSION);
  if (!res.ok) error.value = res.error;
  else {
    if (first) await router.replace({ name: "own-data", query: { controllo: "1" } });
    if (!(await auth.readRole())) error.value = "Salvato, ma il server non risponde: ricarica la pagina.";
  }
  busy.value = false;
}
/** Uscire e basta non direbbe niente a nessuno: PCoach continuerebbe a leggere i suoi dati. */
async function refuse() {
  if (busy.value) return;
  const sure = await confirmDialog("Non accettare? PCoach smette di leggere i tuoi dati e il tuo coach non può più usarla per i tuoi allenamenti. Puoi ripensarci quando vuoi.", { confirmLabel: "Non accetto", cancelLabel: "Torna al testo" });
  if (!sure) return;
  busy.value = true;
  error.value = "";
  const res = await withdrawConsent();
  if (!res.ok) error.value = res.error;
  else if (!(await auth.readRole())) error.value = "Salvato, ma il server non risponde: ricarica la pagina.";
  busy.value = false;
}
</script>

<template>
  <div class="nx-own-form">
    <p v-if="auth.me?.consent_withdrawn_at" class="nx-alert" role="status"><b>{{ auth.me.consent_version ? "Hai ritirato il consenso" : "Non hai accettato" }}</b><span>PCoach non legge più i tuoi dati. Per cancellarli scrivi al tuo coach. Se cambi idea, accetta di nuovo qui sotto.</span></p>
    <h1>Che cosa vede il tuo coach</h1>
    <p v-if="auth.me?.consent_at">Il testo è cambiato: rileggilo prima di continuare.</p>
    <PrivacyText :name="auth.me?.privacy_name ?? 'Il tuo coach'" :contact="auth.me?.privacy_contact ?? ''" />
    <label class="nx-check nx-agree"><input v-model="agreed" type="checkbox" @change="error = ''" /><span>Ho letto, e accetto che si usino anche i dati sulla mia salute: battiti, sonno, malattie, infortuni e come dico di stare.</span></label>
    <p v-if="error" class="nx-wrong" role="alert"><TriangleAlert :size="18" aria-hidden="true" />{{ error }}</p>
    <p class="nx-command-row"><button type="button" class="nx-button solid" :disabled="busy" @click="accept">{{ busy ? "Un momento…" : "Accetto" }}</button><button v-if="!auth.me?.consent_withdrawn_at" type="button" class="nx-button" :disabled="busy" @click="refuse">Non accetto</button></p>
  </div>
</template>
