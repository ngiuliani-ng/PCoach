<script setup lang="ts">
// Accanto al titolo di una parte: come funziona, per intero (ADR 0095, 0109). I testi sono quelli della guida
// (help/guide.ts) e si aprono solo a chi li chiede: le «i» accanto ai campi dicono solo l'essenziale.
import { computed } from "vue";
import { FIELD_HELP, type FieldHelp } from "../../help/fieldHelp";
import { GUIDES, type GuideKey } from "../../help/guide";
import { Info } from "../ui/icons";
import PopMenu from "../ui/PopMenu.vue";

const props = defineProps<{ guides: GuideKey[] }>();
const entries = computed(() => props.guides.flatMap((g) => GUIDES[g].map((e) => ({ label: e.label, ...(FIELD_HELP[e.help] as FieldHelp) }))));
</script>

<template>
  <PopMenu kind="info" trigger-class="nx-info" panel-class="nx-how" label="Come funziona">
    <template #trigger><Info :size="18" aria-hidden="true" /></template>
    <section v-for="e in entries" :key="e.label">
      <h3>{{ e.label }}</h3>
      <p>{{ e.text }}</p>
      <ul v-if="e.points?.length"><li v-for="t in e.points" :key="t">{{ t }}</li></ul>
    </section>
  </PopMenu>
</template>
