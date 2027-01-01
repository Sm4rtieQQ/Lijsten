<script setup lang="ts">
/**
 * De rode regel onder een veld (AGENTS.md §7.5): meteen voorgelezen
 * (`role="alert"`). De tekst is de slot; de aanroeper toont hem alleen bij een
 * fout en geeft de plaats mee (alleen layoutklassen).
 *
 * - `normal`: onder een veld op de pagina of in een toevoegdialoog;
 * - `medium`: in de taakdetails en de bevestigingsdialoog.
 */
type Weight = "normal" | "medium";

withDefaults(defineProps<{ weight?: Weight }>(), { weight: "normal" });

const weights: Record<Weight, string> = {
  normal: "font-normal",
  medium: "font-medium",
};
</script>

<template>
  <p :class="['text-sm text-negative', weights[weight]]" role="alert">
    <slot />
  </p>
</template>
