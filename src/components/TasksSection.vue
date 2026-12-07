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
import { useTaskDay } from "../composables/useTaskDay";
import { useTasks } from "../composables/useTasks";
import { useToday } from "../composables/useToday";
import { formatDayHeader, formatDayLabel } from "../lib/taskFormat";
import TaskAddRow from "./TaskAddRow.vue";
import TaskDetailDialog from "./TaskDetailDialog.vue";
import TaskRow from "./TaskRow.vue";
import UiButton from "./ui/UiButton.vue";
import UiEyebrow from "./ui/UiEyebrow.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiSpinner from "./ui/UiSpinner.vue";

/**
 * De dagweergave van één takenlijst (LST-0041, research 05 §3), op de pagina
 * van die lijst (LST-0051): één dag met pijlen en `Vandaag`, en daaronder
 * altijd Niet ingepland. Toevoegen aan
 * de getoonde dag of aan Niet ingepland, afvinken, en verwijderen met de
 * twee-staps knop (§8.6).
 *
 * `TodoListDetailView` geeft de terugknop door via `handleBack` (§8.13): eerst een open
 * veld, dan een gewapende knop, dan terug naar vandaag. Tikken op een taak
 * opent het detailvenster (`TaskDetailDialog`, LST-0042); dat sluit zelf
 * via `UiDialog`, dus de terugknop gaat eerst naar hem.
 */
const props = defineProps<{
  /** Is de sectie zichtbaar? Zo niet, dan vervallen open veld en bevestiging. */
  active: boolean;
  /** De getoonde takenlijst (LST-0050); de pagina van die lijst geeft hem mee. */
  todoListId: string;
}>();

const { toggleTask, deleteTask } = useTasks();
const { startClock } = useToday();
const {
  shownDate,
  today,
  isToday,
  goPrev,
  goNext,
  goToday,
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
 * `< Vandaag` wordt onbereikbaar zodra vandaag getoond wordt: de focus gaat
 * dan naar de dagkop, anders valt hij terug op `<body>`.
 */
function onToday(): void {
  goToday();
  void nextTick(() => dayLabelEl.value?.focus());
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
defineExpose({ handleBack });

const dayLoading = computed(() => olderState.value === "loading");
const showDayEmpty = computed(
  () =>
    dayTasks.value.length === 0 &&
    olderState.value === "idle" &&
    !olderMessage.value,
);
</script>

<template>
  <section aria-label="Taken">
    <!-- Dagkop over de volle breedte (LST-0051): pijlen aan de randen, de
         dag ertussen in twee regels (`Maandag`, klein `07-12`), de pijlen
         verticaal gecentreerd op dat blok. Daaronder `< Vandaag`; op vandaag
         is die onzichtbaar en onbereikbaar (`inert`), maar houdt hij zijn
         plek, zodat de taken eronder niet verspringen. -->
    <div class="mb-4" data-testid="day-header">
      <div class="flex items-center gap-2" data-testid="day-row">
        <UiIconButton label="Vorige dag" @click="goPrev">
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
            class="text-lg leading-[1.25] font-bold"
            data-testid="day-weekday"
            >{{ dayHeader.weekday }}</span
          >
          <span
            class="font-sans text-xs leading-[1.3] font-medium tracking-normal text-muted"
            data-testid="day-date"
            >{{ dayHeader.day }}</span
          >
        </h2>
        <UiIconButton label="Volgende dag" @click="goNext">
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
          <template #icon>
            <svg
              class="w-[21px] stroke-2"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </template>
          Vandaag
        </UiButton>
      </div>
    </div>

    <ul
      class="m-0 list-none p-0"
      data-testid="day-list"
      aria-labelledby="task-day-label"
      :aria-busy="dayLoading ? 'true' : undefined"
    >
      <TaskRow
        v-for="task in dayTasks"
        :key="task.id"
        :task="task"
        :today="today"
        :armed="isArmed(task.id)"
        @toggle="toggleTask(task.id)"
        @open="openTaskId = task.id"
        @delete="arm(task.id)"
      />
    </ul>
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
      v-else-if="showDayEmpty"
      class="mx-1 my-3 text-sm text-empty"
      data-testid="day-empty"
    >
      Niets gepland.
    </p>
    <TaskAddRow
      v-if="canAddToShownDay"
      data-testid="day-add"
      :label="`Nieuwe taak voor ${dayLabel}`"
      :open="addOpen('day')"
      @update:open="setAddOpen('day', $event)"
      @add="addToShownDay"
    />

    <div class="mt-9" data-testid="unassigned">
      <UiEyebrow
        id="task-unassigned-heading"
        class="mb-3"
        data-testid="unassigned-heading"
      >
        NIET INGEPLAND ({{ unassigned.length }})
      </UiEyebrow>
      <ul
        class="m-0 list-none p-0"
        data-testid="unassigned-list"
        aria-labelledby="task-unassigned-heading"
      >
        <TaskRow
          v-for="task in unassigned"
          :key="task.id"
          :task="task"
          :today="today"
          :armed="isArmed(task.id)"
          @toggle="toggleTask(task.id)"
          @open="openTaskId = task.id"
          @delete="arm(task.id)"
        />
      </ul>
      <p
        v-if="unassigned.length === 0"
        class="mx-1 my-3 text-sm text-empty"
        data-testid="unassigned-empty"
      >
        Alles is ingepland.
      </p>
      <TaskAddRow
        data-testid="unassigned-add"
        label="Nieuwe taak, niet ingepland"
        :open="addOpen('unassigned')"
        @update:open="setAddOpen('unassigned', $event)"
        @add="addUnassigned"
      />
    </div>

    <TaskDetailDialog
      v-if="openTask"
      :task="openTask"
      @close="openTaskId = null"
    />
  </section>
</template>
