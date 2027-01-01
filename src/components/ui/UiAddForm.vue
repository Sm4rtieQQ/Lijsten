<script setup lang="ts">
import IconPlus from "../icons/IconPlus.vue";
import UiIconButton from "./UiIconButton.vue";

/**
 * Het kader om een toevoegveld, met de plusknop `Toevoegen` erin.
 * De slot is het veld (`AddInput`). Enter en de knop melden allebei `submit`.
 * Het kader is zo hoog als een rij (`UiRow`, LST-0113).
 */
const emit = defineEmits<{ submit: [] }>();
</script>

<template>
  <form
    class="flex h-row gap-1 rounded-lg border border-form-line bg-surface p-add-field-pad shadow-sm focus-within:border-focus focus-within:shadow-focus"
    novalidate
    @submit.prevent="emit('submit')"
  >
    <slot />
    <UiIconButton variant="solid" type="submit" label="Toevoegen">
      <IconPlus />
    </UiIconButton>
  </form>
</template>
