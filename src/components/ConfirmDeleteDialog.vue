<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { isExactTitleMatch } from "../lib/utils";
import UiButton from "./ui/UiButton.vue";
import UiDialog from "./ui/UiDialog.vue";
import UiDialogActions from "./ui/UiDialogActions.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiInput from "./ui/UiInput.vue";

/**
 * Verwijderen na het intypen van de titel (§8.3). `kind="todoList"` is de
 * takenlijst-variant (LST-0051): eigen woorden, en `openTasks` zegt hoeveel
 * open taken meegaan (alleen als dat er meer dan nul zijn). `null`: de taken
 * zijn nog nooit opgehaald, dus het aantal is onbekend (LST-0110).
 */
const props = withDefaults(
  defineProps<{
    list: { title: string };
    kind?: "list" | "todoList";
    openTasks?: number | null;
  }>(),
  { kind: "list", openTasks: 0 },
);
const emit = defineEmits<{ close: []; confirm: [] }>();

const TEXTS = {
  list: {
    eyebrow: "Lijst verwijderen",
    title: "Voer lijsttitel in om de lijst te verwijderen",
    label: "Lijsttitel",
    mismatch: "Titel komt niet overeen",
  },
  todoList: {
    eyebrow: "Takenlijst verwijderen",
    title: "Voer de naam in om de takenlijst te verwijderen",
    label: "Naam van de takenlijst",
    mismatch: "Naam komt niet overeen",
  },
} as const;
const texts = computed(() => TEXTS[props.kind]);

const openTasksText = computed(() => {
  if (props.kind !== "todoList") return null;
  if (props.openTasks === null) {
    return "Verwijdert ook alle taken in deze lijst.";
  }
  if (props.openTasks <= 0) return null;
  return props.openTasks === 1
    ? "Verwijdert ook 1 open taak."
    : `Verwijdert ook ${props.openTasks} open taken.`;
});

// Altijd open zolang de ouder hem toont (`v-if`); sluiten loopt via `close`.
const open = ref(true);
const input = ref("");
const error = ref<string | null>(null);

// Inline foutmelding wissen zodra de gebruiker iets typt.
watch(input, () => {
  if (error.value) error.value = null;
});

function onCancel(): void {
  open.value = false;
  emit("close");
}

function onSubmit(): void {
  // Exacte, hoofdlettergevoelige vergelijking na trim (AGENTS.md §8.3).
  if (isExactTitleMatch(input.value, props.list.title)) {
    emit("confirm");
  } else {
    error.value = texts.value.mismatch;
  }
}
</script>

<template>
  <!-- ESC, klik buiten, Annuleren en de Android-terugknop sluiten zonder actie (§8.3, §8.13). -->
  <UiDialog
    v-model:open="open"
    size="sm"
    @cancel="emit('close')"
    @submit="onSubmit"
  >
    <template #eyebrow>{{ texts.eyebrow }}</template>
    <template #title>{{ texts.title }}</template>
    <p
      v-if="openTasksText"
      id="confirm-delete-open-tasks"
      class="mb-3.5 text-sm font-medium text-accent-dark"
      data-testid="delete-open-tasks"
    >
      {{ openTasksText }}
    </p>
    <label
      class="mb-1.5 block text-sm font-semibold text-muted"
      for="confirm-list-input"
    >
      {{ texts.label }}
    </label>
    <UiInput
      id="confirm-list-input"
      v-model="input"
      variant="underline"
      type="text"
      :placeholder="list.title"
      maxlength="60"
      autocomplete="off"
      autofocus
      :aria-invalid="error ? 'true' : 'false'"
      :aria-describedby="
        openTasksText ? 'confirm-delete-open-tasks' : undefined
      "
    />
    <UiFieldError v-if="error" weight="medium" class="mt-2.5">
      {{ error }}
    </UiFieldError>
    <UiDialogActions>
      <UiButton variant="outline" @click="onCancel"> Annuleren </UiButton>
      <UiButton variant="danger" type="submit">Verwijderen</UiButton>
    </UiDialogActions>
  </UiDialog>
</template>
