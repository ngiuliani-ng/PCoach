<script setup lang="ts">
// «Scarta» (ADR 0094): il motivo e' facoltativo e finisce nella nota della richiesta dopo, dove il coach lo corregge.
import { ref } from "vue";
import { useModalFocus } from "../../composables/useModalFocus";
import { DISCARD_REASONS, type DiscardReason } from "../../domain/planRequest";

const emit = defineEmits<{ (e: "close"): void; (e: "confirm", why: DiscardReason | null): void }>();
const why = ref<DiscardReason | null>(null);
const root = ref<HTMLElement | null>(null);
const heading = ref<HTMLElement | null>(null);
useModalFocus(root, () => emit("close"), heading);
</script>

<template>
  <div class="nx-veil" @click.self="emit('close')">
    <div ref="root" class="nx-dialog" role="dialog" aria-modal="true" aria-labelledby="scarta-titolo">
      <header><h2 id="scarta-titolo" ref="heading" tabindex="-1">Scartare la proposta?</h2></header>
      <p>Il piano resta com'è.</p>
      <fieldset class="nx-pick">
        <legend>Che cosa non andava, se vuoi</legend>
        <div class="nx-choices"><label v-for="[v, text] in DISCARD_REASONS" :key="v"><input v-model="why" type="radio" name="scarta-perche" :value="v" /><span>{{ text }}</span></label></div>
      </fieldset>
      <footer>
        <button type="button" class="nx-button solid" @click="emit('confirm', why)">Scarta</button>
        <button type="button" class="nx-button" @click="emit('close')">Tienila</button>
      </footer>
    </div>
  </div>
</template>
