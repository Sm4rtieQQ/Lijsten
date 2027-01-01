<script setup lang="ts">
import IconChevronLeft from "../icons/IconChevronLeft.vue";
import UiButton from "./UiButton.vue";

/**
 * De rij boven de pagina van een lijst of takenlijst: links de knop terug naar
 * het overzicht, rechts wat de aanroeper in de slot zet (de sync-pill).
 */
defineProps<{ label: string }>();
const emit = defineEmits<{ back: [] }>();
</script>

<template>
  <header class="mb-6 flex items-center justify-between gap-4">
    <UiButton
      variant="text-muted"
      class="whitespace-nowrap"
      @click="emit('back')"
    >
      <template #icon>
        <IconChevronLeft class="w-5" />
      </template>
      {{ label }}
    </UiButton>
    <slot />
  </header>
</template>
