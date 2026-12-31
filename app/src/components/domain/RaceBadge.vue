<script setup lang="ts">
// La lettera di una gara: piena la A, solo il contorno le altre.
defineProps<{ priority: string }>();
</script>

<template><span class="nx-race" :class="{ goal: priority === 'A' }"><span class="visually-hidden">Gara </span>{{ priority }}</span></template>
