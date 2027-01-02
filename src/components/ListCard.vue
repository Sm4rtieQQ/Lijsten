<script setup lang="ts">
import { computed } from "vue";

import type { DropSide } from "../composables/useDragReorder";
import type { List } from "../types/app";
import OverviewCard from "./OverviewCard.vue";

/** Eén lijstkaart in het overzicht; het uiterlijk zit in `OverviewCard`. */
const props = withDefaults(
  defineProps<{
    list: List;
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

const completedText = computed(() => {
  const items = props.list.items;
  if (items.length === 0) return "Nog geen items";
  const done = items.filter((item) => item.done).length;
  return `${done} van ${items.length} afgevinkt`;
});
</script>

<template>
  <OverviewCard
    :id="list.id"
    :title="list.title"
    :meta="completedText"
    :open-label="`Lijstje ${list.title} openen`"
    drag-label="Sleep lijstje om te verplaatsen"
    :delete-label="`Lijstje ${list.title} verwijderen`"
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
