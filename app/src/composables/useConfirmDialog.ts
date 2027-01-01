// Domanda in una finestra, una sola alla volta. Le scelte dicono l'azione («Elimina la bozza», «Esci senza salvare»), mai un
// generico «OK»; la prima è il pulsante pieno, l'ultima a destra lascia tutto com'è.
import { ref } from "vue";

export interface Choice<T extends string = string> { value: T; label: string }

const message = ref("");
const visible = ref(false);
const choices = ref<Choice[]>([]);
const cancelLabel = ref("Annulla");
let resolver: ((value: string | null) => void) | null = null;

/** Il valore della scelta, o null se il coach lascia tutto com'è (pulsante, Esc o tocco fuori). */
export function choiceDialog<T extends string>(msg: string, options: Choice<T>[], cancel = "Annulla"): Promise<T | null> {
  // Una domanda ancora aperta viene annullata: una sola domanda alla volta.
  resolver?.(null);
  message.value = msg;
  choices.value = options;
  cancelLabel.value = cancel;
  visible.value = true;
  return new Promise((resolve) => {
    resolver = resolve as (value: string | null) => void;
  });
}

export async function confirmDialog(msg: string, options: { confirmLabel: string; cancelLabel?: string }): Promise<boolean> {
  return (await choiceDialog(msg, [{ value: "ok", label: options.confirmLabel }], options.cancelLabel)) === "ok";
}

export function useConfirmDialog() {
  function resolve(value: string | null) {
    visible.value = false;
    resolver?.(value);
    resolver = null;
  }
  return { message, visible, choices, cancelLabel, resolve };
}
