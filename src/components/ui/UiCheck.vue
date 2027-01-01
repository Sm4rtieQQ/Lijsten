<script setup lang="ts">
import IconCheck from "../icons/IconCheck.vue";

/**
 * Vinkje van een item (§8.5): een vierkant met afgeronde hoeken
 * (`rounded-sm`, nooit rond), oranje gevuld met een wit vinkje zodra
 * `checked`. `label` wordt de verplichte `aria-label`. De toestand staat in
 * `data-checked`, zodat de stijl en de specs op het attribuut leunen.
 *
 * Het vakje is 20px; een onzichtbaar klikvlak maakt het 44px (§9),
 * ook met een kleine lettergrootte in de browser (LST-0137).
 */
defineProps<{
  checked: boolean;
  label: string;
}>();
</script>

<template>
  <button
    type="button"
    class="relative grid size-5 flex-none place-items-center rounded-sm border-[1.6px] border-check-line p-0 text-on-accent transition-all duration-180 ease-[ease] after:absolute after:top-1/2 after:left-1/2 after:size-touch-grow after:-translate-1/2 after:content-[''] data-checked:border-accent data-checked:bg-accent [&_svg]:opacity-0 data-checked:[&_svg]:opacity-100"
    :aria-label="label"
    :data-checked="checked || undefined"
  >
    <IconCheck />
  </button>
</template>
