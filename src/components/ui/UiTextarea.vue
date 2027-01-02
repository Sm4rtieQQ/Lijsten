<script setup lang="ts">
import { ref } from "vue";

/**
 * Meerregelig tekstveld (LST-0042), in de stijl van `UiInput` `underline`:
 * alleen een onderlijn, bij focus wordt de lijn oranje. Alle andere
 * attributen (`rows`, `maxlength`, `placeholder`, `aria-*`, …) komen op de
 * `<textarea>`. Een gebruiker geeft alleen layout- en tekstklassen mee.
 */
const model = defineModel<string>();

const el = ref<HTMLTextAreaElement | null>(null);

defineExpose({
  /** Zet de focus op het veld. */
  focus: () => el.value?.focus(),
});
</script>

<template>
  <textarea
    ref="el"
    v-model="model"
    class="w-full resize-y border-0 border-b border-line bg-transparent py-field-line text-base leading-text text-ink outline-none placeholder:text-field-placeholder focus:border-accent"
  />
</template>
