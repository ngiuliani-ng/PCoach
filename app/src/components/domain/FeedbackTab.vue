<script setup lang="ts">
// Tab «Feedback» della scheda (ADR 0046, 0083). I feedback li legge la scheda (AthleteEditor), non la tab.
import WeeklyReviews from "./WeeklyReviews.vue";

defineProps<{ athleteId: string }>();
</script>

<template>
  <WeeklyReviews :athlete-id="athleteId" />
</template>
