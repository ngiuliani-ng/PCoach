<script setup lang="ts">
// Minuti da Z4 in su di ogni settimana, prima e dopo (ADR 0080): bici, corsa e nuoto insieme, perche' la fatica si somma.
defineProps<{ weeks: { date: string; before: number | null; after: number }[] }>();
</script>

<template>
  <div v-if="weeks.some((w) => w.after || w.before)" class="hard-weeks">
    <p class="helper-text">Minuti da Z4 in su, tutte le discipline:</p>
    <dl>
      <div v-for="w in weeks" :key="w.date"><dt>{{ w.date }}</dt><dd><template v-if="w.before !== null && w.before !== w.after"><span class="visually-hidden">prima </span>{{ w.before }}' <span aria-hidden="true">→</span><span class="visually-hidden">, ora</span> </template><strong>{{ w.after }}'</strong></dd></div>
    </dl>
  </div>
</template>
