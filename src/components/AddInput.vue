<script setup lang="ts">
import { ref } from "vue";

import UiInput from "./ui/UiInput.vue";

/**
 * Het veld van de twee toevoegformulieren (LST-0138). Past de hint niet, zoals
 * met een grote letter op Android, dan staat er een korte. CSS kan de
 * `placeholder` zelf niet wijzigen: de lange hint blijft dus staan maar wordt
 * doorzichtig, en de korte ligt eroverheen. De schermlezer leest alleen de
 * `aria-label`, die nooit verandert.
 *
 * Alle attributen (`aria-*`, `@blur`, …) komen op de `<input>`.
 */
type Kind = "item" | "task";

defineOptions({ inheritAttrs: false });

defineProps<{ kind: Kind }>();

const model = defineModel<string>({ required: true });

const hints: Record<Kind, { long: string; short: string }> = {
  item: { long: "Wat wil je onthouden?", short: "Nieuw item" },
  task: { long: "Wat moet er gebeuren?", short: "Nieuwe taak" },
};
/* De grenzen horen bij de lange hint: `--container-hint-*` in tokens.css. */
const longHint: Record<Kind, string> = {
  item: "@max-hint-item:placeholder:text-transparent",
  task: "@max-hint-task:placeholder:text-transparent",
};
const shortHint: Record<Kind, string> = {
  item: "@max-hint-item:peer-placeholder-shown:text-placeholder",
  task: "@max-hint-task:peer-placeholder-shown:text-placeholder",
};

const el = ref<InstanceType<typeof UiInput> | null>(null);

defineExpose({
  /** Zet de focus op het veld. */
  focus: () => el.value?.focus(),
});
</script>

<template>
  <div class="@container relative flex min-w-0 flex-1">
    <UiInput
      ref="el"
      v-model="model"
      variant="bare"
      class="peer flex-1 px-3 placeholder:text-placeholder"
      :class="longHint[kind]"
      type="text"
      maxlength="160"
      :placeholder="hints[kind].long"
      autocomplete="off"
      v-bind="$attrs"
    />
    <span
      class="pointer-events-none absolute inset-x-3 inset-y-0 flex items-center overflow-hidden whitespace-nowrap text-transparent select-none"
      :class="shortHint[kind]"
      aria-hidden="true"
      >{{ hints[kind].short }}</span
    >
  </div>
</template>
