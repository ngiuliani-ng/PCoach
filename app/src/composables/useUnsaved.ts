// Pagine con qualcosa di non ancora salvato: finche' ce n'e' una, chiudere o ricaricare la scheda chiede conferma.
import { onBeforeUnmount, watch, type Ref } from "vue";
import { confirmDialog } from "./useConfirmDialog";

const open = new Set<symbol>();
export const hasUnsaved = () => open.size > 0;

/** Uscendo si aspetta il salvataggio; se la rete non risponde decide il coach, invece di restare fermi. */
export async function leaveAfter(saving: Promise<boolean>, ms = 4000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<null>((r) => { timer = setTimeout(() => r(null), ms); });
  const saved = await Promise.race([saving, slow]);
  clearTimeout(timer);
  return saved ?? confirmDialog("La rete non risponde: l'ultima modifica forse non è salvata. Uscire lo stesso?", { confirmLabel: "Esci", cancelLabel: "Resta" });
}

export function useUnsaved(dirty: Ref<boolean>) {
  const id = Symbol();
  watch(dirty, (v) => { if (v) open.add(id); else open.delete(id); }, { immediate: true, flush: "sync" });
  onBeforeUnmount(() => open.delete(id));
}
