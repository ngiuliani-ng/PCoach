<script setup lang="ts">
// Anomalie di un atleta (ADR 0031, 0033, 0034): un solo elenco, prima cio' che e' gia' fallito e poi cio' che va
// sistemato. Ogni voce dice che cosa ferma e porta l'azione per sistemarla. L'elenco lo calcola useAthleteAnomalies,
// che da' anche il numero nella testata.
import type { Anomaly, AnomalyGap } from "../../composables/useAthleteAnomalies";
import type { IcuAlignment } from "../../composables/useIcuAlignment";
import { CircleAlert, TriangleAlert } from "lucide-vue-next";
import WhichValue from "./WhichValue.vue";

defineProps<{ anomalies: Anomaly[]; alignment: IcuAlignment; checking: boolean; busy: boolean; /** Controlli che non si sono potuti fare. */ gaps: AnomalyGap[] }>();
</script>

<template>
  <div class="nx-anomalies">
    <p v-if="checking" class="nx-wait" role="status">Controllo zone, soglie, sedute e feedback</p>
    <template v-else><p v-for="g in gaps" :key="g.text" class="nx-note" role="status">{{ g.text }} <button type="button" class="nx-link" @click="g.run()">{{ g.label }}</button></p></template>
    <section v-if="!anomalies.length && !checking && !gaps.length">
      <h2>Nessuna anomalia</h2>
      <p class="nx-note">Qui arrivano i valori diversi da Intervals.icu o che mancano, le sedute da verificare, gli invii e i feedback non riusciti.</p>
    </section>
    <ul v-else-if="anomalies.length">
      <li v-for="a in anomalies" :key="a.key" class="nx-anomaly" :class="{ broken: a.tone === 'err' }">
        <component :is="a.tone === 'err' ? CircleAlert : TriangleAlert" :size="20" aria-hidden="true" />
        <div>
          <p class="nx-anomaly-title">{{ a.title }}</p>
          <p class="nx-gray">{{ a.stops ? `Ferma: ${a.stops}` : "Non ferma niente: nessuna seduta da oggi in poi lo usa" }}</p>
          <p v-if="a.detail">{{ a.detail }}</p>
          <WhichValue v-if="a.compare" :c="a.compare" :busy="busy" @resolve="(...x) => alignment.resolve(...x)" @accept="alignment.accept(a.compare)" />
          <ul v-if="a.items?.length">
            <li v-for="i in a.items" :key="i.id">
              <button type="button" class="nx-link" @click="i.open">{{ i.text }}</button>
              <span v-if="i.reason" class="nx-gray">{{ i.reason }}</span>
            </li>
          </ul>
          <p v-if="a.actions.length" class="nx-command-row"><button v-for="act in a.actions" :key="act.label" type="button" :class="act.kind === 'write' ? 'nx-button' : 'nx-link'" :disabled="act.kind === 'write' && busy" @click="act.run">{{ act.label }}</button></p>
        </div>
      </li>
    </ul>
  </div>
</template>
