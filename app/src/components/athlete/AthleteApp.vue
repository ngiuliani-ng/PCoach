<script setup lang="ts">
// PCoach per un atleta (ADR 0101, 0102): cinque pagine sue, senza gli store del coach. Senza consenso si legge solo
// l'informativa. Sul telefono le pagine stanno in basso, sotto il pollice; sul computer in alto.
import { computed, onBeforeUnmount, onMounted, ref, watch, type Component } from "vue";
import { useRoute } from "vue-router";
import { Bars, CircleAlert, Clock, Flag, MessageSquare, UserRound } from "../ui/icons";
import { CONSENT_VERSION } from "@shared/access/invite.ts";
import { ownSignOut } from "../../composables/useOwnSignOut";
import { claimPush } from "../../composables/usePush";
import { useToday } from "../../composables/useToday";
import { longDay } from "../../domain/ownSession";
import { pageHasAction } from "../../composables/useShellAction";
import { useAuthStore } from "../../stores/auth";
import { useOwnStore } from "../../stores/own";
import AppMark from "../ui/AppMark.vue";
import LoadError from "../ui/LoadError.vue";
import AthleteConsent from "./AthleteConsent.vue";
import AthleteData from "./AthleteData.vue";
import AthleteMessages from "./AthleteMessages.vue";
import AthleteRace from "./AthleteRace.vue";
import AthleteToday from "./AthleteToday.vue";
import AthleteWeek from "./AthleteWeek.vue";

const auth = useAuthStore();
const own = useOwnStore();
const route = useRoute();
const agreed = computed(() => auth.role === "athlete" && !!auth.me?.consent_at && auth.me.consent_version === CONSENT_VERSION);
// Un telefono usato prima dal coach riceverebbe ancora le sue notifiche, con i nomi degli altri atleti.
watch(() => auth.role, (role) => { if (role === "athlete") void claimPush(false); }, { immediate: true });
watch(agreed, (yes) => { if (yes) void own.load(); else own.forget(); }, { immediate: true });

/** L'app puo' restare aperta per giorni: tornando si richiede chi si e', perche' il coach puo' aver tolto l'accesso. */
const again = () => {
  if (document.visibilityState !== "visible") return;
  void auth.readRole();
  if (agreed.value) void own.again();
};
/** Tornata la rete, parte subito cio' che aspettava, e si rilegge cio' che non si era letto. */
const back = () => { if (agreed.value && (own.queue.length || own.error)) void own.load(); };
// Passata la mezzanotte la seduta di oggi e' un'altra, anche se l'app e' rimasta aperta.
const today = useToday();
watch(today, () => { if (agreed.value) void own.load(); });
// Sul computer la finestra puo' restare in vista tutta la notte: tornandoci arriva solo il fuoco.
onMounted(() => { document.addEventListener("visibilitychange", again); window.addEventListener("focus", again); window.addEventListener("online", back); });
onBeforeUnmount(() => { document.removeEventListener("visibilitychange", again); window.removeEventListener("focus", again); window.removeEventListener("online", back); own.forget(); });
const retrying = ref(false);
async function retry() { retrying.value = true; await auth.readRole(); retrying.value = false; }

const PAGES: { name: string; label: string; icon: Component; page: Component }[] = [
  { name: "home", label: "Oggi", icon: Clock, page: AthleteToday }, { name: "own-week", label: "Settimana", icon: Bars, page: AthleteWeek },
  { name: "own-race", label: "Gara", icon: Flag, page: AthleteRace }, { name: "own-messages", label: "Messaggi", icon: MessageSquare, page: AthleteMessages }
];
const page = computed(() => PAGES.find((p) => p.name === route.name) ?? null);
const mine = computed(() => route.name === "own-data");
const title = computed(() => (mine.value ? "I tuoi dati" : page.value?.name === "home" && own.view ? longDay(own.view.today).replace(/^./, (c) => c.toUpperCase()) : page.value?.label ?? "PCoach"));
</script>

<template>
  <div v-if="agreed" class="nx-shell halves has-nav nx-athlete" :class="{ 'has-bar': pageHasAction }">
    <header class="nx-top">
      <div class="nx-where">
        <RouterLink class="nx-home" :to="{ name: 'home' }"><AppMark />PCoach</RouterLink>
        <h1 class="nx-title">{{ title }}</h1>
        <nav class="nx-views nx-pages" aria-label="Pagine">
          <RouterLink v-for="p in PAGES" :key="p.name" :to="{ name: p.name }" :aria-current="p === page ? 'page' : undefined">{{ p.label }}<template v-if="p.name === 'own-messages' && own.unread"> <span class="nx-count">1</span><span class="visually-hidden"> nuovo</span></template></RouterLink>
        </nav>
        <div class="nx-tools"><RouterLink :to="{ name: 'own-data' }" :aria-current="mine ? 'page' : undefined"><UserRound :size="20" aria-hidden="true" /><span>{{ auth.me?.name || "I tuoi dati" }}</span></RouterLink></div>
      </div>
      <div class="nx-bar"><div id="shell-actions"></div></div>
    </header>
    <main class="main">
      <p v-if="own.error && own.view" class="nx-network" role="status"><CircleAlert :size="20" aria-hidden="true" /><span>Non aggiornato: vedi gli ultimi dati letti.</span><button type="button" class="nx-link" :disabled="own.reading" @click="own.load()">Riprova</button></p>
      <AthleteData v-if="mine" class="nx-own-data" />
      <component :is="page.page" v-else-if="page && own.view" />
      <LoadError v-else-if="own.error" :text="own.error" :busy="own.reading" @retry="own.load()" />
      <p v-else class="nx-wait" role="status">Leggo i tuoi allenamenti</p>
    </main>
    <nav class="nx-nav nx-pages" aria-label="Pagine">
      <RouterLink v-for="p in PAGES" :key="p.name" :to="{ name: p.name }" :aria-current="p === page ? 'page' : undefined"><component :is="p.icon" :size="20" aria-hidden="true" /><span>{{ p.label }}<template v-if="p.name === 'own-messages' && own.unread"> <span class="nx-count">1</span><span class="visually-hidden"> nuovo</span></template></span></RouterLink>
    </nav>
  </div>
  <template v-else>
    <header class="nx-own-top"><p class="nx-home"><AppMark />PCoach</p><button type="button" class="nx-button" @click="ownSignOut">Esci</button></header>
    <main class="nx-own">
      <LoadError v-if="auth.roleError" text="Il server non risponde: controlla la connessione e riprova." :busy="retrying" @retry="retry" />
      <div v-else-if="auth.role !== 'athlete'" class="nx-own-form">
        <h1>Non puoi entrare</h1>
        <p>Il tuo accesso a PCoach non è attivo. Chiedi un nuovo collegamento al tuo coach.</p>
      </div>
      <AthleteConsent v-else />
    </main>
  </template>
</template>
