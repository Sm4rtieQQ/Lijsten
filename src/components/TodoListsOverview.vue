<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import { useDragReorder } from "../composables/useDragReorder";
import { useLists } from "../composables/useLists";
import { fieldResult, showStorageFull } from "../composables/useStorageNotice";
import { useTasks } from "../composables/useTasks";
import { useTodoLists } from "../composables/useTodoLists";
import { countOpenTasks } from "../lib/openTasks";
import { storageWasFull } from "../lib/storage";
import { MAX_TITLE_LENGTH } from "../lib/titleSize";
import type { TodoList } from "../types/app";
import ConfirmDeleteDialog from "./ConfirmDeleteDialog.vue";
import OverviewCreateLink from "./OverviewCreateLink.vue";
import OverviewEmpty from "./OverviewEmpty.vue";
import TodoListCard from "./TodoListCard.vue";
import UiButton from "./ui/UiButton.vue";
import UiDialog from "./ui/UiDialog.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiInput from "./ui/UiInput.vue";

/**
 * Het takenoverzicht (LST-0051): de takenlijsten als kaarten, precies zoals
 * het lijstenoverzicht (`ListsOverview`): dezelfde kaart, lege staat, dialoog
 * voor een nieuwe lijst, slepen (§8.15) en verwijderen na het intypen van de
 * naam (§8.3, met het aantal open taken dat meegaat). Een kaart openen gaat
 * naar de eigen pagina van de takenlijst (`TodoListDetailView`).
 */
const {
  todoLists,
  todoListsKnown,
  createTodoList,
  deleteTodoList,
  reorderTodoLists,
} = useTodoLists();
const { tasks, tasksKnown } = useTasks();
const { setActiveTodoList } = useLists();

/** Open taken per takenlijst; alle open taken staan op het apparaat (besluit 7). */
const openCounts = computed(() => countOpenTasks(tasks.value));
const openTasksOf = (id: string): number => openCounts.value.get(id) ?? 0;
/** Op de kaart: onbekend tot de taken een keer zijn opgehaald (LST-0077). */
const cardOpenTasks = (id: string): number | null =>
  tasksKnown.value ? openTasksOf(id) : null;

// --- Nieuwe takenlijst (dialoog, zoals Nieuw lijstje) ---
const newOpen = ref(false);
const newTitle = ref("");
const newError = ref<string | null>(null);

function openCreate(): void {
  newError.value = null;
  newOpen.value = true;
}
defineExpose({ openCreate });

// De fout verdwijnt zodra de gebruiker verder typt.
watch(newTitle, () => {
  newError.value = null;
});

function onCreate(): void {
  const result = fieldResult(() => createTodoList(newTitle.value));
  if (!result.ok && result.error) {
    // Een lege of te lange naam: de dialoog blijft open met de melding.
    newError.value = result.error;
    return;
  }
  newTitle.value = "";
  newOpen.value = false;
  if (result.ok) setActiveTodoList(result.id);
}

// --- Verwijderen (§8.3) ---
const deleteTarget = ref<TodoList | null>(null);
function onConfirmDelete(): void {
  const target = deleteTarget.value;
  // Volle opslag: de dialoog sluit, de lijst blijft en de rode balk zegt waarom.
  if (target && storageWasFull(() => deleteTodoList(target.id)))
    showStorageFull();
  deleteTarget.value = null;
}

// --- Slepen (§8.15) ---
const {
  draggingId,
  overId,
  side,
  ghost,
  ghostStyle,
  onHandlePointerDown,
  dispose: disposeDrag,
} = useDragReorder({
  ids: () => todoLists.value.map((list) => list.id),
  onReorder: reorderTodoLists,
});
onBeforeUnmount(disposeDrag);

const draggedList = computed(() =>
  todoLists.value.find((list) => list.id === draggingId.value),
);
</script>

<template>
  <div>
    <div class="grid grid-cols-2 gap-[14px] max-sm:grid-cols-1">
      <TodoListCard
        v-for="list in todoLists"
        :key="list.id"
        :todo-list="list"
        :open-tasks="cardOpenTasks(list.id)"
        :dragging="list.id === draggingId"
        :drop-side="list.id === overId ? side : null"
        @open="setActiveTodoList(list.id)"
        @delete="deleteTarget = list"
        @handle-pointerdown="
          (event, card) => onHandlePointerDown(list.id, event, card)
        "
      />
    </div>

    <!-- Zwevende kopie van de gesleepte kaart (§8.15); geen klikdoel. -->
    <Teleport to="body">
      <div
        v-if="ghost && draggedList"
        class="pointer-events-none fixed z-60 origin-[24px_50%] scale-[1.03] rotate-[1.5deg] motion-reduce:scale-none motion-reduce:rotate-none"
        :style="ghostStyle"
        data-drag-ghost
        aria-hidden="true"
        inert
      >
        <TodoListCard
          :todo-list="draggedList"
          :open-tasks="cardOpenTasks(draggedList.id)"
          ghost
        />
      </div>
    </Teleport>

    <!-- Onder de kaarten (LST-0052); zonder kaarten is de knop van de lege
         staat de koppeling, dus geen tweede. -->
    <OverviewCreateLink
      v-if="todoLists.length > 0"
      data-testid="new-list"
      @click="openCreate"
    >
      + Nieuwe takenlijst
    </OverviewCreateLink>

    <!-- Een leeg apparaat vóór de eerste sync weet nog niet of er lijsten
         zijn: dan geen lege staat die zich daarna vult. -->
    <template v-if="todoLists.length === 0">
      <OverviewEmpty
        v-if="todoListsKnown"
        title="Nog geen takenlijsten"
        text="Maak je eerste takenlijst en houd je taken bij."
        action="Maak een takenlijst"
        @create="openCreate"
      />
      <p
        v-else
        class="text-center text-sm text-muted"
        data-testid="todo-lists-loading"
      >
        Takenlijsten ophalen…
      </p>
    </template>

    <UiDialog v-model:open="newOpen" closable @submit="onCreate">
      <template #eyebrow>NIEUWE TAKENLIJST</template>
      <template #title>Hoe heet de takenlijst?</template>
      <UiInput
        v-model="newTitle"
        variant="underline"
        type="text"
        :maxlength="MAX_TITLE_LENGTH"
        placeholder="Bijvoorbeeld: Werk"
        autocomplete="off"
        autofocus
        aria-label="Naam van de takenlijst"
        :aria-invalid="newError ? 'true' : undefined"
      />
      <UiFieldError v-if="newError" class="mt-2">
        {{ newError }}
      </UiFieldError>
      <UiButton type="submit" block class="mt-[25px]">
        Maak takenlijst
        <template #trailing>&#8594;</template>
      </UiButton>
    </UiDialog>

    <ConfirmDeleteDialog
      v-if="deleteTarget"
      :list="deleteTarget"
      kind="todoList"
      :open-tasks="openTasksOf(deleteTarget.id)"
      @close="deleteTarget = null"
      @confirm="onConfirmDelete"
    />
  </div>
</template>
