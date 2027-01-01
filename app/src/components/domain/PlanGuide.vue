<script setup lang="ts">
// «Come si fa un piano» (ADR 0085, 0095): sette passi che si leggono in un minuto, il resto dietro la «i».
import InfoTip from "../ui/InfoTip.vue";

const STEPS = [
  ["Guarda la Scheda", "Soglie, gare e giorni: il piano parte da lì.", "Se una soglia ha più di quattro mesi, valuta un test. Per inviare le sedute serve la chiave Intervals.icu dell'atleta."],
  ["Scegli il periodo", "Primo giorno e quante settimane.", "«Prosegui» aggiunge settimane in fondo. «Ripianifica» cambia quelle che ci sono: tutto, solo i minuti o solo la qualità."],
  ["Decidi i minuti", "Una settimana di carico piena, con il lungo: le altre le calcola PCoach.", "Una cella che cambi resta fissa. Dopo una pausa o un infortunio c'è il rientro prudente."],
  ["Scrivi che cosa è cambiato", "Stanchezza, viaggi, meno tempo: Claude non lo sa dai dati.", "Scegli anche le sedute da mantenere. Quelle già svolte restano sempre. Niente motivi di salute."],
  ["Leggi la proposta", "Finché non la applichi, il piano resta quello di prima.", "Gli avvisi sono da leggere, non da ubbidire: decidi tu. Ogni seduta si apre e si ritocca."],
  ["Applica e invia", "Le sedute arrivano sul calendario dell'atleta.", "Se una soglia o una zona è diversa su Intervals.icu, le sedute che la usano non partono: il riepilogo propone di aggiornarla."],
  ["Ogni lunedì, leggi il feedback", "Correggi il messaggio e approvalo.", "Chi usa PCoach lo legge da lì; agli altri lo mandi tu. Se serve alleggerire, riduci la settimana prima di approvare: la frase per l'atleta entra nel messaggio."]
];
</script>

<template>
  <ol class="nx-guide">
    <li v-for="([title, text, more], i) in STEPS" :key="title"><b aria-hidden="true">{{ i + 1 }}</b><div><h3>{{ title }}</h3><p>{{ text }}<InfoTip :label="title" :text="more" /></p></div></li>
  </ol>
</template>
