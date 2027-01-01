<script setup lang="ts">
// Campo per una chiave API, nascosta finché il coach non accende «Mostra la chiave». «new-password»: il browser non ci
// scrive da solo la password di accesso. Il nome del campo è una <label :for="inputId"> accanto, non attorno.
import { ref } from "vue";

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
    <label v-if="modelValue || visible" class="nx-check"><input v-model="visible" type="checkbox" role="switch" />Mostra la chiave</label>
  </div>
</template>
