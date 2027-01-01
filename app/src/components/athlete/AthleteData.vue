<script setup lang="ts">
// «I tuoi dati» (ADR 0101, 0104): cio' che l'atleta scrive da solo, cio' che propone al coach e cio' che legge soltanto. Una
// riga per cosa: si tocca e si apre solo quella. La prima volta la stessa pagina chiede se e' tutto giusto.
import { computed, nextTick, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { RaceAsk } from "@shared/access/proposals.ts";
import { disciplineLabel, formatDate, fromTo, todayISO } from "../../constants";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { ownSignOut } from "../../composables/useOwnSignOut";
import { showToast } from "../../composables/useToast";
import { localDate } from "../../domain/access";
import { daysText, factorsText, minutesText, PRIORITY_WORDS } from "../../domain/proposals";
import { withdrawConsent } from "../../services/access";
import { downloadJson } from "../../services/download";
import { copyOwn } from "../../services/own";
import { useAuthStore } from "../../stores/auth";
import { useOwnStore } from "../../stores/own";
import FactRow from "../ui/FactRow.vue";
import InfoTip from "../ui/InfoTip.vue";
import LoadError from "../ui/LoadError.vue";
import PasswordForm from "../ui/PasswordForm.vue";
import PushSwitch from "../ui/PushSwitch.vue";
import AthleteAskDialog, { type AskKind } from "./AthleteAskDialog.vue";
import AthleteProposal from "./AthleteProposal.vue";
import AthleteThresholds from "./AthleteThresholds.vue";
import PrivacyText from "./PrivacyText.vue";

const auth = useAuthStore();
const own = useOwnStore();
const route = useRoute();
const router = useRouter();
/** Appena accettata l'informativa: li ha scritti il coach, e si guardano una volta. */
const first = computed(() => route.query.controllo === "1");
const me = computed(() => own.view?.me ?? null);
const today = computed(() => own.view?.today ?? todayISO());

// ---------- Chi sei ----------
const SEX: Record<string, string> = { male: "uomo", female: "donna", unspecified: "" };
const who = computed(() => [me.value?.identity.name, me.value?.identity.surname].filter(Boolean).join(" "));
const age = computed(() => { const i = me.value?.identity; return [i?.birth_year && `del ${i.birth_year}`, SEX[i?.sex ?? ""]].filter(Boolean).join(", "); });
/** Il coach l'ha cambiata nella scheda, ma per entrare vale ancora quella di prima. */
const otherEmail = computed(() => (auth.me?.email && me.value && auth.me.email !== me.value.identity.email.toLowerCase() && !own.isWaiting("profile") ? auth.me.email : ""));
const weight = computed(() => { const kg = me.value?.identity.weight_kg; return kg ? `${String(kg).replace(".", ",")} kg` : ""; });

// ---------- I tuoi allenamenti ----------
const open = computed(() => (own.view?.proposals ?? []).filter((p) => p.state === "open"));
const asked = (kind: "days" | "about") => open.value.filter((p) => p.kind === kind);
/** Le gare da fare, e quelle che ha chiesto di aggiungere. */
const races = computed(() => {
  const known = (me.value?.races ?? []).filter((r) => !r.date || r.date >= today.value);
  const added = open.value.filter((p) => p.kind === "race" && p.value && !known.some((r) => r.id === p.race_id)).map((p) => ({ ...(p.value as RaceAsk), id: p.race_id! }));
  return [...known, ...added].sort((a, b) => (a.date || "9").localeCompare(b.date || "9")).map((r) => ({ ...r, asked: open.value.filter((p) => p.kind === "race" && p.race_id === r.id) }));
});

const dialog = ref<{ kind: AskKind; raceId?: string } | null>(null);
function ask(part: string) { dialog.value = part.startsWith("race") ? { kind: "race", raceId: part.slice(5) || undefined } : { kind: part as AskKind }; }

// ---------- Password, copia e consenso ----------
const passwordFold = ref(false);
const contact = computed(() => auth.me?.privacy_contact ?? "");
const copying = ref(false);
async function save() {
  copying.value = true;
  const res = await copyOwn();
  copying.value = false;
  if (!res.ok) { showToast(res.error, "error"); return; }
  const { me: data, moods, reports, sessions, proposals, messages, consents } = res.data.copy;
  downloadJson(`pcoach-i-tuoi-dati-${todayISO()}.json`, { scaricato_il: todayISO(), dati: data, come_stavi: moods, segnalazioni: reports, sedute: sessions, proposte: proposals, messaggi_del_coach: messages, consensi: consents });
}
async function withdraw() {
  const sure = await confirmDialog("Ritirare il consenso? PCoach smette di leggere i tuoi dati e il tuo coach non può più usarla per i tuoi allenamenti.", { confirmLabel: "Ritira il consenso", cancelLabel: "Resta" });
  if (!sure) return;
  const res = await withdrawConsent();
  if (!res.ok) { showToast(res.error, "error"); return; }
  await auth.readRole();
}
async function goOn() { await router.replace({ name: "home" }); await nextTick(); window.scrollTo(0, 0); }
</script>

<template>
  <section class="nx-week both">
    <div class="nx-week-list nx-own-form">
      <LoadError v-if="!me && own.error" text="Non riesco a leggere i tuoi dati: controlla la connessione e riprova." :busy="own.reading" @retry="own.load()" />
      <p v-else-if="!me" class="nx-wait" role="status">Leggo i tuoi dati</p>
      <template v-else>
        <div v-if="first"><h2 class="nx-own-sub">È tutto giusto?</h2><p>Li ha scritti il tuo coach. Tocca ciò che non va.</p></div>
        <section aria-labelledby="chi-sei">
          <h2 id="chi-sei" class="nx-own-sub">Chi sei<InfoTip label="A che cosa servono" text="Servono a preparare le sedute, e li cambi quando vuoi. Cognome ed email li vede solo il coach." /></h2>
          <div class="nx-facts">
            <FactRow name="Nome" part="name" @open="ask"><b>{{ who || "da scrivere" }}</b></FactRow>
            <FactRow name="Email" part="email" @open="ask"><template v-if="otherEmail" #info><small class="note">entri ancora con {{ otherEmail }}</small></template><b v-if="me.identity.email">{{ me.identity.email.split("@")[0] }}<wbr />@{{ me.identity.email.split("@").slice(1).join("@") }}</b><b v-else>da scrivere</b></FactRow>
            <FactRow name="Età e sesso" part="age" @open="ask"><b>{{ age || "da scrivere" }}</b></FactRow>
            <FactRow name="Peso" part="weight" @open="ask"><b>{{ weight || "da scrivere" }}</b></FactRow>
          </div>
          <p v-if="own.isWaiting('profile')" class="nx-note" role="status">Non ancora partito: aspetta la rete.</p>
        </section>
        <section aria-labelledby="i-tuoi">
          <h2 id="i-tuoi" class="nx-own-sub">I tuoi allenamenti<InfoTip label="Chi decide" text="Li conferma il coach. Finché non risponde, valgono quelli di adesso." /></h2>
          <div class="nx-facts">
            <FactRow name="Sport"><b>{{ me.sports.map((s) => disciplineLabel(s).toLowerCase()).join(", ") || "nessuno" }}</b></FactRow>
            <FactRow name="Giorni" part="days" @open="ask"><template #info><small class="note">{{ minutesText(me.days) }}</small></template><b>{{ daysText(me.days) }}</b></FactRow>
            <AthleteProposal v-for="p in asked('days')" :key="p.id" :proposal="p" />
            <FactRow name="Da sapere" part="about" @open="ask"><template #info><small v-if="me.about.factors.length" class="note">{{ factorsText(me.about.factors) }}</small><small v-if="me.about.note" class="note">{{ me.about.note }}</small></template><b v-if="!me.about.factors.length && !me.about.note">niente</b></FactRow>
            <AthleteProposal v-for="p in asked('about')" :key="p.id" :proposal="p" />
            <template v-for="r in races" :key="r.id">
              <FactRow :name="r.name || 'Gara'" :part="`race:${r.id}`" @open="ask"><template #info><small class="note">{{ [r.date ? formatDate(r.date) : "senza data", r.distance].filter(Boolean).join(", ") }}</small></template><b>{{ PRIORITY_WORDS[r.priority] }}</b></FactRow>
              <AthleteProposal v-for="p in r.asked" :key="p.id" :proposal="p" />
            </template>
            <FactRow name="Aggiungi una gara" part="race" @open="ask" />
          </div>
        </section>
        <div v-if="first" class="nx-own-say"><p class="nx-command-row"><button type="button" class="nx-button solid" @click="goOn">È tutto giusto</button><button type="button" class="nx-button" @click="goOn">Salta</button></p></div>
      </template>
    </div>
    <div v-if="!first || !me" class="nx-week-side nx-own-form">
      <template v-if="me">
        <section aria-labelledby="soglie">
          <h2 id="soglie" class="nx-own-sub">Le tue soglie<InfoTip label="Che cosa sono" text="Da qui vengono i watt e i passi delle sedute. Le misura e le aggiorna il coach." /></h2>
          <AthleteThresholds />
        </section>
        <section aria-labelledby="notifiche">
          <h2 id="notifiche" class="nx-own-sub">Notifiche<InfoTip label="Quando arrivano" text="Se cambia una seduta di oggi o domani, se c'è un messaggio o un piano nuovo, o se il coach ti risponde. Mai dalle 21 alle 7." /></h2>
          <PushSwitch />
        </section>
        <div class="nx-folds">
          <details class="nx-fold" :open="passwordFold" @toggle="passwordFold = ($event.target as HTMLDetailsElement).open">
            <summary>Cambia la password</summary>
            <PasswordForm :email="auth.me?.email || me.identity.email" @done="passwordFold = false" />
          </details>
          <details class="nx-fold">
            <summary>Che cosa vede il tuo coach<small>accettato {{ fromTo(localDate(auth.me?.consent_at), "il", true) }}</small></summary>
            <div class="nx-own-form">
              <PrivacyText :name="auth.me?.privacy_name ?? 'Il tuo coach'" :contact="contact" />
              <p class="nx-command-row"><button type="button" class="nx-button" :disabled="copying" @click="save">{{ copying ? "Un momento…" : "Scarica i tuoi dati" }}</button><button type="button" class="nx-button" @click="withdraw">Ritira il consenso</button></p>
              <p class="nx-note">Il file ha i tuoi dati, ciò che hai scritto e i messaggi del coach. Il resto chiedilo al tuo coach.</p>
            </div>
          </details>
        </div>
      </template>
      <p class="nx-command-row"><button type="button" class="nx-button" @click="ownSignOut">Esci</button></p>
    </div>
    <AthleteAskDialog v-if="dialog && me" :kind="dialog.kind" :race-id="dialog.raceId" @close="dialog = null" />
  </section>
</template>
