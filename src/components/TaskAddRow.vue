<script setup lang="ts">
import { nextTick, ref, watch } from "vue";

import { fieldResult } from "../composables/useStorageNotice";
import type { TaskResult } from "../composables/useTasks";
import UiButton from "./ui/UiButton.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiInput from "./ui/UiInput.vue";

/**
 * `+ Taak toevoegen` onder een blok van de Taken-sectie (LST-0041). De knop
 * opent een veld; Enter voegt toe en laat het veld open voor de volgende
 * taak, Esc sluit. Verlaten met een leeg veld sluit ook. Of het veld open is,
 * houdt de ouder bij (`v-model:open`), zodat de terugknop het kan sluiten.
 *
 * `onAdd` (in de template `@add`) geeft het resultaat van `addTask` terug,
 * zodat een geweigerde naam hier zijn melding toont.
 */
const props = defineProps<{
  /** Toegankelijke naam van het veld, bv. `Nieuwe taak voor ma 7 dec`. */
  label: string;
  onAdd: (name: string) => TaskResult;
}>();

const open = defineModel<boolean>("open", { required: true });

const text = ref("");
const error = ref<string | null>(null);
const inputEl = ref<InstanceType<typeof UiInput> | null>(null);
const openButton = ref<InstanceType<typeof UiButton> | null>(null);

watch(
  open,
  (isOpen) => {
    if (!isOpen) {
      text.value = "";
      error.value = null;
      return;
    }
    void nextTick(() => inputEl.value?.focus());
  },
  { immediate: true },
);

// De fout verdwijnt zodra de gebruiker verder typt.
watch(text, () => {
  error.value = null;
});

function submit(): void {
  if (text.value.trim() === "") return;
  const result = fieldResult(() => props.onAdd(text.value));
  if (result.ok) {
    text.value = "";
    error.value = null;
  } else {
    error.value = result.error;
  }
}

function close(): void {
  open.value = false;
  void nextTick(() => openButton.value?.$el?.focus());
}

function onBlur(): void {
  if (text.value.trim() === "") open.value = false;
}
</script>

<template>
  <div class="mt-1">
    <form
      v-if="open"
      class="flex h-[52px] gap-[5px] rounded-lg border border-form-line bg-surface p-[5px] shadow-sm focus-within:border-focus focus-within:shadow-focus"
      novalidate
      @submit.prevent="submit"
    >
      <UiInput
        ref="inputEl"
        v-model="text"
        variant="bare"
        class="flex-1 px-3 placeholder:text-placeholder"
        type="text"
        maxlength="160"
        placeholder="Wat moet er gebeuren?"
        autocomplete="off"
        :aria-label="label"
        :aria-invalid="error ? 'true' : undefined"
        @keydown.esc.prevent="close"
        @blur="onBlur"
      />
      <UiIconButton variant="solid" type="submit" label="Toevoegen">
        <svg class="stroke-[2.3]" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </UiIconButton>
    </form>
    <UiFieldError v-if="open && error" class="mx-1 mt-2">
      {{ error }}
    </UiFieldError>
    <UiButton
      v-if="!open"
      ref="openButton"
      variant="text"
      size="sm"
      class="min-h-touch px-[2px]"
      data-testid="task-add-open"
      aria-expanded="false"
      @click="open = true"
    >
      + Taak toevoegen
    </UiButton>
  </div>
</template>
