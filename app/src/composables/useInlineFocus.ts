// Un modulo che si apre nella pagina invece che in una finestra (ADR 0109): all'apertura il fuoco va al suo titolo e il
// modulo si vede per intero; Esc lo chiude; alla chiusura il fuoco torna al comando che lo ha aperto.
import { nextTick, onBeforeUnmount, onMounted, type Ref } from "vue";

export function useInlineFocus(heading: Ref<HTMLElement | null>, onEscape: () => void) {
  const opener = document.activeElement as HTMLElement | null;
  let box: HTMLElement | null = null;
  function onKeydown(e: KeyboardEvent) {
    // Una spiegazione aperta si chiude da sola: il modulo resta.
    if (e.key !== "Escape" || e.defaultPrevented || document.querySelector(".nx-pop:popover-open")) return;
    e.preventDefault();
    onEscape();
  }
  onMounted(async () => {
    box = heading.value?.closest<HTMLElement>("form, section") ?? null;
    box?.addEventListener("keydown", onKeydown);
    await nextTick();
    heading.value?.focus({ preventScroll: true });
    const { top = 0, bottom = 0 } = box?.getBoundingClientRect() ?? {};
    if (top < 90 || bottom > window.innerHeight - 90) heading.value?.scrollIntoView({ block: bottom - top > window.innerHeight - 200 ? "start" : "center" });
  });
  onBeforeUnmount(() => {
    box?.removeEventListener("keydown", onKeydown);
    void nextTick(() => { if (opener?.isConnected && (!document.activeElement || document.activeElement === document.body)) opener.focus({ preventScroll: true }); });
  });
}
