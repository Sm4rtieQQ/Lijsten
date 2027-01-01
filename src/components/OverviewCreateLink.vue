<script setup lang="ts">
import IconPlus from "./icons/IconPlus.vue";
import UiButton from "./ui/UiButton.vue";

/**
 * De koppeling onder de kaarten van een overzicht (LST-0052): een plus met
 * `Nieuw lijstje` of `Nieuwe takenlijst`. Het klikvlak is 44 px hoog (§9).
 */
const emit = defineEmits<{ click: [] }>();
</script>

<template>
  <UiButton
    variant="text"
    class="mt-3.5 min-h-touch text-sm"
    @click="emit('click')"
  >
    <template #icon><IconPlus class="size-4 flex-none" /></template>
    <slot />
  </UiButton>
</template>
