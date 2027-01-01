<script setup lang="ts">
// Impostazioni: la pagina nuova o quella di prima, secondo l'interruttore di questo dispositivo (ADR 0091, 0095).
import { nextUi } from "../../composables/useNextUi";
import SettingsPage from "./SettingsPage.vue";
import SettingsPanel from "./SettingsPanel.vue";
</script>

<template><SettingsPage v-if="nextUi" /><SettingsPanel v-else /></template>
