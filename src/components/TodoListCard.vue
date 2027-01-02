<script setup lang="ts">
import { computed } from "vue";

import type { DropSide } from "../composables/useDragReorder";
import { openTasksText } from "../lib/openTasks";
import type { TodoList } from "../types/app";
import OverviewCard from "./OverviewCard.vue";

/**
 * Eén takenlijst in het takenoverzicht (LST-0051): dezelfde kaart als een
 * lijst (`OverviewCard`), met de naam en het aantal open taken.
 */
const props = withDefaults(
  defineProps<{
    todoList: TodoList;
    /** `null`: de taken zijn nog nooit opgehaald (LST-0077). */
    openTasks: number | null;
    dragging?: boolean;
    dropSide?: DropSide | null;
    ghost?: boolean;
  }>(),
  { dragging: false, dropSide: null, ghost: false },
);

const emit = defineEmits<{
  open: [];
  delete: [];
  "handle-pointerdown": [event: PointerEvent, card: HTMLElement | null];
}>();

const openText = computed(() => openTasksText(props.openTasks));
</script>

<template>
  <OverviewCard
    :id="todoList.id"
    :title="todoList.title"
    :meta="openText"
    :open-label="`Takenlijst ${todoList.title} openen`"
    drag-label="Sleep takenlijst om te verplaatsen"
    :delete-label="`Takenlijst ${todoList.title} verwijderen`"
    :dragging="dragging"
    :drop-side="dropSide"
    :ghost="ghost"
    @open="emit('open')"
    @delete="emit('delete')"
    @handle-pointerdown="
      (event, card) => emit('handle-pointerdown', event, card)
    "
  />
</template>
