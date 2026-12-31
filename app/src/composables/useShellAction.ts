// La pagina ha messo il suo pulsante nella testata (#shell-actions): la cornice gli fa posto e non ne propone un altro
// (ADR 0092). Uno solo per volta, come le pagine.
import { onBeforeUnmount, ref, watch, type Ref } from "vue";

export const pageHasAction = ref(false);
/** Anomalie dell'atleta aperto: le conta la scheda, le dice la testata accanto alla voce (ADR 0093). */
export const anomalyCount = ref(0);

/** Chi ha un pulsante adesso: passando da una pagina all'altra la nuova arriva prima che la vecchia se ne vada. */
const showing = new Set<symbol>();
export function useShellAction(shown: Ref<boolean>) {
  const me = Symbol();
  const tell = (on: boolean) => {
    if (on) showing.add(me); else showing.delete(me);
    pageHasAction.value = showing.size > 0;
  };
  watch(shown, tell, { immediate: true });
  onBeforeUnmount(() => tell(false));
}
