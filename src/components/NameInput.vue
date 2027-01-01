<script setup lang="ts">
import UiInput from "./ui/UiInput.vue";

/**
 * Het naamveld in de dialoog voor een nieuw lijstje of een nieuwe takenlijst
 * (LST-0147). Past het voorbeeld niet, zoals met een grote letter op Android,
 * dan staat er een kort voorbeeld. Dat werkt zoals in AddInput: het lange
 * voorbeeld wordt doorzichtig en het korte ligt eroverheen.
 *
 * Alle attributen (`aria-*`, `autofocus`, …) komen op de `<input>`.
 */
type Kind = "list" | "todoList";

defineOptions({ inheritAttrs: false });

defineProps<{ kind: Kind }>();

const model = defineModel<string>({ required: true });

const examples: Record<Kind, { long: string; short: string }> = {
  list: { long: "Bijvoorbeeld: Boodschappen", short: "Bijv. Feest" },
  todoList: { long: "Bijvoorbeeld: Werk", short: "Bijv. Werk" },
};
/* De grenzen horen bij het lange voorbeeld: `--container-hint-*` in tokens.css. */
const longExample: Record<Kind, string> = {
  list: "@max-hint-list:placeholder:text-transparent",
  todoList: "@max-hint-todo-list:placeholder:text-transparent",
};
const shortExample: Record<Kind, string> = {
  list: "@max-hint-list:peer-placeholder-shown:text-field-placeholder",
  todoList: "@max-hint-todo-list:peer-placeholder-shown:text-field-placeholder",
};
</script>

<template>
  <!-- `text-base`: de grens in `ch` rekent met de letter van het veld. -->
  <div class="@container relative text-base">
    <UiInput
      v-model="model"
      variant="underline"
      class="peer"
      :class="longExample[kind]"
      type="text"
      :placeholder="examples[kind].long"
      autocomplete="off"
      v-bind="$attrs"
    />
    <span
      class="pointer-events-none absolute inset-0 flex items-center overflow-hidden border-b border-transparent whitespace-nowrap text-transparent select-none"
      :class="shortExample[kind]"
      aria-hidden="true"
      >{{ examples[kind].short }}</span
    >
  </div>
</template>
