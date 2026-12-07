<script setup lang="ts">
import { computed } from "vue";

import { formatDayLabel, formatShortDay, formatTime } from "../lib/taskFormat";
import type { Task } from "../types/app";
import IconTrash from "./icons/IconTrash.vue";
import UiCheck from "./ui/UiCheck.vue";
import UiIconButton from "./ui/UiIconButton.vue";

/**
 * Eén taak in de Taken-sectie (LST-0041). Toont en meldt alleen (§5): de
 * toestand (gewapend) komt van `TasksSection`.
 *
 * - Doorgerold (open, plandag vóór vandaag): `data-rolled-over` en
 *   `was: 04-12`. Afgerond: `data-done` en het tijdstip van afronden.
 * - Tikken op de naam meldt `open`: de haak voor het detailvenster (LST-0042).
 * - Het slot `handle` staat vóór het vinkje, voor het sleephandvat (LST-0043).
 */
const props = defineProps<{
  task: Task;
  /** Vandaag (`YYYY-MM-DD`), voor de doorgerold-regel en het jaar in de datum. */
  today: string;
  armed?: boolean;
}>();

const emit = defineEmits<{
  toggle: [];
  open: [];
  delete: [];
}>();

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

const rowClasses =
  "group mb-2 flex min-h-[54px] items-center gap-[11px] rounded-md border border-row-line bg-row py-[6px] pr-[10px] pl-[14px] transition-all duration-180 ease-[ease] hover:border-row-line-hover hover:bg-row-hover";

/** Afgevinkt grijs en doorgestreept, net als een item (§8.5). */
const nameClasses =
  "min-w-0 flex-1 cursor-pointer px-[2px] py-[7px] text-base leading-[1.35] break-words text-ink group-data-done:text-done group-data-done:line-through";
</script>

<template>
  <li
    :class="rowClasses"
    :data-task-id="task.id"
    :data-done="done || undefined"
    :data-rolled-over="rolledOver || undefined"
  >
    <slot name="handle" />
    <UiCheck
      :checked="done"
      :label="done ? 'Afvinken ongedaan maken' : 'Taak afvinken'"
      @click="emit('toggle')"
    />
    <span :class="nameClasses" data-testid="task-name" @click="emit('open')">{{
      task.name
    }}</span>
    <span
      v-if="meta"
      class="flex-none text-xs text-muted"
      data-testid="task-meta"
      :aria-label="meta.label"
      >{{ meta.text }}</span
    >
    <UiIconButton
      variant="ghost"
      reveal
      data-testid="task-delete"
      :armed="armed ?? false"
      :label="
        armed
          ? `Bevestigen: taak verwijderen: ${task.name}`
          : `Taak verwijderen: ${task.name}`
      "
      @click.stop="emit('delete')"
    >
      <IconTrash class="stroke-[1.7]" />
    </UiIconButton>
  </li>
</template>
