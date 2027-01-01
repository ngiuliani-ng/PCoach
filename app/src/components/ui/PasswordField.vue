<script setup lang="ts">
// Campo password riutilizzabile con pulsante mostra/nascondi (usato per chiavi API). «new-password»: il browser non ci
// scrive da solo la password di accesso.
// Va etichettato con <label :for="inputId">, non avvolto in una <label>: il pulsante
// interno finirebbe nel nome accessibile del campo.
import { ref } from "vue";
import { Eye, EyeOff } from "lucide-vue-next";

defineProps<{ modelValue: string | undefined; inputId: string; placeholder?: string; describedBy?: string }>();
defineEmits<{ (e: "update:modelValue", value: string): void }>();

const visible = ref(false);
</script>

<template>
  <div class="nx-secret">
    <input
      :id="inputId"
      :type="visible ? 'text' : 'password'"
      :placeholder="placeholder"
      autocomplete="new-password"
      :aria-describedby="describedBy"
      :value="modelValue"
      @input="$emit('update:modelValue', ($event.target as HTMLInputElement).value)"
    />
    <button type="button" class="nx-button square" :aria-label="visible ? 'Nascondi la chiave' : 'Mostra la chiave'" :aria-pressed="visible" @click="visible = !visible">
      <EyeOff v-if="visible" :size="20" aria-hidden="true" />
      <Eye v-else :size="20" aria-hidden="true" />
    </button>
  </div>
</template>
