<script setup lang="ts">
import UiIconButton from "./UiIconButton.vue";

/**
 * Het kader om een toevoegveld, met de plusknop `Toevoegen` erin.
 * De slot is het veld (`AddInput`). Enter en de knop melden allebei `submit`.
 * `item` is het hoge veld boven een lijstje, `task` het lagere onder een blok
 * taken.
 */
type Size = "item" | "task";

withDefaults(defineProps<{ size?: Size }>(), { size: "item" });
const emit = defineEmits<{ submit: [] }>();

const sizes: Record<Size, string> = {
  item: "h-add-field p-add-field-pad",
  task: "h-add-field-sm p-1",
};
</script>

<template>
  <form
    :class="[
      'flex gap-1 rounded-lg border border-form-line bg-surface shadow-sm focus-within:border-focus focus-within:shadow-focus',
      sizes[size],
    ]"
    novalidate
    @submit.prevent="emit('submit')"
  >
    <slot />
    <UiIconButton variant="solid" type="submit" label="Toevoegen">
      <svg class="stroke-bold" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 5v14M5 12h14" />
      </svg>
    </UiIconButton>
  </form>
</template>
