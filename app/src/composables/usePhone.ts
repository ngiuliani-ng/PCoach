// Schermo stretto, dove le due zone di una pagina si vedono una alla volta: la stessa misura di pages.css.
import { readonly, ref } from "vue";

const query = typeof window === "undefined" ? null : window.matchMedia("(max-width: 759px)");
const phone = ref(!!query?.matches);
query?.addEventListener("change", (e) => { phone.value = e.matches; });

export const usePhone = () => readonly(phone);
