<script setup lang="ts">
// In fondo a una parte della Scheda o delle Impostazioni: come funziona, per intero (ADR 0095). I testi sono quelli della
// guida (help/guide.ts), chiusi finche' non si chiedono: le «i» accanto ai campi dicono solo l'essenziale.
import { computed } from "vue";
import { FIELD_HELP, type FieldHelp } from "../../help/fieldHelp";
import { GUIDES, type GuideKey } from "../../help/guide";

const props = defineProps<{ guides: GuideKey[] }>();
const entries = computed(() => props.guides.flatMap((g) => GUIDES[g].entries.map((e) => ({ label: e.label, ...(FIELD_HELP[e.help] as FieldHelp) }))));
</script>

<template>
  <details class="nx-fold nx-how">
    <summary>Come funziona</summary>
    <div>
      <section v-for="e in entries" :key="e.label">
        <h3>{{ e.label }}</h3>
        <p>{{ e.text }}</p>
        <ul v-if="e.points?.length"><li v-for="t in e.points" :key="t">{{ t }}</li></ul>
      </section>
    </div>
  </details>
</template>
