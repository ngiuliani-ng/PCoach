// Il giorno di oggi, che cambia anche a pagina aperta: a mezzanotte e quando si torna sull'app. Uno solo per tutti.
import { readonly, ref } from "vue";
import { todayISO } from "../constants";

const today = ref(todayISO());
function refresh() {
  const now = todayISO();
  if (now !== today.value) today.value = now;
}
if (typeof window !== "undefined") {
  setInterval(refresh, 60_000);
  document.addEventListener("visibilitychange", refresh);
}

export function useToday() {
  refresh();
  return readonly(today);
}
