<script setup lang="ts">
// Scheda, «Accesso» (ADR 0101): il coach copia un collegamento e lo manda lui. PCoach non manda email.
import { computed, ref, watch } from "vue";
import { Copy, Share } from "../ui/icons";
import { isEmail, mayBeMinor, normalEmail } from "@shared/access/invite.ts";
import { fromTo, fullName } from "../../constants";
import { confirmDialog } from "../../composables/useConfirmDialog";
import { showToast } from "../../composables/useToast";
import { useToday } from "../../composables/useToday";
import { accessLine, inviteLink, inviteMessage, onDay, untilText } from "../../domain/access";
import { useAccessStore } from "../../stores/access";
import { useAthletesStore } from "../../stores/athletes";
import { useSettingsStore } from "../../stores/settings";
import LoadError from "../ui/LoadError.vue";

const props = defineProps<{ athleteId: string }>();
const emit = defineEmits<{ open: [part: string, field?: string] }>();
const access = useAccessStore();
const athletes = useAthletesStore();
const settings = useSettingsStore();
const today = useToday();

const row = computed(() => access.rowOf(props.athleteId));
const state = computed(() => access.stateOf(props.athleteId));
const entered = computed(() => ["waiting", "open", "withdrawn"].includes(state.value));
const saved = computed(() => athletes.athletes[props.athleteId]?.identity);
const email = computed(() => normalEmail(saved.value?.email));
/** Nella scheda aperta, anche se non ancora salvata. */
const typed = computed(() => athletes.currentProfile?.identity);
const line = computed(() => accessLine(row.value, new Date().toISOString()).text);
/** Entra, o entrerebbe con l'invito in giro, con un'email diversa da quella della scheda. */
const oldEmail = computed(() => ((entered.value || state.value === "invited") && isEmail(email.value) && row.value && row.value.email !== email.value ? row.value.email : null));

/** Che cosa manca per invitare, una cosa alla volta. */
const missing = computed(() => {
  if (!isEmail(normalEmail(typed.value?.email))) return "email";
  if (!typed.value?.birth_year) return "year";
  if (normalEmail(typed.value.email) !== email.value || typed.value.birth_year !== saved.value?.birth_year) return "save";
  return settings.loaded && !settings.privacyReady ? "privacy" : null;
});
const guardian = ref(false);
const asksGuardian = computed(() => mayBeMinor(saved.value?.birth_year, today.value) && !row.value?.guardian_ok_at);

const busy = ref(false);
/** Il collegamento appena creato: uscendo da qui non si rivede, e se ne crea un altro. */
const ready = ref<{ message: string; until: string; copied: boolean } | null>(null);
watch(() => props.athleteId, () => { ready.value = null; guardian.value = false; });
const canShare = typeof navigator.share === "function";

/** Safari copia solo dentro il tocco: gli si da' subito la promessa del testo, e il collegamento arriva dopo. */
function copyLater(text: Promise<string>): Promise<boolean> {
  try {
    const item = new ClipboardItem({ "text/plain": text.then((t) => new Blob([t], { type: "text/plain" })) });
    return navigator.clipboard.write([item]).then(() => true, () => false);
  } catch {
    return text.then((t) => navigator.clipboard.writeText(t)).then(() => true, () => false);
  }
}
async function invite() {
  if (busy.value) return;
  busy.value = true;
  ready.value = null;
  const again = entered.value;
  const asked = access.invite(props.athleteId, guardian.value);
  const message = asked.then((res) => { if (!res.ok) throw new Error(res.error); return inviteMessage(saved.value?.nome ?? "", inviteLink(window.location.href, res.data.token), again); });
  const [res, copied] = await Promise.all([asked, copyLater(message)]);
  busy.value = false;
  if (!res.ok) { showToast(res.error, "error"); return; }
  ready.value = { message: await message, until: untilText(res.data.expires_at, new Date().toISOString()), copied };
}
async function copy() {
  const ok = await navigator.clipboard.writeText(ready.value!.message).then(() => true, () => false);
  ready.value!.copied = ok;
  showToast(ok ? "Copiato." : "Il browser non lascia copiare: tieni premuto sul messaggio.", ok ? undefined : "error");
}
/** Chiudere la finestra senza mandarlo non e' un errore. */
const share = () => void navigator.share({ text: ready.value!.message }).catch(() => undefined);

async function close() {
  const name = fullName(saved.value) || "questo atleta";
  const ok = await confirmDialog(
    row.value?.entered_at ? `Togliere l'accesso a ${name}? Non entra più in PCoach. Le sedute restano sul suo calendario di Intervals.icu e i suoi dati restano qui.` : `Annullare l'invito a ${name}? Il collegamento che hai mandato non vale più.`,
    { confirmLabel: row.value?.entered_at ? "Togli l'accesso" : "Annulla l'invito", cancelLabel: "Lascia così" }
  );
  if (!ok) return;
  busy.value = true;
  ready.value = null;
  const error = await access.close(props.athleteId);
  busy.value = false;
  if (error) showToast(error, "error");
}
async function alignEmail() {
  busy.value = true;
  const error = await access.useCardEmail(props.athleteId);
  busy.value = false;
  showToast(error ?? `Da adesso entra con ${email.value}.`, error ? "error" : undefined);
}
const again = ref(false);
async function reload() { again.value = true; await access.refresh(); again.value = false; }
</script>

<template>
  <div class="nx-part">
    <LoadError v-if="!access.loaded" text="Non so ancora chi può entrare: controlla la connessione e riprova." :busy="again" @retry="reload" />
    <template v-else>
      <div v-if="row?.consent_withdrawn_at" class="nx-alert"><b>Ha ritirato il consenso {{ onDay(row.consent_withdrawn_at, today, 'il') }}</b><p>PCoach non legge più Intervals.icu e non manda più i suoi dati a Claude. Se smette di allenarsi con te, elimina la scheda.</p></div>
      <dl v-if="state !== 'withdrawn'" class="nx-pairs">
        <div><dt>Stato</dt><dd><span role="status">{{ line }}</span></dd></div>
        <template v-if="state === 'open'">
          <div><dt>Ha accettato la privacy</dt><dd>{{ onDay(row!.consent_at, today, "il") }}</dd></div>
          <div v-if="access.notified"><dt>Notifiche</dt><dd>{{ access.notified.includes(athleteId) ? "accese" : "spente" }}</dd></div>
        </template>
      </dl>

      <template v-if="oldEmail">
        <p>{{ entered ? "Entra ancora con" : "L'invito è per" }} {{ oldEmail }}.</p>
        <p class="nx-command-row"><button type="button" class="nx-button" :disabled="busy" @click="alignEmail">Usa {{ email }} anche per entrare</button></p>
      </template>

      <template v-if="missing">
        <p v-if="missing === 'email'">Per invitare serve l'email: è il nome con cui entra. <button type="button" class="nx-link" @click="emit('open', 'dati', 'identity.email')">Scrivi l'email</button></p>
        <p v-else-if="missing === 'year'">Per invitare serve l'anno di nascita: prima dei 18 anni ci vuole un genitore. <button type="button" class="nx-link" @click="emit('open', 'dati', 'identity.birth_year')">Scrivi l'anno</button></p>
        <p v-else-if="missing === 'save'">Salva la scheda, poi invita.</p>
        <p v-else>Prima scrivi chi sei e come contattarti: si legge prima di accettare. <RouterLink class="nx-link" :to="{ name: 'settings', query: { parte: 'privacy' } }">Scrivilo in Impostazioni</RouterLink></p>
      </template>
      <template v-if="!missing || entered || state === 'invited'">
        <label v-if="!missing && asksGuardian" class="nx-check"><input v-model="guardian" type="checkbox" /><span>Può avere meno di 18 anni: un genitore mi ha dato il consenso</span></label>
        <p v-if="!missing && entered && !ready" class="nx-note">Se ha dimenticato la password:</p>
        <p class="nx-command-row">
          <button v-if="!missing" type="button" class="nx-button" :class="{ solid: !entered && !ready }" :disabled="busy || (asksGuardian && !guardian)" @click="invite"><Copy :size="18" aria-hidden="true" />{{ busy ? "Un momento…" : entered || state === "invited" ? "Copia un nuovo collegamento" : "Copia l'invito" }}</button>
          <button v-if="entered || state === 'invited'" type="button" class="nx-button" :disabled="busy" @click="close">{{ row?.entered_at ? "Togli l'accesso" : "Annulla l'invito" }}</button>
        </p>
        <section v-if="ready" class="nx-set nx-invite">
          <p role="status"><b>{{ ready.copied ? "Copiato: mandalo tu, per esempio su WhatsApp." : "Pronto: mandalo tu, per esempio su WhatsApp." }}</b> Vale una volta sola, fino a {{ ready.until }}. Quelli di prima non valgono più.</p>
          <div class="nx-field"><textarea readonly rows="5" aria-label="Messaggio da mandare" :value="ready.message" @focus="($event.target as HTMLTextAreaElement).select()"></textarea></div>
          <p class="nx-command-row"><button v-if="canShare" type="button" class="nx-button solid" @click="share"><Share :size="18" aria-hidden="true" />Manda</button><button type="button" class="nx-button" @click="copy"><Copy :size="18" aria-hidden="true" />Copia</button></p>
        </section>
      </template>
      <p class="nx-note">In PCoach l'atleta vede le sedute che gli hai inviato, le gare, le settimane fino alla gara, i messaggi approvati e i suoi dati. Mai bozze e note tue.</p>
      <p v-if="row?.guardian_ok_at" class="nx-note">Consenso di un genitore segnato {{ fromTo(row.guardian_ok_at.slice(0, 10), "il", true) }}.</p>
    </template>
  </div>
</template>
