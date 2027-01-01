<script setup lang="ts">
import { computed, ref } from "vue";

import type { DropSide } from "../composables/useDragReorder";
import { formatDayLabel, formatShortDay, formatTime } from "../lib/taskFormat";
import type { Task } from "../types/app";
import IconDragHandle from "./icons/IconDragHandle.vue";
import IconPencil from "./icons/IconPencil.vue";
import IconTrash from "./icons/IconTrash.vue";
import UiCheck from "./ui/UiCheck.vue";
import UiIconButton from "./ui/UiIconButton.vue";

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

const rowEl = ref<HTMLElement | null>(null);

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

const rowBase =
  "group isolate flex min-h-[54px] items-center gap-[11px] rounded-md border py-[6px] pr-[10px]";
const rowWithHandle = "pl-[5px] max-sm:pl-[7px]";
const rowWithoutHandle = "pl-[11px]";
const rowInList =
  "mb-2 border-row-line bg-row transition-all duration-180 ease-[ease] hover:border-row-line-hover hover:bg-row-hover data-dragging:opacity-35 data-[drop=before]:border-t-2 data-[drop=before]:border-t-accent data-[drop=after]:border-t-transparent data-[drop=after]:border-b-2 data-[drop=after]:border-b-accent";
const rowGhost = "m-0 border-line bg-surface shadow-md";
const rowChanged =
  "data-changed:border-accent-line data-changed:bg-accent-soft";
/* Alleen de rijen onder de kalender: met minder beweging verschijnt en
   verdwijnt de tint zonder overgang, net als in `UiDayCell`. */
const rowReducedMotion = "motion-reduce:transition-none";

/** Sleephandvat, zelfde als bij een item; alleen hier neemt een vinger het gebaar over (§8.15). */
const handleClasses =
  "relative block w-[22px] flex-none touch-none border-0 bg-transparent p-0 text-subtle after:absolute after:-inset-y-3 after:my-auto after:min-h-touch after:-left-handle-edge after:right-0 after:content-[''] [&_svg]:h-5 [&_svg]:w-4 [&_svg]:fill-current";

/**
 * Afgevinkt grijs en doorgestreept, net als een item (§8.5). Gewone tekst, geen
 * knop: voor toetsenbord en schermlezer is het vinkje de enige knop om af te
 * vinken (LST-0079). Een onzichtbaar klikvlak maakt hem 44px hoog (§9,
 * LST-0139); waar dat van het vinkje overlapt, ligt het vinkje boven (`z-1`,
 * binnen de rij: `isolate`).
 */
const nameClasses =
  "relative min-w-0 flex-1 cursor-pointer px-[2px] py-[7px] text-base leading-[1.35] break-words text-ink after:absolute after:inset-x-0 after:top-1/2 after:h-touch after:-translate-y-1/2 after:content-[''] group-data-done:text-done group-data-done:line-through";
</script>

<template>
  <li
    ref="rowEl"
    :class="[
      rowBase,
      handle ? rowWithHandle : rowWithoutHandle,
      ghost ? rowGhost : rowInList,
      rowChanged,
      !handle && rowReducedMotion,
    ]"
    :data-task-id="ghost ? undefined : task.id"
    :data-drag-id="ghost ? undefined : task.id"
    :data-done="done || undefined"
    :data-rolled-over="rolledOver || undefined"
    :data-dragging="dragging || undefined"
    :data-drop="dropSide ?? undefined"
    :data-changed="changed || undefined"
  >
    <button
      v-if="handle"
      :class="[handleClasses, ghost ? 'cursor-grabbing' : 'cursor-grab']"
      type="button"
      aria-label="Sleep taak om te verplaatsen"
      data-drag-handle
      @click.stop
      @pointerdown="emit('handle-pointerdown', $event, rowEl)"
    >
      <IconDragHandle />
    </button>
    <UiCheck
      class="z-1"
      :checked="done"
      :label="done ? 'Afvinken ongedaan maken' : 'Taak afvinken'"
      @click="emit('toggle')"
    />
    <span
      :class="nameClasses"
      data-testid="task-name"
      @click="emit('toggle')"
      >{{ task.name }}</span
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
      <IconTrash class="stroke-[1.7]" />
    </UiIconButton>
  </li>
</template>
