<script setup lang="ts">
import { ref } from "vue";

/**
 * De kop tussen twee pijlen: de dag van `TasksSection` of de vijf weken van
 * `TaskCalendar`. Twee regels; een andere periode wordt voorgelezen. De
 * aanroeper kan de focus erop zetten als de pijl zelf wegvalt.
 */
defineProps<{ title: string; subtitle: string }>();

const el = ref<HTMLElement | null>(null);
defineExpose({
  focus: (options?: FocusOptions) => el.value?.focus(options),
});
</script>

<template>
  <h2
    ref="el"
    tabindex="-1"
    class="flex min-w-0 flex-1 flex-col items-center text-center"
    aria-live="polite"
  >
    <span
      class="text-lg leading-tight font-bold tracking-normal"
      data-testid="period-title"
      >{{ title }}</span
    >
    <span
      class="font-sans text-xs leading-caption font-medium tracking-normal text-muted"
      data-testid="period-subtitle"
      >{{ subtitle }}</span
    >
  </h2>
</template>
