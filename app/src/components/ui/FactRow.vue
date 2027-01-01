<script setup lang="ts">
// Una riga che si legge e si apre (ADR 0095): a sinistra come si chiama, a destra come sta. Il contenuto puo' avere link suoi.
defineProps<{
  name: string;
  /** La parte che si apre accanto; senza, la riga si legge soltanto. */
  part?: string;
  open?: boolean;
  /** Ha modifiche da salvare. */
  changed?: boolean;
  /** L'atleta ha chiesto di cambiarla. */
  asked?: boolean;
  /** Ha un valore da correggere: senza, non si salva. */
  wrong?: boolean;
  /** Alta: il nome sta in cima e non a meta'. */
  tall?: boolean;
}>();
defineEmits<{ open: [part: string] }>();
</script>

<template>
  <section class="nx-fact" :class="{ open, tall, opens: part }">
    <h3><button v-if="part" type="button" class="nx-fact-open" :aria-current="open ? 'true' : undefined" :data-part="part" @click="$emit('open', part)">{{ name }}</button><template v-else>{{ name }}</template><slot name="info" /><small v-if="wrong" class="wrong">da correggere</small><small v-else-if="changed">da salvare</small><small v-else-if="asked">da confermare</small></h3>
    <div><slot /></div>
  </section>
</template>
