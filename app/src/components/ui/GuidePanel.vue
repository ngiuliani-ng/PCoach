<script setup lang="ts">
// Guida di un gruppo di dati (D-04): pannello a destra, a tutto schermo su mobile, con una voce per
// campo. Si apre dall'icona Info della sezione e sta nell'URL (?guida=…): «indietro» la chiude senza
// lasciare la pagina, e le modifiche non salvate restano dove sono.
import { computed, ref } from "vue";
import { GUIDES, type GuideKey } from "../../help/guide";
import { FIELD_HELP, type FieldHelp } from "../../help/fieldHelp";
import { useModalFocus } from "../../composables/useModalFocus";
import { Info, X } from "lucide-vue-next";

const props = defineProps<{ guideKey: GuideKey }>();
const emit = defineEmits<{ (e: "close"): void }>();

const guide = computed(() => GUIDES[props.guideKey]);
const entries = computed(() =>
  guide.value.entries.map((e) => ({ ...e, ...(FIELD_HELP[e.help] as FieldHelp) }))
);

const root = ref<HTMLElement | null>(null);
useModalFocus(root, () => emit("close"));
</script>

<template>
  <div class="sheet-backdrop" @click="emit('close')"></div>
  <aside ref="root" class="workout-drawer guide-panel" role="dialog" aria-modal="true" aria-labelledby="guide-title">
    <header class="drawer-head">
      <Info :size="18" class="drawer-icon" aria-hidden="true" />
      <h2 id="guide-title" class="guide-title">Guida: {{ guide.title }}</h2>
      <button type="button" class="icon-btn" aria-label="Chiudi la guida" @click="emit('close')"><X :size="18" aria-hidden="true" /></button>
    </header>
    <!-- Senza controlli dentro, il corpo prende il focus: una guida lunga si scorre anche da tastiera. -->
    <div class="drawer-body guide-body" role="region" aria-labelledby="guide-title" tabindex="0">
      <section v-for="e in entries" :key="e.help" class="guide-entry">
        <h3>{{ e.label }}</h3>
        <p>{{ e.text }}</p>
        <ul v-if="e.points?.length" class="help-points"><li v-for="p in e.points" :key="p">{{ p }}</li></ul>
      </section>
    </div>
  </aside>
</template>
