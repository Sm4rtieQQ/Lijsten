<script setup lang="ts">
import { computed, ref } from "vue";

import type { DropSide } from "../composables/useDragReorder";
import { formatDayLabel, formatShortDay, formatTime } from "../lib/taskFormat";
import type { Task } from "../types/app";
import IconPencil from "./icons/IconPencil.vue";
import IconTrash from "./icons/IconTrash.vue";
import UiCheck from "./ui/UiCheck.vue";
import UiDragHandle from "./ui/UiDragHandle.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiRow from "./ui/UiRow.vue";
import UiRowText from "./ui/UiRowText.vue";

/**
 * Eén taak in de Taken-sectie (LST-0041). Toont en meldt alleen (§5): de
 * toestand (gewapend) komt van `TasksSection`.
 *
 * - Doorgerold (open, plandag vóór vandaag): `data-rolled-over` en
 *   `was: 04-12`. Afgerond: `data-done` en het tijdstip van afronden.
 * - Het potlood meldt `open`: de haak voor het detailvenster (LST-0042).
 *   Tikken op de naam meldt `toggle`, net als het vinkje en als bij een item
 *   (LST-0079).
 * - Het sleephandvat staat vóór het vinkje (LST-0043, §8.15); de sleep zelf
 *   regelt `TasksSection`. `data-dragging` en `data-drop` als bij een item.
 *   Ook gebruikt als zwevende kopie (`ghost`). `handle` uit laat het handvat
 *   weg: de rijen onder de kalender versleep je niet (LST-0085).
 * - `changed`: net gewijzigd door een synchronisatie, `data-changed` met de
 *   tint van `UiDayCell` (LST-0087). Alleen de kalender geeft hem mee.
 */
const props = withDefaults(
  defineProps<{
    task: Task;
    /** Vandaag (`YYYY-MM-DD`), voor de doorgerold-regel en het jaar in de datum. */
    today: string;
    armed?: boolean;
    dragging?: boolean;
    dropSide?: DropSide | null;
    ghost?: boolean;
    handle?: boolean;
    changed?: boolean;
  }>(),
  {
    armed: false,
    dragging: false,
    dropSide: null,
    ghost: false,
    handle: true,
    changed: false,
  },
);

const emit = defineEmits<{
  toggle: [];
  open: [];
  delete: [];
  "handle-pointerdown": [event: PointerEvent, row: HTMLElement | null];
}>();

const rowEl = ref<InstanceType<typeof UiRow> | null>(null);

const done = computed(() => props.task.completedAt !== null);
const rolledOver = computed(
  () =>
    !done.value &&
    props.task.plannedDate !== null &&
    props.task.plannedDate < props.today,
);

/** Kleine tekst achter de naam: het oude plandag of het tijdstip van afronden. */
const meta = computed(() => {
  if (done.value) {
    const time = formatTime(props.task.completedAt!);
    return time ? { text: time, label: `Afgerond om ${time}` } : null;
  }
  if (rolledOver.value) {
    const date = props.task.plannedDate!;
    return {
      text: `was: ${formatShortDay(date, props.today)}`,
      label: `Was gepland op ${formatDayLabel(date, props.today)}`,
    };
  }
  return null;
});
</script>

<template>
  <UiRow
    ref="rowEl"
    size="task"
    :drag-id="task.id"
    :done="done"
    :dragging="dragging"
    :drop-side="dropSide"
    :ghost="ghost"
    :handle="handle"
    :data-task-id="ghost ? undefined : task.id"
    :data-rolled-over="rolledOver || undefined"
    :data-changed="changed || undefined"
  >
    <UiDragHandle
      v-if="handle"
      label="Sleep taak om te verplaatsen"
      :grabbing="ghost"
      @pointerdown="emit('handle-pointerdown', $event, rowEl?.$el ?? null)"
    />
    <UiCheck
      class="z-1"
      :checked="done"
      :label="done ? 'Afvinken ongedaan maken' : 'Taak afvinken'"
      @click="emit('toggle')"
    />
    <UiRowText
      class="break-words"
      data-testid="task-name"
      @click="emit('toggle')"
      >{{ task.name }}</UiRowText
    >
    <!-- Zichtbaar `was: 04-12`; een schermlezer krijgt de volle zin als
         sr-only tekst (een aria-label op een span wordt vaak overgeslagen). -->
    <span v-if="meta" class="flex-none text-xs text-muted">
      <span aria-hidden="true" data-testid="task-meta">{{ meta.text }}</span>
      <span class="sr-only" data-testid="task-meta-sr">{{ meta.label }}</span>
    </span>
    <UiIconButton
      variant="ghost"
      reveal
      aria-haspopup="dialog"
      data-testid="task-edit"
      :label="`Taak bewerken: ${task.name}`"
      @click.stop="emit('open')"
    >
      <IconPencil />
    </UiIconButton>
    <UiIconButton
      variant="ghost"
      reveal
      data-testid="task-delete"
      :armed="armed"
      :label="
        armed
          ? `Bevestigen: taak verwijderen: ${task.name}`
          : `Taak verwijderen: ${task.name}`
      "
      @click.stop="emit('delete')"
    >
      <IconTrash class="stroke-thin" />
    </UiIconButton>
  </UiRow>
</template>
