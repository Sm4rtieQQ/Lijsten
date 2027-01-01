<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from "vue";

import { useArmedConfirm } from "../composables/useArmedConfirm";
import { useDragMove, type DropTarget } from "../composables/useDragMove";
import { dropSide, type DropSide } from "../composables/useDragReorder";
import { useTaskDay } from "../composables/useTaskDay";
import { useTasks } from "../composables/useTasks";
import { useToday } from "../composables/useToday";
import { TASKS_LOADING } from "../lib/openTasks";
import { planTaskDrop, type TaskDropZone } from "../lib/taskDrop";
import { formatDayHeader, formatDayLabel } from "../lib/taskFormat";
import type { Task } from "../types/app";
import TaskAddRow from "./TaskAddRow.vue";
import TaskDetailDialog from "./TaskDetailDialog.vue";
import TaskRow from "./TaskRow.vue";
import UiButton from "./ui/UiButton.vue";
import UiEyebrow from "./ui/UiEyebrow.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiSpinner from "./ui/UiSpinner.vue";

/** Zo lang licht een pijl op na een drop erop (ms). */
const ARROW_FLASH_MS = 300;

/**
 * De dagweergave van één takenlijst (LST-0041, research 05 §3), op de pagina
 * van die lijst (LST-0051): één dag met pijlen en `Terug naar vandaag`, en daaronder
 * altijd Niet ingepland. Toevoegen aan
 * de getoonde dag of aan Niet ingepland, afvinken, en verwijderen met de
 * twee-staps knop (§8.6).
 *
 * `TodoListDetailView` geeft de terugknop door via `handleBack` (§8.13): eerst een open
 * veld, dan een gewapende knop, dan terug naar vandaag. Het potlood op een
 * taak opent het detailvenster (`TaskDetailDialog`, LST-0042); dat sluit zelf
 * via `UiDialog`, dus de terugknop gaat eerst naar hem.
 *
 * Slepen (LST-0043, §8.15): het handvat van een rij start `useDragMove` met
 * vier zones (`data-drop-zone`): de dag, Niet ingepland en de twee pijlen.
 * Wat een drop doet staat in `planTaskDrop`; een zone die de taak aanneemt
 * krijgt `data-drop-target`, de zone of rij eronder `data-drop-active` /
 * `data-drop`. Tijdens een sleep blijft de dagkop bovenaan staan (sticky),
 * zodat de pijlen bereikbaar blijven.
 */

const props = defineProps<{
  /** Is de sectie zichtbaar? Zo niet, dan vervallen open veld en bevestiging. */
  active: boolean;
  /** De getoonde takenlijst (LST-0050); de pagina van die lijst geeft hem mee. */
  todoListId: string;
}>();

const {
  tasks,
  toggleTask,
  deleteTask,
  reorderTasks,
  moveTask,
  moveTaskToDate,
  tasksKnown,
} = useTasks();
const { startClock } = useToday();
const {
  shownDate,
  today,
  isToday,
  goPrev,
  goNext,
  goToday,
  showDate,
  dayTasks,
  unassigned,
  olderState,
  olderMessage,
  canAddToShownDay,
  addToShownDay,
  addUnassigned,
} = useTaskDay(() => props.todoListId);

let stopClock: (() => void) | null = null;
onMounted(() => {
  stopClock = startClock();
});

const dayHeader = computed(() => formatDayHeader(shownDate.value, today.value));
const dayLabel = computed(() => formatDayLabel(shownDate.value, today.value));
const dayLabelEl = ref<HTMLElement | null>(null);

/**
 * `Terug naar vandaag` wordt onbereikbaar zodra vandaag getoond wordt: de focus gaat
 * dan naar de dagkop, anders valt hij terug op `<body>`.
 */
function onToday(): void {
  goToday();
  void nextTick(() => dayLabelEl.value?.focus());
}

/**
 * `Open deze dag` op het Overzicht (LST-0088): die knop verdwijnt met zijn
 * weergave, dus ook hier gaat de focus naar de dagkop. Zonder scrollen: de
 * pagina begint bovenaan (`App.vue`).
 */
function openDate(date: string): void {
  showDate(date);
  void nextTick(() => dayLabelEl.value?.focus({ preventScroll: true }));
}

/** De taak waarvan het detailvenster open is (LST-0042). */
const openTaskId = ref<string | null>(null);
/** Weg uit beide blokken (verwijderd, verhuisd)? Dan sluit het venster. */
const openTask = computed(
  () =>
    [...dayTasks.value, ...unassigned.value].find(
      (t) => t.id === openTaskId.value,
    ) ?? null,
);

// Is de taak weg, dan is het venster gesloten: het id mag niet blijven staan,
// anders opent het venster vanzelf zodra de taak terugkomt.
watch(openTask, (task) => {
  if (!task) openTaskId.value = null;
});

/** Welk toevoegveld open is; hooguit één tegelijk. */
const adding = ref<"day" | "unassigned" | null>(null);
const addOpen = (which: "day" | "unassigned") => adding.value === which;
function setAddOpen(which: "day" | "unassigned", open: boolean): void {
  if (open) adding.value = which;
  else if (adding.value === which) adding.value = null;
}

// Verwijderen in twee stappen (§8.6): één gewapende knop voor beide blokken.
const { arm, disarm, isArmed, armedId, dispose } = useArmedConfirm((id) =>
  deleteTask(id),
);
onBeforeUnmount(() => {
  dispose();
  stopClock?.();
});

// Andere dag, of de gewapende taak verdwijnt → bevestiging vervalt. Een
// verleden dag heeft geen toevoegrij: een open veld daar sluit.
watch(shownDate, () => {
  disarm();
  if (adding.value === "day" && !canAddToShownDay.value) adding.value = null;
});
watch([dayTasks, unassigned], ([day, rest]) => {
  const id = armedId.value;
  if (id && !day.some((t) => t.id === id) && !rest.some((t) => t.id === id)) {
    disarm();
  }
});
watch(
  () => props.active,
  (active) => {
    if (active) return;
    adding.value = null;
    openTaskId.value = null;
    disarm();
  },
);

/** Terugknop binnen de dagweergave; `false` = niets meer te doen (de pagina gaat verder). */
function handleBack(): boolean {
  if (adding.value) {
    adding.value = null;
    return true;
  }
  if (armedId.value) {
    disarm();
    return true;
  }
  if (!isToday.value) {
    goToday();
    return true;
  }
  return false;
}
defineExpose({ handleBack, openDate });

// --- Slepen (LST-0043) ---

const dayIds = computed(() => dayTasks.value.map((t) => t.id));
const unassignedIds = computed(() => unassigned.value.map((t) => t.id));
const findShown = (id: string): Task | undefined =>
  dayTasks.value.find((t) => t.id === id) ??
  unassigned.value.find((t) => t.id === id);

const inCache = (id: string): boolean => tasks.value.some((t) => t.id === id);

function dropAction(fromId: string, target: DropTarget) {
  const task = findShown(fromId);
  if (!task) return null;
  const action = planTaskDrop({
    taskId: task.id,
    completed: task.completedAt !== null,
    plannedDate: task.plannedDate,
    zone: target.zone,
    overId: target.overId,
    dayIds: dayIds.value,
    unassignedIds: unassignedIds.value,
    shownDate: shownDate.value,
    today: today.value,
  });
  // Een dag van vóór het 90-dagenvenster staat alleen in `olderDays`, niet
  // in de cache: `reorderTasks` kan die volgorde niet bewaren, dus daar licht
  // ook niets op.
  if (action?.kind === "reorder" && !action.ids.every((id) => inCache(id))) {
    return null;
  }
  return action;
}

/** Na een drop op een pijl: die pijl licht even op. */
const flashZone = ref<"prev" | "next" | null>(null);
let flashTimer: ReturnType<typeof setTimeout> | null = null;
/** Voor schermlezers: waar de taak naartoe ging (de rij verdwijnt uit beeld). */
const dropStatus = ref("");

function onDrop(fromId: string, target: DropTarget): void {
  const action = dropAction(fromId, target);
  if (!action) return;
  if (action.kind === "reorder") {
    reorderTasks(action.ids);
    return;
  }
  if (action.kind === "move") {
    if (!moveTask(fromId, action.plannedDate, action.orderIds).ok) return;
    dropStatus.value = action.plannedDate
      ? `Verplaatst naar ${formatDayLabel(action.plannedDate, today.value)}`
      : "Verplaatst naar Niet ingepland";
    return;
  }
  if (!moveTaskToDate(fromId, action.date).ok) return;
  dropStatus.value = `Verplaatst naar ${formatDayLabel(action.date, today.value)}`;
  flashZone.value = target.zone === "prev" ? "prev" : "next";
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    flashZone.value = null;
    flashTimer = null;
  }, ARROW_FLASH_MS);
}

const {
  draggingId,
  target: dropTarget,
  ghost,
  ghostStyle,
  onHandlePointerDown,
  cancel: cancelDrag,
  dispose: disposeDrag,
} = useDragMove({
  accepts: (fromId, target) => dropAction(fromId, target) !== null,
  onDrop,
});
onBeforeUnmount(() => {
  disposeDrag();
  if (flashTimer) clearTimeout(flashTimer);
});
watch(
  () => props.active,
  (active) => {
    if (!active) cancelDrag();
  },
);

// Elke sleep begint met een lege melding: een tweede drop naar dezelfde dag
// verandert de tekst dan wel, en de live region meldt hem opnieuw.
watch(draggingId, (id) => {
  if (id) dropStatus.value = "";
});

const draggedTask = computed(() =>
  draggingId.value ? (findShown(draggingId.value) ?? null) : null,
);

/** Neemt deze zone de gesleepte taak aan (achteraan, of op een rij)? */
function zoneAccepts(zone: TaskDropZone): boolean {
  const from = draggingId.value;
  if (!from) return false;
  const ids = zone === "day" ? dayIds.value : unassignedIds.value;
  if ((zone === "day" || zone === "unassigned") && ids.includes(from)) {
    // Herschikken binnen het eigen blok (niet op een dag buiten de cache).
    return ids.length > 1 && ids.every(inCache);
  }
  return dropAction(from, { zone, overId: null }) !== null;
}

/** Attributen van een zone: doel tijdens een sleep, actief als hij eronder hangt (achteraan). */
function zoneAttrs(zone: TaskDropZone) {
  const target = dropTarget.value;
  return {
    "data-drop-zone": zone,
    "data-drop-target": zoneAccepts(zone) || undefined,
    "data-drop-active":
      (target?.zone === zone && target.overId === null) || undefined,
    "data-flash": flashZone.value === zone || undefined,
  };
}

/** De oranje lijn op een rij: binnen het eigen blok als bij items, uit het andere blok erboven. */
function rowDropSide(task: Task, ids: readonly string[]): DropSide | null {
  const target = dropTarget.value;
  const from = draggingId.value;
  if (!target || !from || target.overId !== task.id) return null;
  return ids.includes(from) ? dropSide(ids, from, task.id) : "before";
}

/** Boven een pijl wordt de kopie doorzichtig, zodat de gevulde pijl zichtbaar blijft (onder een vinger). */
const overArrow = computed(
  () => dropTarget.value?.zone === "prev" || dropTarget.value?.zone === "next",
);

/**
 * Pijlen als doel (keuze A): een oranje ring zolang ze de taak aannemen,
 * gevuld als hij erboven hangt, en heel even gevuld na de drop (keuze E).
 */
const arrowClasses =
  "transition-[background-color,border-color,color,box-shadow] duration-180 ease-[ease] data-drop-target:border-accent data-drop-target:text-accent data-drop-target:ring-2 data-drop-target:ring-accent-line data-drop-active:bg-accent data-drop-active:text-on-accent data-flash:border-accent data-flash:bg-accent data-flash:text-on-accent";

/** Een blok als doel, achteraan (keuze D): gestippelde oranje omlijning. */
const zoneClasses =
  "rounded-md outline-offset-4 data-drop-active:outline-2 data-drop-active:outline-accent data-drop-active:outline-dashed";

/**
 * De ruimte onder de dagkop (`mb-4`) en die tussen de twee blokken (`mt-9`)
 * horen tijdens een sleep bij de dag: vooraan en achteraan (LST-0153).
 * Onzichtbaar en buiten de omlijning. Alleen tijdens een sleep: anders pakken
 * ze een tik af van de knoppen ernaast.
 */
const dayGapClasses =
  "relative before:absolute before:inset-x-0 before:bottom-full before:h-4 before:content-[''] after:absolute after:inset-x-0 after:top-full after:h-9 after:content-['']";

const dayLoading = computed(() => olderState.value === "loading");
/** Zonder aantal tot de taken een keer zijn opgehaald (LST-0077). */
const unassignedHeading = computed(() =>
  tasksKnown.value
    ? `NIET INGEPLAND (${unassigned.value.length})`
    : "NIET INGEPLAND",
);
const showDayEmpty = computed(
  () =>
    dayTasks.value.length === 0 &&
    olderState.value === "idle" &&
    !olderMessage.value,
);

/**
 * De twee blokken, de dag en Niet ingepland, uit één template: de rijen,
 * het blok als doel en de toevoegrij zijn gelijk; kop en meldingen
 * verschillen per blok.
 */
const zones = computed(() => [
  {
    name: "day" as const,
    testid: "day-zone",
    listTestid: "day-list",
    labelledby: "task-day-label",
    tasks: dayTasks.value,
    ids: dayIds.value,
    canAdd: canAddToShownDay.value,
    addTestid: "day-add",
    addLabel: `Nieuwe taak voor ${dayLabel.value}`,
    onAdd: addToShownDay,
  },
  {
    name: "unassigned" as const,
    testid: "unassigned",
    listTestid: "unassigned-list",
    labelledby: "task-unassigned-heading",
    tasks: unassigned.value,
    ids: unassignedIds.value,
    canAdd: true,
    addTestid: "unassigned-add",
    addLabel: "Nieuwe taak, niet ingepland",
    onAdd: addUnassigned,
  },
]);
</script>

<template>
  <section
    aria-label="Taken"
    class="group/tasks"
    :data-dragging="draggingId ? 'true' : undefined"
  >
    <!-- Dagkop over de volle breedte (LST-0051): pijlen aan de randen, de
         dag ertussen in twee regels (`Maandag`, klein `07-12`), de pijlen
         verticaal gecentreerd op dat blok. Daaronder `Terug naar vandaag` (de eigenaar, d15); op vandaag
         is die onzichtbaar en onbereikbaar (`inert`), maar houdt hij zijn
         plek, zodat de taken eronder niet verspringen. -->
    <!-- Tijdens een sleep blijft de dagkop bovenaan (keuze A), zodat de
         pijlen als doel bereikbaar blijven. -->
    <div
      class="mb-4 group-data-dragging/tasks:sticky group-data-dragging/tasks:top-0 group-data-dragging/tasks:z-10 group-data-dragging/tasks:-mt-2 group-data-dragging/tasks:bg-paper group-data-dragging/tasks:pt-2"
      data-testid="day-header"
    >
      <div class="flex items-center gap-2" data-testid="day-row">
        <UiIconButton
          label="Vorige dag"
          :class="arrowClasses"
          v-bind="zoneAttrs('prev')"
          @click="goPrev"
        >
          <svg class="stroke-2" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </UiIconButton>
        <h2
          id="task-day-label"
          ref="dayLabelEl"
          tabindex="-1"
          class="flex min-w-0 flex-1 flex-col items-center text-center"
          data-testid="day-label"
          :aria-label="dayLabel"
          aria-live="polite"
        >
          <span
            class="text-lg leading-[1.25] font-bold tracking-normal"
            data-testid="day-weekday"
            >{{ dayHeader.weekday }}</span
          >
          <span
            class="font-sans text-xs leading-[1.3] font-medium tracking-normal text-muted"
            data-testid="day-date"
            >{{ dayHeader.day }}</span
          >
        </h2>
        <UiIconButton
          label="Volgende dag"
          :class="arrowClasses"
          v-bind="zoneAttrs('next')"
          @click="goNext"
        >
          <svg class="stroke-2" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </UiIconButton>
      </div>
      <div class="flex justify-center">
        <UiButton
          variant="text-muted"
          class="aria-hidden:invisible"
          data-testid="day-today"
          aria-label="Terug naar vandaag"
          :aria-hidden="isToday ? 'true' : undefined"
          :inert="isToday || undefined"
          @click="onToday"
        >
          Terug naar vandaag
        </UiButton>
      </div>
    </div>

    <div
      v-for="zone in zones"
      :key="zone.name"
      :class="[
        zone.name === 'unassigned' ? 'mt-9' : draggingId && dayGapClasses,
        zoneClasses,
      ]"
      v-bind="zoneAttrs(zone.name)"
      :data-testid="zone.testid"
    >
      <UiEyebrow
        v-if="zone.name === 'unassigned'"
        id="task-unassigned-heading"
        class="mb-3"
        data-testid="unassigned-heading"
      >
        {{ unassignedHeading }}
      </UiEyebrow>
      <ul
        class="m-0 list-none p-0"
        :data-testid="zone.listTestid"
        :aria-labelledby="zone.labelledby"
        :aria-busy="zone.name === 'day' && dayLoading ? 'true' : undefined"
      >
        <TaskRow
          v-for="task in zone.tasks"
          :key="task.id"
          :task="task"
          :today="today"
          :armed="isArmed(task.id)"
          :dragging="task.id === draggingId"
          :drop-side="rowDropSide(task, zone.ids)"
          @toggle="toggleTask(task.id)"
          @open="openTaskId = task.id"
          @delete="arm(task.id)"
          @handle-pointerdown="
            (event, row) => onHandlePointerDown(task.id, event, row)
          "
        />
      </ul>
      <template v-if="zone.name === 'day'">
        <p
          v-if="dayLoading"
          class="mx-1 my-3 flex items-center gap-2 text-sm text-muted"
          role="status"
        >
          <UiSpinner />
          Laden…
        </p>
        <p
          v-else-if="olderMessage"
          class="mx-1 my-3 text-sm text-muted"
          role="status"
          data-testid="day-message"
        >
          {{ olderMessage }}
        </p>
        <p
          v-else-if="showDayEmpty && !tasksKnown"
          class="mx-1 my-3 text-center text-sm text-muted"
          data-testid="day-fetching"
        >
          {{ TASKS_LOADING }}
        </p>
        <p
          v-else-if="showDayEmpty"
          class="mx-1 my-3 text-sm text-empty"
          data-testid="day-empty"
        >
          Niets gepland.
        </p>
      </template>
      <p
        v-else-if="unassigned.length === 0 && !tasksKnown"
        class="mx-1 my-3 text-center text-sm text-muted"
        data-testid="unassigned-fetching"
      >
        {{ TASKS_LOADING }}
      </p>
      <p
        v-else-if="unassigned.length === 0"
        class="mx-1 my-3 text-sm text-empty"
        data-testid="unassigned-empty"
      >
        Alles is ingepland.
      </p>
      <TaskAddRow
        v-if="zone.canAdd"
        :data-testid="zone.addTestid"
        :label="zone.addLabel"
        :open="addOpen(zone.name)"
        @update:open="setAddOpen(zone.name, $event)"
        @add="zone.onAdd"
      />
    </div>

    <p class="sr-only" role="status" data-testid="drag-status">
      {{ dropStatus }}
    </p>

    <!-- Zwevende kopie van de gesleepte taak (§8.15); geen klikdoel. -->
    <Teleport to="body">
      <ul
        v-if="ghost && draggedTask"
        class="pointer-events-none fixed z-60 m-0 origin-[24px_50%] scale-103 rotate-[1.5deg] p-0 transition-opacity duration-180 data-over-arrow:opacity-45 motion-reduce:scale-100 motion-reduce:rotate-none"
        data-drag-ghost
        :data-over-arrow="overArrow || undefined"
        :style="ghostStyle"
        aria-hidden="true"
        inert
      >
        <TaskRow :task="draggedTask" :today="today" ghost />
      </ul>
    </Teleport>

    <TaskDetailDialog
      v-if="openTask"
      :task="openTask"
      @close="openTaskId = null"
    />
  </section>
</template>
