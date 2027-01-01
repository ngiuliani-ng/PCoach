import { createApp } from "vue";
import { createPinia } from "pinia";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/next.css";
import App from "./App.vue";
import { applyNextUi } from "./composables/useNextUi";
import { openFromPush } from "./composables/usePush";
import { installNavigationGuards, router } from "./router";

applyNextUi();
installNavigationGuards(router);
openFromPush(router);
createApp(App).use(createPinia()).use(router).mount("#app");
