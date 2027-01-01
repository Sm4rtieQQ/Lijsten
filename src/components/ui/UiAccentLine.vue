<script setup lang="ts">
import { computed } from "vue";

/**
 * De oranje streep onder een titel: het laadscherm, de titel van een lijst
 * en de titel van het beginscherm (LST-0041, waar eerst `OVERZICHT` stond).
 * Alleen decoratie (`aria-hidden`). Plaatsing geeft de aanroeper mee (alleen
 * layoutklassen, bv. `absolute bottom-0 left-0`).
 *
 * `grow`: de streep groeit naar de volle breedte zolang het element ervóór
 * met de klasse `peer` focus heeft (het titelveld van een lijst).
 */
const props = withDefaults(defineProps<{ grow?: boolean }>(), {
  grow: false,
});

const classes = computed(() => [
  "h-accent-line w-11.5 rounded-sm bg-accent",
  props.grow &&
    "transition-width duration-calm ease-standard peer-focus:w-full",
]);
</script>

<template>
  <span :class="classes" aria-hidden="true"></span>
</template>
