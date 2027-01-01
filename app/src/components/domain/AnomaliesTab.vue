<script setup lang="ts">
// Tab «Anomalie» della scheda (ADR 0031, 0033, 0034): un solo elenco, prima cio' che e' gia' fallito e
// poi cio' che va sistemato. Ogni voce dice cosa ferma e porta l'azione per sistemarla. L'elenco lo
// calcola useAthleteAnomalies, che da' anche il numero nell'etichetta della tab.
import type { Anomaly, AnomalyGap } from "../../composables/useAthleteAnomalies";
import type { IcuAlignment } from "../../composables/useIcuAlignment";
import { nextUi } from "../../composables/useNextUi";
import { CircleAlert, TriangleAlert } from "lucide-vue-next";
import WhichValue from "./WhichValue.vue";

defineProps<{ anomalies: Anomaly[]; alignment: IcuAlignment; checking: boolean; busy: boolean; /** Controlli che non si sono potuti fare. */ gaps: AnomalyGap[] }>();
</script>

<template>
  <div class="anomalies">
    <p v-if="checking" class="helper-text" role="status">Controllo zone e soglie su Intervals.icu…</p>
    <template v-else><p v-for="g in gaps" :key="g.text" class="helper-text anomaly-unread" role="status">{{ g.text }} <button type="button" class="link-btn" @click="g.run()">{{ g.label }}</button></p></template>
    <section v-if="!anomalies.length && !checking && !gaps.length" class="block">
      <h2>Nessuna anomalia</h2>
      <p class="helper-text">
        Qui compaiono zone o soglie diverse da Intervals.icu, soglie mancanti, sedute da verificare, invii non riusciti e
        feedback fermi, con l'azione per sistemarli.
      </p>
    </section>
    <ul v-else-if="anomalies.length" class="anomaly-unit">
      <li v-for="a in anomalies" :key="a.key" class="anomaly" :class="a.tone">
        <component :is="a.tone === 'err' ? CircleAlert : TriangleAlert" :size="16" class="anomaly-icon" aria-hidden="true" />
        <div class="anomaly-main">
          <p class="anomaly-title">{{ a.title }}</p>
          <p class="anomaly-stops">{{ a.stops ? `Ferma: ${a.stops}` : "Non ferma niente: nessuna seduta da oggi in poi lo usa" }}</p>
          <p v-if="a.detail" class="anomaly-detail">{{ a.detail }}</p>
          <WhichValue v-if="a.compare" :c="a.compare" :busy="busy" @resolve="(...x) => alignment.resolve(...x)" @accept="alignment.accept(a.compare)" />
          <ul v-if="a.items?.length" class="anomaly-items">
            <li v-for="i in a.items" :key="i.id">
              <button type="button" class="link-btn" @click="i.open">{{ i.text }}</button>
              <span v-if="i.reason" class="anomaly-reason">{{ i.reason }}</span>
            </li>
          </ul>
          <div v-if="a.actions.length" class="anomaly-actions">
            <template v-for="act in a.actions" :key="act.label">
              <button v-if="act.kind === 'write'" type="button" :class="nextUi ? 'nx-button' : 'secondary'" :disabled="busy" @click="act.run">{{ act.label }}</button>
              <button v-else type="button" class="link-btn" @click="act.run">{{ act.label }}</button>
            </template>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
