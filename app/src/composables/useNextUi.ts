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

/** Classe sulla pagina, colore della barra del telefono e chi rimette lo scorrimento con «indietro». */
export function applyNextUi() {
  // Con `scrollBehavior` il router lo toglie al browser: a interruttore spento torna al browser, come prima.
  history.scrollRestoration = on.value ? "manual" : "auto";
  document.documentElement.classList.toggle("next-ui", on.value);
  document.querySelector('meta[name="theme-color"][media*="dark"]')?.setAttribute("content", on.value ? "#16181B" : "#1C2025");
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
