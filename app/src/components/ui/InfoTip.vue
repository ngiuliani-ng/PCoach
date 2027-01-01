<script setup lang="ts">
// La «i» accanto a un nome: la spiegazione si apre solo a chi la chiede.
import { Info } from "lucide-vue-next";
import PopMenu from "./PopMenu.vue";

defineProps<{ label: string; text: string }>();
</script>

<template>
  <PopMenu kind="info" trigger-class="nx-info" :label="label">
    <template #trigger><Info :size="16" aria-hidden="true" /></template>
    <p v-for="t in text.split('\n')" :key="t">{{ t }}</p>
  </PopMenu>
</template>
