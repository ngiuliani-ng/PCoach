<script setup lang="ts">
// Squadra, la pagina iniziale della nuova interfaccia (ADR 0091): una riga per atleta, prima chi aspetta il coach. Una
// cella vuota vuol dire che va tutto bene. Toccando la riga si va dove c'è la prima cosa da fare, o alla scheda.
import { computed } from "vue";
import { useRoute } from "vue-router";
import { Info, TriangleAlert } from "lucide-vue-next";
import { lastWeekStart, weekSpan, type SquadRow } from "../../domain/squad";
import { formatDate, formatSigned, todayISO } from "../../constants";
import { useAthletesStore } from "../../stores/athletes";
import { useTodoStore } from "../../stores/todo";
import PopMenu from "../ui/PopMenu.vue";

const athletes = useAthletesStore();
const todo = useTodoStore();
const route = useRoute();

const rows = computed(() => (route.query.filtro === "da-fare" ? todo.squad.filter((r) => r.items.length) : todo.squad));
const weekStart = computed(() => todo.lastWeek?.start ?? lastWeekStart(todayISO()));
const week = computed(() => weekSpan(weekStart.value));
const rankOf = (r: SquadRow | undefined) => r?.items[0]?.rank ?? 9;
/** Uno spazio fra un gruppo e l'altro: oggi e domani, feedback, il resto, chi è a posto. */
const startsGroup = (i: number) => i > 0 && rankOf(rows.value[i]) !== rankOf(rows.value[i - 1]);
const goTo = (r: SquadRow) => r.items[0]?.to ?? { name: "athlete", params: { id: r.id, tab: "piano" } };
const moreOf = (r: SquadRow) => (r.items.length > 1 ? `+${r.items.length - 1}` : r.items[0]?.links ? "tutte" : "");
const cell = (n: number | undefined) => n || "";
</script>

<template>
  <div v-if="!athletes.loaded || !todo.loaded" class="nx-empty">
    <template v-if="athletes.loadError || (athletes.loaded && todo.error)">
      <p class="nx-empty-title">Dati non letti</p>
      <p role="alert">{{ athletes.loadError || todo.error }}</p>
      <button type="button" class="nx-button" @click="athletes.loadError ? athletes.init() : todo.refresh()">Riprova</button>
    </template>
    <p v-else role="status">{{ athletes.loaded ? "Controllo gli atleti…" : "Caricamento…" }}</p>
  </div>
  <div v-else-if="!athletes.sortedList.length" class="nx-empty">
    <p class="nx-empty-title">Nessun atleta</p>
    <p>Bastano nome, discipline e obiettivi per il primo piano.</p>
  </div>
  <template v-else>
    <p v-if="todo.error" class="nx-network" role="alert">
      <TriangleAlert :size="20" aria-hidden="true" /><span>«Da fare» non si è aggiornato: vedi gli ultimi dati letti.</span>
      <button type="button" class="nx-link" @click="todo.refresh()">Riprova</button>
    </p>
    <div v-if="!rows.length" class="nx-empty"><p class="nx-empty-title">Niente da fare</p></div>
    <div v-else class="nx-squad">
      <table role="table">
        <caption class="visually-hidden">Atleti, con le sedute della settimana {{ week }}</caption>
        <colgroup><col class="w-name" /><col class="w-n" /><col class="w-n" /><col class="w-missing" /><col class="w-form" /><col class="w-race" /><col class="w-todo" /></colgroup>
        <thead role="rowgroup">
          <tr class="nx-period" aria-hidden="true"><td></td><td colspan="3"><span>{{ week }}</span></td><td colspan="3"></td></tr>
          <tr role="row">
            <th scope="col" role="columnheader" class="c-name">
              <span class="wide">Atleta</span><span class="narrow" aria-hidden="true">{{ weekSpan(weekStart, true) }}</span>
              <PopMenu kind="info" trigger-class="nx-info" label="Informazioni: le colonne e l'ordine">
                <template #trigger><Info :size="17" aria-hidden="true" /></template>
                <p>Svolte: lunghe quanto previsto. In parte: molto più corte. Senza attività: non è arrivato niente, può averle fatte senza registrarle.</p>
                <p>Forma: sopra zero è riposato, sotto zero ha caricato da poco.</p>
                <p>In alto ciò che è fermo e riguarda oggi o domani, poi i feedback, poi il resto.</p>
              </PopMenu>
            </th>
            <th scope="col" role="columnheader" class="c-n">Svolte</th>
            <th scope="col" role="columnheader" class="c-n">In parte</th>
            <th scope="col" role="columnheader" class="c-n c-missing">Senza attività</th>
            <th scope="col" role="columnheader" class="c-n c-form">Forma</th>
            <th scope="col" role="columnheader" class="c-n c-race">Giorni alla gara</th>
            <th scope="col" role="columnheader" class="c-todo">Da fare</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr v-for="(r, i) in rows" :key="r.id" role="row" :class="{ 'starts-group': startsGroup(i), quiet: !r.items.length }">
            <th scope="row" role="rowheader" class="c-name"><RouterLink class="nx-cover" :to="goTo(r)">{{ r.name }}</RouterLink><small v-if="r.away" class="nx-gone">{{ r.away }}</small></th>
            <td role="cell" class="c-n big">{{ cell(r.week?.done) }}</td>
            <td role="cell" class="c-n big">{{ cell(r.week?.partial) }}</td>
            <td role="cell" class="c-n c-missing big">{{ cell(r.week?.missing) }}</td>
            <td role="cell" class="c-n c-form" :class="{ old: r.form?.since }">
              <template v-if="r.form">{{ formatSigned(r.form.value) }}<small v-if="r.form.since">{{ formatDate(r.form.since, false) }}</small></template>
            </td>
            <td role="cell" class="c-n c-race">{{ r.race?.label }}</td>
            <td role="cell" class="c-todo">
              <span v-if="r.items.length" class="nx-first" :class="{ broken: r.items[0].broken }"><TriangleAlert v-if="r.items[0].broken" :size="18" aria-hidden="true" />{{ r.items[0].short }}</span>
              <PopMenu v-if="moreOf(r)" trigger-class="nx-more" :label="`${r.name}: tutte le cose da fare`">
                <template #trigger>{{ moreOf(r) }}</template>
                <p class="nx-pop-title">{{ r.name }}</p>
                <template v-for="item in r.items" :key="item.key">
                  <RouterLink :to="item.to" :class="{ broken: item.broken }">
                    <TriangleAlert v-if="item.broken" :size="18" aria-hidden="true" />
                    <span>{{ item.text }}<small v-if="item.detail">{{ item.detail }}</small></span>
                  </RouterLink>
                  <RouterLink v-for="l in item.links" :key="l.text" :to="l.to" class="nx-one"><span>{{ l.text }}<small v-if="l.detail">{{ l.detail }}</small></span></RouterLink>
                </template>
              </PopMenu>
              <span v-if="r.race && !r.away" class="nx-race-short">gara <b>{{ r.race.long }}</b></span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </template>
</template>
