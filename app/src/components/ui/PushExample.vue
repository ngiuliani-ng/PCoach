<script setup lang="ts">
// Com'è una notifica sul telefono (ADR 0095): l'icona di PCoach, che cosa dice e quando arriva.
import AppMark from "./AppMark.vue";

defineProps<{ text: string; when: string }>();
</script>

<template>
  <p class="nx-push"><AppMark /><small>PCoach</small><small>{{ when }}</small><b>{{ text }}</b></p>
</template>
