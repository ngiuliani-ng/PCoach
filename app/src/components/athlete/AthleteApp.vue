<script setup lang="ts">
// PCoach per un atleta (ADR 0101): una pagina sua, senza gli store del coach. Senza consenso si legge solo l'informativa.
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { LogOut } from "lucide-vue-next";
import { CONSENT_VERSION } from "@shared/access/invite.ts";
import { disablePush } from "../../composables/usePush";
import { useAuthStore } from "../../stores/auth";
import AppMark from "../ui/AppMark.vue";
import LoadError from "../ui/LoadError.vue";
import AthleteConsent from "./AthleteConsent.vue";
import AthleteData from "./AthleteData.vue";

const auth = useAuthStore();
const agreed = computed(() => !!auth.me?.consent_at && auth.me.consent_version === CONSENT_VERSION);
// Un telefono usato prima dal coach riceverebbe ancora le sue notifiche, con i nomi degli altri atleti.
watch(() => auth.role, (role) => { if (role === "athlete") void disablePush(); }, { immediate: true });

/** L'app puo' restare aperta per giorni: tornando si richiede chi si e', perche' il coach puo' aver tolto l'accesso. */
const again = () => { if (document.visibilityState === "visible") void auth.readRole(); };
onMounted(() => document.addEventListener("visibilitychange", again));
onBeforeUnmount(() => document.removeEventListener("visibilitychange", again));
const retrying = ref(false);
async function retry() { retrying.value = true; await auth.readRole(); retrying.value = false; }
</script>

<template>
  <header class="nx-own-top"><p class="nx-home"><AppMark />PCoach</p><button type="button" class="nx-button" @click="auth.signOut()"><LogOut :size="18" aria-hidden="true" />Esci</button></header>
  <main class="nx-own">
    <LoadError v-if="auth.roleError" text="Il server non risponde: controlla la connessione e riprova." :busy="retrying" @retry="retry" />
    <div v-else-if="auth.role !== 'athlete'" class="nx-own-form">
      <h1>Non puoi entrare</h1>
      <p>Il tuo accesso a PCoach non è attivo. Chiedi un nuovo collegamento al tuo coach.</p>
    </div>
    <AthleteData v-else-if="agreed" />
    <AthleteConsent v-else />
  </main>
</template>
