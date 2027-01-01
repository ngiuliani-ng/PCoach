<script setup lang="ts">
// Che cosa legge l'atleta prima di accettare (ADR 0101), e il coach in Impostazioni. Cambiandolo nella sostanza si cambia
// anche CONSENT_VERSION (_shared/access/invite.ts): chi aveva gia' accettato lo rilegge.
defineProps<{ name: string; contact: string }>();
</script>

<template>
  <dl class="nx-privacy">
    <div><dt>Che cosa</dt><dd>Nome, email, anno di nascita, peso, sesso, soglie, gare, obiettivi e giorni liberi. Assenze, malattie e infortuni: solo le date e che cosa evitare, mai la diagnosi. Se vuoi dirlo, come stai, quando non riesci, com'è andata una seduta e che cosa cambieresti nei tuoi dati. Da Intervals.icu allenamenti, battiti, watt, passi, sonno, battiti a riposo e la loro variabilità. E ciò che il coach scrive su di te.</dd></div>
    <div><dt>Perché</dt><dd>Per preparare i tuoi allenamenti e dirti come vanno. Senza questi dati PCoach non può seguirti.</dd></div>
    <div><dt>Chi li vede</dt><dd>{{ name }}. Nessun altro atleta, e non si vendono a nessuno.</dd></div>
    <div><dt>L'intelligenza artificiale</dt><dd>Claude, di Anthropic, aiuta a scrivere piani e messaggi, ma decide sempre il coach. Riceve gli stessi dati, compresi sonno, battiti, che cosa evitare e ciò che il coach scrive. Non riceve cognome, email e chiave di Intervals.icu, né se un'assenza è per malattia o infortunio, né come dici di stare e le parole che scrivi sulle sedute. «Da sapere» e le gare, se il coach le conferma, sì. Anthropic di norma cancella tutto entro 30 giorni e non lo usa per addestrare Claude. Può lavorare anche fuori dall'Europa.</dd></div>
    <div><dt>Le notifiche</dt><dd>Solo se le accendi. Passano dai servizi del tuo telefono, di Google, Apple o Mozilla, cifrate: loro non le leggono. Sul telefono bloccato si vede che cosa è cambiato, mai il perché.</dd></div>
    <div><dt>Dove</dt><dd>In un database in Germania, di Supabase.</dd></div>
    <div><dt>Per quanto</dt><dd>Come dici di stare, che cosa hai e le parole che scrivi si cancellano dopo 90 giorni. Anche ciò che chiedi di cambiare, 90 giorni dopo la risposta. Il resto resta finché ti alleni qui: poi il coach elimina la tua scheda, e con lei tutto il resto.</dd></div>
    <div><dt>Quando vuoi</dt><dd>Puoi vedere i tuoi dati, correggerli, averne una copia, farli cancellare o ritirare il consenso. Scrivi a {{ name }}: {{ contact }}. Puoi anche rivolgerti al Garante per la privacy.</dd></div>
  </dl>
</template>
