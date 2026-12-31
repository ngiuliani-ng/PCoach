<script setup lang="ts">
// Pagina iniziale: Squadra con la nuova interfaccia, «Da fare» con quella di prima (ADR 0091).
import { nextUi } from "../../composables/useNextUi";
import SquadPage from "../domain/SquadPage.vue";
import TodoPage from "../domain/TodoPage.vue";
</script>

<template>
  <SquadPage v-if="nextUi" />
  <TodoPage v-else />
</template>
