<script setup lang="ts">
// «Messaggi» (ADR 0102): quelli che il coach ha approvato, il piu' recente aperto. Aprirlo lo segna come letto qui.
import { computed, watchEffect } from "vue";
import { useRoute } from "vue-router";
import { ChevronRight } from "lucide-vue-next";
import { weekSpan } from "../../domain/squad";
import { onDay } from "../../domain/access";
import { useOwnStore } from "../../stores/own";

const own = useOwnStore();
const route = useRoute();
const list = computed(() => own.view!.messages);
const shown = computed(() => list.value.find((m) => m.week === route.query.settimana) ?? list.value[0] ?? null);
watchEffect(() => { if (shown.value && shown.value === list.value[0]) own.markRead(); });
</script>

<template>
  <section class="nx-week both nx-own-page">
    <div class="nx-week-list">
      <template v-if="shown">
        <header class="nx-own-race"><h2>Settimana {{ weekSpan(shown.week, true) }}</h2><small>scritto {{ onDay(shown.at, own.view!.today, "il") }}</small></header>
        <p class="nx-own-text">{{ shown.text }}</p>
      </template>
      <div v-else class="nx-own-calm"><h2>Nessun messaggio</h2><p>Il tuo coach ti scrive com'è andata la settimana: lo trovi qui.</p></div>
    </div>
    <div v-if="list.length > 1" class="nx-week-side">
      <h2 class="nx-own-sub">Tutti</h2>
      <ul class="nx-own-list">
        <li v-for="m in list" :key="m.week"><RouterLink :to="{ name: 'own-messages', query: m === list[0] ? {} : { settimana: m.week } }" replace :aria-current="m === shown ? 'true' : undefined"><span>{{ weekSpan(m.week, true) }}</span><small v-if="m === shown">aperto</small><ChevronRight v-else :size="20" aria-hidden="true" /></RouterLink></li>
      </ul>
    </div>
  </section>
</template>
