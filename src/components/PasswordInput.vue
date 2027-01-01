<script setup lang="ts">
import { computed, ref } from "vue";

import UiIconButton from "./ui/UiIconButton.vue";
import UiInput from "./ui/UiInput.vue";

/**
 * Wachtwoordveld met oog-knop om het wachtwoord te tonen/verbergen.
 * Overige attributen (`autocomplete`, `aria-*`, …) gaan naar de `<input>`, niet
 * naar de wrapper.
 *
 * Met `hint` staat in een leeg veld `Minimaal 6 tekens`, of een korte hint als
 * die niet past, zoals met een grote letter op Android (zoals AddInput; de
 * grens is `--container-hint-password` in tokens.css).
 */
defineOptions({ inheritAttrs: false });

const props = defineProps<{
  /** Naam in de knop-labels, bv. "wachtwoord" → "Toon wachtwoord". */
  toggleName: string;
  /** Toont in het lege veld hoe lang het wachtwoord minstens is. */
  hint?: boolean;
}>();
const model = defineModel<string>({ required: true });

const visible = ref(false);
const inputEl = ref<InstanceType<typeof UiInput> | null>(null);

const toggleLabel = computed(() => {
  const name = props.toggleName;
  return visible.value
    ? `${name.charAt(0).toUpperCase()}${name.slice(1)} verbergen`
    : `Toon ${name}`;
});

defineExpose({ focus: () => inputEl.value?.focus() });
</script>

<template>
  <span class="@container relative block">
    <!-- Rechts ruimte voor de oog-knop, zodat een lang wachtwoord er niet
         onder verdwijnt. -->
    <UiInput
      ref="inputEl"
      v-model="model"
      :placeholder="hint ? 'Minimaal 6 tekens' : undefined"
      v-bind="$attrs"
      :type="visible ? 'text' : 'password'"
      minlength="6"
      class="peer pr-field-eye @max-hint-password:placeholder:text-transparent"
    />
    <!-- Zelfde rand en padding als het veld, zodat de tekst op dezelfde plek
         staat. -->
    <span
      v-if="hint"
      class="pointer-events-none absolute top-0 right-touch left-0 overflow-hidden border border-transparent py-3 pl-3 whitespace-nowrap text-transparent select-none @max-hint-password:peer-placeholder-shown:text-field-placeholder"
      aria-hidden="true"
      >Min. 6 tekens</span
    >
    <UiIconButton
      variant="field"
      :label="toggleLabel"
      class="absolute top-1/2 right-[7px] -translate-y-1/2"
      @click="visible = !visible"
    >
      <svg viewBox="0 0 24 24" stroke-width="1.8" aria-hidden="true">
        <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </UiIconButton>
  </span>
</template>
