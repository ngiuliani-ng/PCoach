<script setup lang="ts">
// Sotto la seduta, che cosa l'atleta ne ha detto e che cosa puo' ancora dire (ADR 0103).
import { computed, ref } from "vue";
import { CloudOff } from "lucide-vue-next";
import type { OwnSession } from "@shared/access/ownView.ts";
import { asksOf, reportOn, saidLine, type SessionAsk, wordsOf } from "../../domain/ownSay";
import { useOwnStore } from "../../stores/own";
import AthleteReport from "./AthleteReport.vue";
import AthleteSayDialog from "./AthleteSayDialog.vue";

const props = defineProps<{ session: OwnSession }>();
const own = useOwnStore();
const asks = computed(() => asksOf(props.session, own.view?.reports ?? [], own.view?.today ?? ""));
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
    <p v-if="asks.length" class="nx-command-row"><button v-for="(a, i) in asks" :key="a" type="button" class="nx-button" :class="{ solid: !i && a !== 'cannot' }" @click="ask(a)">{{ LABELS[a] }}</button></p>
    <p v-else-if="session.said"><button type="button" class="nx-link" @click="open = 'tell'">Cambia</button><button v-if="session.done ? session.done.mine : session.said.said === 'done'" type="button" class="nx-link" @click="open = 'not_done'">Non l'ho fatta</button></p>
    <Teleport to="body"><AthleteSayDialog v-if="open" :kind="open" :session="session" @close="open = null" /></Teleport>
  </div>
</template>
