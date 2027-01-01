import { createApp } from "vue";
import { createPinia } from "pinia";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/pages.css";
import App from "./App.vue";
import { openFromPush } from "./composables/usePush";
import { installNavigationGuards, router } from "./router";

installNavigationGuards(router);
openFromPush(router);
createApp(App).use(createPinia()).use(router).mount("#app");
