<script setup lang="ts">
// Sezione comprimibile di una pagina lunga (D-02): l'intestazione e' un pulsante che apre e chiude;
// chiusa, mostra una riga di riepilogo del contenuto. Accanto al titolo l'icona Info apre la guida del
// gruppo (D-04, ADR 0064); il resto dell'intestazione, riepilogo compreso, apre e chiude. Il contenuto resta nel DOM anche chiuso (v-show): i campi non perdono stato ne' validazione.
import { Info, ChevronRight } from "lucide-vue-next";
import IconButton from "./IconButton.vue";

// level: 2 per una sezione della pagina, 3 sotto un titolo di gruppo come «Avanzate» (audit A-10).
withDefaults(defineProps<{ id: string; title: string; open: boolean; summary?: string; guide?: boolean; attention?: boolean; level?: 2 | 3 }>(), { level: 2 });
defineEmits<{ (e: "toggle"): void; (e: "guide"): void }>();
</script>

<template>
  <section :id="id" class="block page-section" :class="{ closed: !open }">
    <div class="section-head">
      <component :is="level === 3 ? 'h3' : 'h2'" class="section-title">
        <button type="button" class="section-toggle" :aria-expanded="open" :aria-controls="`${id}-body`"
          :aria-describedby="!open && summary ? `${id}-summary` : undefined" @click="$emit('toggle')">
          <ChevronRight :size="18" class="section-caret" aria-hidden="true" />
          <span class="section-name">{{ title }}</span>
        </button>
      </component>
      <IconButton v-if="guide" :label="`Guida: ${title}`" @click="$emit('guide')"><Info :size="16" aria-hidden="true" /></IconButton>
      <p v-if="!open && summary" :id="`${id}-summary`" class="section-summary" :class="{ 'has-anomaly': attention }">{{ summary }}</p>
    </div>
    <div v-show="open" :id="`${id}-body`" class="section-body">
      <slot />
    </div>
  </section>
</template>
