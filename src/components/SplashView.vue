<script setup lang="ts">
import UiAccentLine from "./ui/UiAccentLine.vue";
import UiSpinner from "./ui/UiSpinner.vue";

// Statisch laadscherm (AGENTS.md §8.7): geen state, geen events. De titel en
// de oranje streep zijn identiek aan de stijl op het overzicht/de detailpagina.
</script>

<template>
  <section
    class="fixed inset-0 z-30 grid h-dvh place-content-center overflow-hidden bg-paper text-ink"
    role="status"
    aria-busy="true"
    data-testid="splash"
  >
    <div class="flex flex-col items-center gap-3.5" aria-hidden="true">
      <h1 class="text-4xl leading-compact">Lijstjes</h1>
      <UiAccentLine class="self-start" data-testid="splash-rule" />
    </div>
    <span class="sr-only">Laden…</span>
    <UiSpinner
      size="lg"
      class="fixed right-splash-right bottom-splash-bottom"
      data-testid="splash-spinner"
    />
  </section>
</template>
