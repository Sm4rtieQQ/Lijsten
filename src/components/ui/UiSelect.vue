<script setup lang="ts">
/**
 * Keuzelijst (LST-0042) op de native `<select>`, in de stijl van `UiInput`
 * `underline`: alleen een onderlijn, bij focus wordt de lijn oranje. De
 * browser tekent de opties zelf, zodat de keuze op een telefoon het
 * systeemmenu gebruikt. Alle andere attributen (`id`, `aria-*`, …) komen op
 * de `<select>`.
 */
export interface UiSelectOption {
  value: string;
  label: string;
}

defineProps<{ options: UiSelectOption[] }>();
const model = defineModel<string>();
</script>

<template>
  <select
    v-model="model"
    class="w-full rounded-none border-0 border-b border-line bg-transparent py-[13px] text-base text-ink outline-none focus:border-accent"
  >
    <option v-for="option in options" :key="option.value" :value="option.value">
      {{ option.label }}
    </option>
  </select>
</template>
