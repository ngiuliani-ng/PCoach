// La pagina ha messo il suo pulsante nella testata (#shell-actions): la cornice gli fa posto e non ne propone un altro
// (ADR 0092). Uno solo per volta, come le pagine.
import { onBeforeUnmount, ref, watch, type Ref } from "vue";

export const pageHasAction = ref(false);

export function useShellAction(shown: Ref<boolean>) {
  watch(shown, (v) => { pageHasAction.value = v; }, { immediate: true });
  onBeforeUnmount(() => { pageHasAction.value = false; });
}
