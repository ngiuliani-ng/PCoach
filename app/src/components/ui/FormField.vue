<script setup lang="ts">
// Un campo della nuova interfaccia (ADR 0095): nome, spiegazione facoltativa, valore ed errore sotto. I numeri si scrivono
// con la virgola o con il punto: cio' che non e' un numero resta com'e' scritto, e lo segnala il controllo.
import { computed, ref, useId, watch } from "vue";
import { CircleAlert } from "lucide-vue-next";

const props = withDefaults(defineProps<{
  label: string;
  modelValue: unknown;
  type?: "text" | "number" | "date" | "email" | "password" | "select" | "area";
  options?: readonly (readonly [string, string])[];
  unit?: string;
  placeholder?: string;
  error?: string;
  /** Percorso del campo nei controlli (domain/profileErrors.ts): dopo un salvataggio rifiutato il fuoco va qui. */
  path?: string;
  rows?: number;
  maxlength?: number;
  min?: string;
  max?: string;
  /** Il nome si legge gia' accanto: qui resta per i lettori di schermo. */
  bare?: boolean;
  disabled?: boolean;
  readonly?: boolean;
  /** Che cosa puo' scriverci il browser. */
  autocomplete?: string;
}>(), { type: "text", rows: 3, autocomplete: "off" });
const emit = defineEmits<{ "update:modelValue": [value: never] }>();

const id = useId();
const shown = (v: unknown) => (v === undefined || v === null ? "" : props.type === "number" && typeof v === "number" ? String(v).replace(".", ",") : String(v));
const parse = (text: string): unknown => {
  if (props.type !== "number") return text;
  const t = text.trim();
  if (!t) return undefined;
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? n : t;
};
const text = ref(shown(props.modelValue));
watch(() => props.modelValue, (v) => { if (parse(text.value) !== (v ?? (props.type === "number" ? undefined : ""))) text.value = shown(v); });
function onInput(e: Event) {
  text.value = (e.target as HTMLInputElement).value;
  emit("update:modelValue", parse(text.value) as never);
}
const described = computed(() => (props.error ? `${id}-errore` : undefined));
</script>

<template>
  <div class="nx-field" :class="{ 'has-unit': unit }">
    <span class="nx-field-name" :class="{ 'visually-hidden': bare }"><label :for="id">{{ label }}<span v-if="unit" class="visually-hidden">, {{ unit }}</span></label><slot /></span>
    <select v-if="type === 'select'" :id="id" :value="text" :data-path="path" :disabled="disabled" @change="onInput"><option v-for="[v, l] in options" :key="v" :value="v">{{ l }}</option></select>
    <textarea v-else-if="type === 'area'" :id="id" :value="text" :rows="rows" :readonly="readonly" :data-path="path" :placeholder="placeholder" :maxlength="maxlength" :aria-invalid="!!error" :aria-describedby="described" @input="onInput"></textarea>
    <span v-else class="nx-field-in">
      <input :id="id" :type="type === 'number' ? 'text' : type" :inputmode="type === 'number' ? 'decimal' : undefined" :value="text" :min="min" :max="max" :maxlength="maxlength" :data-path="path" :placeholder="placeholder"
        :disabled="disabled" :readonly="readonly" :autocomplete="autocomplete" :aria-invalid="!!error" :aria-describedby="described" @input="onInput" />
      <small v-if="unit" aria-hidden="true">{{ unit }}</small>
    </span>
    <p v-if="error" :id="`${id}-errore`" class="nx-wrong"><CircleAlert :size="18" aria-hidden="true" />{{ error }}</p>
  </div>
</template>
