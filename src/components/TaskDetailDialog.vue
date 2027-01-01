<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";

import { fieldResult } from "../composables/useStorageNotice";
import { useTasks, type TaskPatch } from "../composables/useTasks";
import { useTodoLists } from "../composables/useTodoLists";
import { formatDateTime } from "../lib/taskFormat";
import {
  TASK_DESCRIPTION_MAX,
  TASK_NAME_MAX,
  TASK_NAME_REQUIRED,
  TASK_NAME_TOO_LONG,
} from "../lib/taskValidation";
import type { Task } from "../types/app";
import UiButton from "./ui/UiButton.vue";
import UiDateField from "./ui/UiDateField.vue";
import UiDialog from "./ui/UiDialog.vue";
import UiDialogActions from "./ui/UiDialogActions.vue";
import UiField from "./ui/UiField.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiInput from "./ui/UiInput.vue";
import UiSelect from "./ui/UiSelect.vue";
import UiTextarea from "./ui/UiTextarea.vue";

/**
 * Het taakdetail (LST-0042): naam, beschrijving, datum en lijst bewerken, en
 * de tijden van aanmaken, wijzigen en afronden lezen. Opslaan is één
 * `updateTask` (dus één `task.update`), en alleen met wat veranderde.
 *
 * Opslaan en Annuleren zoals `ConfirmDeleteDialog`. ESC, klik buiten en de
 * Android-terugknop sluiten zonder opslaan (`UiDialog`, §8.13). De ouder toont
 * hem met `v-if` en sluit op `close`.
 *
 * De velden starten met de stand bij het openen: een wijziging van buiten
 * (sync) overschrijft wat de gebruiker typt niet. Alleen de tijden volgen.
 */
const props = defineProps<{ task: Task }>();
const emit = defineEmits<{ close: [] }>();

const { updateTask } = useTasks();
const { todoLists } = useTodoLists();

// Altijd open zolang de ouder hem toont (`v-if`); sluiten loopt via `close`.
const open = ref(true);
const initial = props.task;
const name = ref(initial.name);
const description = ref(initial.description ?? "");
const plannedDate = ref(initial.plannedDate ?? "");
const todoListId = ref(initial.todoListId);
const error = ref<string | null>(null);
const errorId = useId();

// De melding kan ook over de datum of lijst gaan: alleen een naamfout wijst
// het naamveld aan (`aria-invalid`, `aria-describedby`, §8.19).
const nameInvalid = computed(
  () =>
    error.value === TASK_NAME_REQUIRED || error.value === TASK_NAME_TOO_LONG,
);

// Inline foutmelding wissen zodra de gebruiker iets wijzigt.
watch([name, description, plannedDate, todoListId], () => {
  if (error.value) error.value = null;
});

const listOptions = computed(() =>
  todoLists.value.map((l) => ({ value: l.id, label: l.title })),
);

function onCancel(): void {
  open.value = false;
  emit("close");
}

function onSubmit(): void {
  const patch: TaskPatch = {};
  if (name.value.trim() !== initial.name) patch.name = name.value;
  const text = description.value.trim() || null;
  if (text !== initial.description) patch.description = text;
  if ((plannedDate.value || null) !== initial.plannedDate) {
    patch.plannedDate = plannedDate.value || null;
  }
  if (todoListId.value !== initial.todoListId) {
    patch.todoListId = todoListId.value;
  }
  if (Object.keys(patch).length > 0) {
    const result = fieldResult(() => updateTask(initial.id, patch));
    if (!result.ok && result.error) {
      error.value = result.error;
      return;
    }
  }
  onCancel();
}
</script>

<template>
  <UiDialog v-model:open="open" @cancel="emit('close')" @submit="onSubmit">
    <template #eyebrow>Taak</template>
    <template #title>Taakdetails</template>

    <div class="grid gap-4.5">
      <UiField label="Naam" tone="muted">
        <UiInput
          v-model="name"
          variant="underline"
          type="text"
          class="font-normal"
          data-testid="detail-name"
          :maxlength="TASK_NAME_MAX"
          autocomplete="off"
          autofocus
          :aria-invalid="nameInvalid ? 'true' : undefined"
          :aria-describedby="nameInvalid ? errorId : undefined"
        />
      </UiField>
      <UiField label="Beschrijving" tone="muted">
        <UiTextarea
          v-model="description"
          class="font-normal"
          data-testid="detail-description"
          rows="3"
          :maxlength="TASK_DESCRIPTION_MAX"
        />
      </UiField>
      <UiField label="Datum" tone="muted">
        <!-- Altijd dd/mm/jjjj, niet de native weergave (mm/dd/jjjj op een
             Engelstalig apparaat), LST-0051. -->
        <UiDateField
          v-model="plannedDate"
          label="Datum"
          class="font-normal"
          data-testid="detail-date"
        />
      </UiField>
      <UiField label="Takenlijst" tone="muted">
        <UiSelect
          v-model="todoListId"
          :options="listOptions"
          class="font-normal"
          data-testid="detail-list"
        />
      </UiField>
    </div>

    <UiFieldError v-if="error" :id="errorId" weight="medium" class="mt-3.5">
      {{ error }}
    </UiFieldError>

    <dl
      class="mt-5.5 grid grid-cols-label gap-x-4 gap-y-1 text-sm"
      data-testid="detail-times"
    >
      <dt class="text-muted">Aangemaakt</dt>
      <dd data-testid="time-created">{{ formatDateTime(task.createdAt) }}</dd>
      <dt class="text-muted">Laatst gewijzigd</dt>
      <dd data-testid="time-updated">{{ formatDateTime(task.updatedAt) }}</dd>
      <template v-if="task.completedAt">
        <dt class="text-muted">Afgerond</dt>
        <dd data-testid="time-completed">
          {{ formatDateTime(task.completedAt) }}
        </dd>
      </template>
    </dl>

    <UiDialogActions>
      <UiButton variant="outline" data-testid="detail-cancel" @click="onCancel">
        Annuleren
      </UiButton>
      <UiButton variant="solid" type="submit">Opslaan</UiButton>
    </UiDialogActions>
  </UiDialog>
</template>
