<script setup lang="ts">
// Sotto la seduta, che cosa l'atleta ne ha detto e che cosa puo' ancora dire (ADR 0103). «Non riesco» sta nella testata
// (#shell-actions), sul telefono sempre sotto il pollice: serve prima di partire, non in fondo alla pagina (ADR 0109).
import { computed, ref } from "vue";
import { CloudOff } from "../ui/icons";
import type { OwnSession } from "@shared/access/ownView.ts";
import { asksOf, reportOn, saidLine, type SessionAsk, wordsOf } from "../../domain/ownSay";
import { useOwnStore } from "../../stores/own";
import { useShellAction } from "../../composables/useShellAction";
import AthleteReport from "./AthleteReport.vue";
import AthleteSayDialog from "./AthleteSayDialog.vue";

const props = defineProps<{ session: OwnSession; /** La seduta si vede adesso: «Non riesco» puo' parlare di lei. */ visible: boolean }>();
const own = useOwnStore();
const asks = computed(() => asksOf(props.session, own.view?.reports ?? [], own.view?.today ?? ""));
const cannot = computed(() => props.visible && asks.value.includes("cannot"));
useShellAction(cannot);
/** Oggi «L'ho fatta» serve poco: di solito la seduta arriva dall'orologio. Dal giorno dopo e' la domanda da fare. */
const inline = computed(() => asks.value.filter((a) => a !== "cannot"));
const quiet = computed(() => inline.value[0] === "done" && props.session.planned_date === own.view?.today);
/** Nata da «Male» si legge gia' in cima a Oggi. */
const report = computed(() => { const r = props.session.done ? null : reportOn(props.session, own.view?.reports ?? []); return r && !r.from_mood ? r : null; });
const LABELS: Record<SessionAsk, string> = { tell: "Racconta com'è andata", done: "L'ho fatta", not_done: "Non l'ho fatta", cannot: "Non riesco" };
const open = ref<"tell" | "not_done" | "cannot" | null>(null);
const ask = (a: SessionAsk) => { open.value = a === "done" ? "tell" : a; };
</script>

<template>
  <div class="nx-own-say">
    <p v-if="saidLine(session)"><b>{{ saidLine(session) }}</b></p>
    <p v-if="wordsOf(session.said)">{{ wordsOf(session.said) }}</p>
    <p v-if="own.isWaiting(session.id)" class="nx-own-waiting"><CloudOff :size="18" aria-hidden="true" />Non ancora partita: aspetta la rete</p>
    <AthleteReport v-if="report" :report="report" />
    <p v-if="quiet"><button type="button" class="nx-link" @click="ask('done')">{{ LABELS.done }}</button></p>
    <p v-else-if="inline.length" class="nx-command-row"><button v-for="(a, i) in inline" :key="a" type="button" class="nx-button" :class="{ solid: !i }" @click="ask(a)">{{ LABELS[a] }}</button></p>
    <p v-else-if="session.said"><button type="button" class="nx-link" @click="open = 'tell'">Cambia</button><button v-if="session.done ? session.done.mine : session.said.said === 'done'" type="button" class="nx-link" @click="open = 'not_done'">Non l'ho fatta</button></p>
    <Teleport v-if="cannot" defer to="#shell-actions"><button type="button" class="nx-button" @click="ask('cannot')">{{ LABELS.cannot }}</button></Teleport>
    <Teleport to="body"><AthleteSayDialog v-if="open" :kind="open" :session="session" @close="open = null" /></Teleport>
  </div>
</template>
