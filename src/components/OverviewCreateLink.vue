<script setup lang="ts">
import UiButton from "./ui/UiButton.vue";

/**
 * De koppeling onder de kaarten van een overzicht (LST-0052): `+ Nieuw
 * lijstje` of `+ Nieuwe takenlijst`. Het klikvlak is 44 px hoog (§9).
 */
const emit = defineEmits<{ click: [] }>();
</script>

<template>
  <UiButton
    variant="text"
    class="mt-[14px] min-h-touch text-sm"
    @click="emit('click')"
  >
    <slot />
  </UiButton>
</template>
