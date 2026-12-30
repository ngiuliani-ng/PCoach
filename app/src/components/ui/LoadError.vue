<script setup lang="ts">
// Lettura non riuscita: lo dice e offre «Riprova», cosi' non si confonde con «non c'è nulla» (ADR 0088).
import { RotateCcw } from "lucide-vue-next";

defineProps<{ text: string; busy?: boolean }>();
defineEmits<{ (e: "retry"): void }>();
</script>

<template>
  <div class="drawer-note error load-error" role="alert">
    <span>{{ text }}</span>
    <button type="button" class="secondary" :disabled="busy" @click="$emit('retry')"><RotateCcw :size="16" aria-hidden="true" />Riprova</button>
  </div>
</template>
