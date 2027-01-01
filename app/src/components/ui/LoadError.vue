<script setup lang="ts">
// Lettura non riuscita: lo dice e offre «Riprova», cosi' non si confonde con «non c'è nulla» (ADR 0088).
import { CircleAlert } from "lucide-vue-next";

defineProps<{ text: string; busy?: boolean }>();
defineEmits<{ (e: "retry"): void }>();
</script>

<template>
  <div class="nx-alert nx-unread" role="alert">
    <p class="nx-wrong"><CircleAlert :size="18" aria-hidden="true" />{{ text }}</p>
    <button type="button" class="nx-button" :disabled="busy" @click="$emit('retry')">Riprova</button>
  </div>
</template>
