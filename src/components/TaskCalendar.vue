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
import { useChangedTint } from "../composables/useChangedTint";
import { useTaskCalendar } from "../composables/useTaskCalendar";
import { useTasks } from "../composables/useTasks";
import { useToday } from "../composables/useToday";
import { TASKS_LOADING } from "../lib/openTasks";
import { formatCalendarDay, formatUnassignedLabel } from "../lib/taskFormat";
import TaskDetailDialog from "./TaskDetailDialog.vue";
import TaskRow from "./TaskRow.vue";
import UiButton from "./ui/UiButton.vue";
import UiDayCell from "./ui/UiDayCell.vue";
import UiEyebrow from "./ui/UiEyebrow.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiWeekGrid from "./ui/UiWeekGrid.vue";

/** Zoveel taken staan er onder de kalender; de rest na `Toon alle N`. */
const MAX_ROWS = 8;

/**
 * De kalender van één takenlijst (LST-0086): vijf weken met per dag het aantal
 * open taken of het vinkje, daaronder Niet ingepland, en dan de taken van wat
 * er gekozen is. Rijen afvinken, bewerken (`TaskDetailDialog`) en verwijderen
 * in twee stappen (§8.6), zoals in `TasksSection`; slepen en toevoegen horen
 * bij "Per dag", waar `Open deze dag` naartoe gaat (`open-day`). Wat een
 * synchronisatie net veranderde is kort getint (`useChangedTint`, LST-0087).
 *
 * De ouder geeft de terugknop door via `handleBack` (§8.13): eerst een
 * gewapende knop, dan terug naar deze week met vandaag gekozen. Het
 * detailvenster sluit zelf via `UiDialog`.
 */
const props = defineProps<{
  todoListId: string;
  /** Is de kalender zichtbaar? Zo niet, dan vervallen venster en bevestiging. */
  active: boolean;
}>();

const emit = defineEmits<{ "open-day": [date: string] }>();

const { tasksKnown, toggleTask, deleteTask } = useTasks();
const { startClock } = useToday();
const { changedDays, unassignedChanged, changedTaskIds } = useChangedTint(
  () => props.todoListId,
  () => props.active,
);
const {
  today,
  selectedDay,
  days,
  rangeTitle,
  canGoBack,
  goBack,
  goAhead,
  selectDay,
  selectUnassigned,
  dayTasks,
  unassigned,
  isHome,
  goHome,
} = useTaskCalendar(() => props.todoListId, changedDays);

let stopClock: (() => void) | null = null;
onMounted(() => {
  stopClock = startClock();
});

// --- Bladeren ---

const rangeEl = ref<HTMLElement | null>(null);
const gridEl = ref<InstanceType<typeof UiWeekGrid> | null>(null);

/**
 * Op de oudste pagina gaat de pijl terug uit: de focus gaat dan naar de
 * periode, anders valt hij terug op `<body>`.
 */
function onBackArrow(): void {
  goBack();
  if (!canGoBack.value) void nextTick(() => rangeEl.value?.focus());
}

/** Met de toetsen over de rand van het raster: bladeren, de focus gaat mee. */
async function onGridPage(event: {
  direction: -1 | 1;
  focus: string;
}): Promise<void> {
  if (event.direction < 0) {
    if (!canGoBack.value) return;
    goBack();
  } else goAhead();
  await nextTick();
  gridEl.value?.focusDay(event.focus);
}

// --- De taken van de keuze ---

const rows = computed(() =>
  selectedDay.value === null ? unassigned.value : dayTasks.value,
);
const showAll = ref(false);
const shownRows = computed(() =>
  showAll.value ? rows.value : rows.value.slice(0, MAX_ROWS),
);
watch(selectedDay, () => {
  showAll.value = false;
});

/** Onbekend (`null`) tot de taken een keer zijn opgehaald (LST-0077). */
const unassignedCount = computed(() =>
  tasksKnown.value ? unassigned.value.length : null,
);
const heading = computed(() => {
  const day = selectedDay.value;
  const name =
    day === null
      ? "NIET INGEPLAND"
      : formatCalendarDay(day, today.value).toUpperCase();
  if (!tasksKnown.value) return name;
  const open = rows.value.filter((t) => t.completedAt === null).length;
  return `${name} (${open})`;
});
const moreText = computed(() => {
  if (showAll.value) return "Toon minder";
  return tasksKnown.value ? `Toon alle ${rows.value.length}` : "Toon alle";
});

/** De taak waarvan het detailvenster open is (LST-0042). */
const openTaskId = ref<string | null>(null);
/** Weg uit beide blokken (verwijderd, verhuisd)? Dan sluit het venster (§8.19). */
const openTask = computed(
  () =>
    [...dayTasks.value, ...unassigned.value].find(
      (t) => t.id === openTaskId.value,
    ) ?? null,
);
// Het id mag niet blijven staan, anders opent het venster vanzelf zodra de
// taak terugkomt.
watch(openTask, (task) => {
  if (!task) openTaskId.value = null;
});

const { arm, disarm, isArmed, armedId, dispose } = useArmedConfirm((id) =>
  deleteTask(id),
);
onBeforeUnmount(() => {
  dispose();
  stopClock?.();
});
// Andere keuze, of de gewapende rij verdwijnt → bevestiging vervalt.
watch(shownRows, (shown) => {
  if (!shown.some((t) => t.id === armedId.value)) disarm();
});
watch(
  () => props.active,
  (active) => {
    if (active) return;
    openTaskId.value = null;
    disarm();
  },
);

/** Terugknop binnen de kalender; `false` = niets meer te doen (de pagina gaat verder). */
function handleBack(): boolean {
  if (armedId.value) {
    disarm();
    return true;
  }
  if (!isHome.value) {
    goHome();
    return true;
  }
  return false;
}
defineExpose({ handleBack });
</script>

<template>
  <section aria-label="Kalender">
    <!-- Zelfde kop als de dagkop van `TasksSection`: pijlen aan de randen, de
         periode ertussen in twee regels. -->
    <div class="mb-1 flex items-center gap-2" data-testid="calendar-header">
      <UiIconButton
        label="Vijf weken eerder"
        :disabled="!canGoBack"
        @click="onBackArrow"
      >
        <svg class="stroke-2" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m15 18-6-6 6-6" />
        </svg>
      </UiIconButton>
      <h2
        ref="rangeEl"
        tabindex="-1"
        class="flex min-w-0 flex-1 flex-col items-center text-center"
        aria-live="polite"
        data-testid="calendar-range"
      >
        <span class="text-lg leading-tight font-bold tracking-normal">{{
          rangeTitle
        }}</span>
        <span
          class="font-sans text-xs leading-caption font-medium tracking-normal text-muted"
          >5 weken</span
        >
      </h2>
      <UiIconButton label="Vijf weken later" @click="goAhead">
        <svg class="stroke-2" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m9 18 6-6-6-6" />
        </svg>
      </UiIconButton>
    </div>

    <UiWeekGrid
      ref="gridEl"
      class="mt-2.5"
      :days="days"
      :label="rangeTitle"
      :model-value="selectedDay"
      @update:model-value="(date) => date && selectDay(date)"
      @page="onGridPage"
    />
    <UiDayCell
      variant="wide"
      class="mt-1.5"
      text="Niet ingepland"
      :label="formatUnassignedLabel(unassignedCount)"
      :open="unassignedCount"
      :selected="selectedDay === null"
      :changed="unassignedChanged"
      data-testid="calendar-unassigned"
      @click="selectUnassigned"
    />

    <!-- `key`: een andere keuze is een nieuw paneel, dat rustig verschijnt. -->
    <div
      :key="selectedDay ?? 'unassigned'"
      class="mt-7 animate-fade motion-reduce:animate-none"
      data-testid="calendar-panel"
    >
      <UiEyebrow
        id="calendar-panel-heading"
        class="mb-3"
        data-testid="calendar-heading"
      >
        {{ heading }}
      </UiEyebrow>
      <ul
        v-if="rows.length > 0"
        class="m-0 list-none p-0"
        aria-labelledby="calendar-panel-heading"
      >
        <TaskRow
          v-for="task in shownRows"
          :key="task.id"
          :task="task"
          :today="today"
          :handle="false"
          :changed="changedTaskIds.includes(task.id)"
          :armed="isArmed(task.id)"
          @toggle="toggleTask(task.id)"
          @open="openTaskId = task.id"
          @delete="arm(task.id)"
        />
      </ul>
      <p
        v-else-if="!tasksKnown"
        class="mx-1 my-3 text-center text-sm text-muted"
        data-testid="calendar-fetching"
      >
        {{ TASKS_LOADING }}
      </p>
      <p
        v-else
        class="mx-1 my-3 text-sm text-empty"
        data-testid="calendar-empty"
      >
        {{ selectedDay === null ? "Alles is ingepland." : "Niets gepland." }}
      </p>
      <!-- Knoppen van 44px hoog, zoals `+ Taak toevoegen`: hun klikvlakken
           overlappen elkaar niet. -->
      <div v-if="rows.length > MAX_ROWS" class="mt-1">
        <UiButton
          variant="text"
          size="sm"
          class="min-h-touch px-0.5"
          :aria-expanded="showAll"
          data-testid="calendar-more"
          @click="showAll = !showAll"
        >
          {{ moreText }}
        </UiButton>
      </div>
      <div v-if="selectedDay !== null" class="mt-1">
        <UiButton
          variant="text"
          size="sm"
          class="min-h-touch px-0.5"
          data-testid="calendar-open-day"
          @click="emit('open-day', selectedDay)"
        >
          Open deze dag
        </UiButton>
      </div>
    </div>

    <TaskDetailDialog
      v-if="openTask"
      :task="openTask"
      @close="openTaskId = null"
    />
  </section>
</template>
