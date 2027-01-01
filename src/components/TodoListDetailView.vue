<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

import { registerBackHandler } from "../composables/useBackNavigation";
import { useLists } from "../composables/useLists";
import { useTasks } from "../composables/useTasks";
import { useTodoLists } from "../composables/useTodoLists";
import { countOpenTasks, openTasksText } from "../lib/openTasks";
import type { TodoTab } from "../types/app";
import EditableTitle from "./EditableTitle.vue";
import SyncIndicator from "./SyncIndicator.vue";
import TaskCalendar from "./TaskCalendar.vue";
import TasksSection from "./TasksSection.vue";
import UiButton from "./ui/UiButton.vue";
import UiSegmented from "./ui/UiSegmented.vue";

/**
 * De pagina van één takenlijst (LST-0051), zoals de pagina van een lijst
 * (`ListDetailView`): de naam als titel (hernoemen zoals een lijst), dan
 * `< Mijn taken` op de plek van `< Alle lijstjes`. Geen sectieknop. Boven de
 * pill staat het aantal open taken, zoals op de kaart (LST-0074).
 *
 * Daaronder de keuze `Overzicht | Per dag` (LST-0088): de kalender
 * (`TaskCalendar`) of de dagweergave met Niet ingepland (`TasksSection`). Beide
 * blijven gemount zolang de lijst open is, zodat wisselen de getoonde dag en
 * de periode laat staan; de verborgen weergave is niet `active`. `useLists`
 * onthoudt de laatst gebruikte (§8.13).
 */
const { activeTodoListId, activeTodoTab, setActiveTodoList, setActiveTodoTab } =
  useLists();
const { todoLists, todoListsKnown, renameTodoList } = useTodoLists();

const todoList = computed(() =>
  todoLists.value.find((list) => list.id === activeTodoListId.value),
);

const { tasks, tasksKnown } = useTasks();
const openText = computed(() =>
  openTasksText(
    tasksKnown.value
      ? (countOpenTasks(tasks.value).get(activeTodoListId.value ?? "") ?? 0)
      : null,
  ),
);

/** Leeg of ongeldig: `EditableTitle` zet de oude titel terug. */
function saveTitle(draft: string): boolean {
  const list = todoList.value;
  if (!list) return true;
  const title = draft.trim();
  return title ? renameTodoList(list.id, title).ok : false;
}

function goBack(): void {
  setActiveTodoList(null);
}

const TABS: readonly { value: TodoTab; label: string }[] = [
  { value: "overview", label: "Overzicht" },
  { value: "day", label: "Per dag" },
];

const tasksSection = ref<InstanceType<typeof TasksSection> | null>(null);
const taskCalendar = ref<InstanceType<typeof TaskCalendar> | null>(null);

/**
 * `Open deze dag` op het Overzicht: Per dag, op die datum. Eerst wisselen:
 * `openDate` geeft de dagkop de focus, en dat kan pas als hij getoond is.
 */
function openDay(date: string): void {
  setActiveTodoTab("day");
  tasksSection.value?.openDate(date);
}

/**
 * Android-terugknop (§8.13): eerst de getoonde weergave (Per dag: open veld,
 * gewapende knop, andere dag → vandaag; Overzicht: gewapende knop, dan deze
 * week met vandaag gekozen), dan naar het takenoverzicht. Een open dialoog
 * gaat zelf voor (UiDialog).
 */
function onBack(): boolean {
  if (!activeTodoListId.value) return false;
  const view = activeTodoTab.value === "overview" ? taskCalendar : tasksSection;
  if (view.value?.handleBack()) return true;
  goBack();
  return true;
}

let offBack: (() => void) | null = null;
onMounted(() => {
  offBack = registerBackHandler(onBack);
});
onBeforeUnmount(() => {
  offBack?.();
});
</script>

<template>
  <section class="animate-fade">
    <template v-if="activeTodoListId">
      <EditableTitle
        v-if="todoList"
        :key="todoList.id"
        :title="todoList.title"
        label="Naam van de takenlijst"
        :save="saveTitle"
      />

      <header
        class="mb-[25px] flex items-center justify-between gap-4"
        data-testid="back-row"
      >
        <UiButton
          variant="text-muted"
          class="whitespace-nowrap"
          @click="goBack"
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
          Mijn taken
        </UiButton>
        <!-- Het aantal ligt los boven de pill, zodat niets verschuift; het
             klikvlak van de pill eronder blijft heel. -->
        <div class="relative min-w-0 flex-1">
          <p
            v-if="todoList"
            class="pointer-events-none absolute right-0 bottom-full mb-0.5 text-sm whitespace-nowrap text-muted"
            data-testid="open-count"
          >
            {{ openText }}
          </p>
          <SyncIndicator />
        </div>
      </header>

      <template v-if="todoList">
        <UiSegmented
          :model-value="activeTodoTab"
          label="Weergave van de takenlijst"
          :options="TABS"
          class="mb-5.5"
          data-testid="todo-tab"
          @update:model-value="setActiveTodoTab"
        />
        <!-- `key`: een andere takenlijst begint in beide weergaven weer op
             vandaag, zonder open veld of gewapende knop van de vorige.
             `animate-fade` begint opnieuw zodra `v-show` een weergave toont. -->
        <div :key="todoList.id">
          <TasksSection
            v-show="activeTodoTab === 'day'"
            class="animate-fade motion-reduce:animate-none"
            ref="tasksSection"
            :todo-list-id="todoList.id"
            :active="activeTodoTab === 'day'"
          />
          <TaskCalendar
            v-show="activeTodoTab === 'overview'"
            class="animate-fade motion-reduce:animate-none"
            ref="taskCalendar"
            :todo-list-id="todoList.id"
            :active="activeTodoTab === 'overview'"
            @open-day="openDay"
          />
        </div>
      </template>
      <p
        v-else-if="!todoListsKnown"
        class="text-center text-sm text-muted"
        data-testid="todo-list-loading"
      >
        Takenlijst ophalen…
      </p>
    </template>
  </section>
</template>
