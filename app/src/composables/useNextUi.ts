// Interruttore «Nuova interfaccia» (ADR 0091): vale per questo dispositivo, spento all'inizio. Con l'interruttore acceso
// la pagina ha la classe `next-ui` (styles/next.css) e App.vue usa AppShell; spento, l'app resta quella di prima.
import { readonly, ref } from "vue";

export const NEXT_UI_KEY = "pcoach-nuova-interfaccia";

function stored(): boolean {
  try {
    return localStorage.getItem(NEXT_UI_KEY) === "1";
  } catch {
    return false;
  }
}

const on = ref(stored());
export const nextUi = readonly(on);
/** L'invito e le pagine dell'atleta hanno solo lo stile nuovo (ADR 0101): l'interruttore e' del coach. */
let forced = false;

/** Classe sulla pagina, colore della barra del telefono e chi rimette lo scorrimento con «indietro». */
export function applyNextUi() {
  // Con `scrollBehavior` il router lo toglie al browser: a interruttore spento torna al browser, come prima.
  history.scrollRestoration = on.value ? "manual" : "auto";
  const style = on.value || forced;
  document.documentElement.classList.toggle("next-ui", style);
  document.querySelector('meta[name="theme-color"][media*="dark"]')?.setAttribute("content", style ? "#16181B" : "#1C2025");
}

export function forceNextStyle(value: boolean) {
  if (forced === value) return;
  forced = value;
  applyNextUi();
}

export function setNextUi(value: boolean) {
  on.value = value;
  try {
    localStorage.setItem(NEXT_UI_KEY, value ? "1" : "0");
  } catch {
    // Memoria del browser non disponibile: vale fino alla chiusura della pagina.
  }
  applyNextUi();
}
