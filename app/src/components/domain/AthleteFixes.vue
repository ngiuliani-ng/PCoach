<script setup lang="ts">
// La riga «Da sistemare» in cima alle pagine di un atleta (ADR 0109): in vista una cosa sola, la più urgente; «altre 3» apre
// il resto. Rosso e con l'icona ciò che non funziona.
import { computed } from "vue";
import type { Fix } from "../../composables/useAthleteFixes";
import { TriangleAlert } from "../ui/icons";
import PopMenu from "../ui/PopMenu.vue";

const props = defineProps<{ fixes: Fix[] }>();
const first = computed(() => props.fixes[0]);
const others = computed(() => props.fixes.slice(1));
/** Più sedute o più sport: si vedono uno per uno, anche quando non c'è altro. */
const more = computed(() => (others.value.length > 1 ? `altre ${others.value.length}` : others.value.length ? "un'altra" : first.value?.links ? "tutte" : ""));
</script>

<template>
  <section v-if="first" class="nx-trouble" aria-label="Da sistemare">
    <p :class="{ broken: first.broken }">
      <TriangleAlert v-if="first.broken" :size="18" aria-hidden="true" />
      <RouterLink v-if="first.to" class="nx-link" :to="first.to">{{ first.text }}</RouterLink>
      <span v-else>{{ first.text }}</span>
      <button v-if="first.retry" type="button" class="nx-link" @click="first.retry()">Riprova</button>
    </p>
    <PopMenu v-if="more" trigger-class="nx-more">
      <template #trigger>{{ more }}</template>
      <RouterLink v-for="l in first.links" :key="l.text" :to="l.to"><span>{{ l.text }}<small v-if="l.detail">{{ l.detail }}</small></span></RouterLink>
      <hr v-if="first.links && others.length" />
      <template v-for="f in others" :key="f.key">
        <button v-if="f.retry" type="button" class="broken" @click="f.retry()"><TriangleAlert :size="18" aria-hidden="true" /><span>{{ f.text }}<small>Riprova</small></span></button>
        <component :is="f.to ? 'RouterLink' : 'p'" v-else :to="f.to" :class="{ broken: f.broken }"><TriangleAlert v-if="f.broken" :size="18" aria-hidden="true" /><span>{{ f.text }}<small v-if="f.detail">{{ f.detail }}</small></span></component>
        <RouterLink v-for="l in f.links" :key="l.text" :to="l.to" class="nx-one"><span>{{ l.text }}<small v-if="l.detail">{{ l.detail }}</small></span></RouterLink>
      </template>
    </PopMenu>
  </section>
</template>
