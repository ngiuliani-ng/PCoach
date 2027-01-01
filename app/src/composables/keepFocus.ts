// Il pulsante appena toccato puo' sparire insieme a cio' che ha deciso: il fuoco andrebbe perso, e chi usa la tastiera o un
// lettore di schermo ripartirebbe dall'inizio della pagina.
import { nextTick } from "vue";

const PLACES = "section, .nx-week-list, .nx-week-side";
/** Si chiama al tocco; cio' che torna, a cose fatte: il fuoco resta sul pulsante, o va al titolo della parte in cui stava. */
export function keepFocus(e: Event): () => Promise<void> {
  const button = e.currentTarget as HTMLElement | null;
  // Dalla piu' vicina: anche la parte puo' sparire con lui.
  const places: Element[] = [];
  for (let el = button?.closest(PLACES); el; el = el.parentElement?.closest(PLACES)) places.push(el);
  return async () => {
    await nextTick();
    if (document.activeElement && document.activeElement !== document.body) return;
    const to = button?.isConnected ? button : places.filter((x) => x.isConnected).map((x) => x.querySelector<HTMLElement>("h2, h3")).find(Boolean) ?? document.querySelector<HTMLElement>("h1");
    if (to && to !== button && !to.hasAttribute("tabindex")) to.tabIndex = -1;
    to?.focus({ preventScroll: true });
  };
}
