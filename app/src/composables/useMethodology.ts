// Metodologia dell'atleta aperto (ADR 0095): quella di tutti, scelta nelle Impostazioni, oppure la sua. Cambiare un valore
// gliene da' una sua, che parte da quella che valeva.
import { computed } from "vue";
import { sameData } from "../domain/stableText";
import { DEFAULT_METHODOLOGY, hasOwnMethodology, methodologyOf, type Methodology } from "@shared/workouts/methodology.ts";
import { useAthletesStore } from "../stores/athletes";
import { useSettingsStore } from "../stores/settings";

export function useMethodology() {
  const athletes = useAthletesStore();
  const settings = useSettingsStore();
  const raw = computed(() => athletes.currentProfile?.methodology_preferences);
  const own = computed(() => hasOwnMethodology(raw.value));
  /** Senza le Impostazioni non si sa che metodologia vale per tutti: non si mostra e non si cambia. */
  const known = computed(() => own.value || settings.ready);
  /** I valori che valgono adesso, modifiche comprese. */
  const values = computed(() => methodologyOf(raw.value, settings.savedMethodology));

  const savedOne = () => (athletes.currentId ? athletes.athletes[athletes.currentId]?.methodology_preferences : null);
  function change(patch: Partial<Methodology>) {
    if (athletes.currentProfile && known.value) athletes.currentProfile.methodology_preferences = { ...values.value, ...patch, custom: true };
  }
  /** Come `change`, ma tornando ai valori di tutti l'atleta li segue ancora: per l'interfaccia di prima, che non lo chiede. */
  function changeOrFollow(patch: Partial<Methodology>) {
    change(patch);
    if (!hasOwnMethodology(savedOne()) && sameData(methodologyOf(raw.value, settings.savedMethodology), methodologyOf(null, settings.savedMethodology))) setOwn(false);
  }
  /** «Come per tutti»: se lo era gia' nella scheda salvata torna quella, e non resta nulla da salvare. */
  function setOwn(on: boolean) {
    const profile = athletes.currentProfile;
    if (!profile || on === own.value || (on && !known.value)) return;
    const saved = savedOne();
    if (saved && hasOwnMethodology(saved) === on) profile.methodology_preferences = JSON.parse(JSON.stringify(saved));
    else if (on) change({});
    else profile.methodology_preferences = { ...DEFAULT_METHODOLOGY };
  }
  return { own, known, values, change, changeOrFollow, setOwn };
}
