<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

import { registerBackHandler } from "../composables/useBackNavigation";
import { useLists } from "../composables/useLists";
import { useTasks } from "../composables/useTasks";
import { useTodoLists } from "../composables/useTodoLists";
import { countOpenTasks, openTasksText } from "../lib/openTasks";
import EditableTitle from "./EditableTitle.vue";
import SyncIndicator from "./SyncIndicator.vue";
import TasksSection from "./TasksSection.vue";
import UiButton from "./ui/UiButton.vue";

/**
 * De pagina van één takenlijst (LST-0051), zoals de pagina van een lijst
 * (`ListDetailView`): de naam als titel (hernoemen zoals een lijst), dan
 * `< Mijn taken` op de plek van `< Alle lijstjes`, dan de dagweergave en
 * Niet ingepland van deze lijst (`TasksSection`). Geen sectieknop. Boven de
 * pill staat het aantal open taken, zoals op de kaart (LST-0074).
 */
const { activeTodoListId, setActiveTodoList } = useLists();
const { todoLists, todoListsKnown, renameTodoList } = useTodoLists();

const todoList = computed(() =>
  todoLists.value.find((list) => list.id === activeTodoListId.value),
);

const { tasks } = useTasks();
const openText = computed(() =>
  openTasksText(
    countOpenTasks(tasks.value).get(activeTodoListId.value ?? "") ?? 0,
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

const tasksSection = ref<InstanceType<typeof TasksSection> | null>(null);

/**
 * Android-terugknop (§8.13): eerst de dagweergave (open veld, gewapende
 * knop, andere dag → vandaag), dan naar het takenoverzicht. Een open dialoog
 * gaat zelf voor (UiDialog).
 */
function onBack(): boolean {
  if (!activeTodoListId.value) return false;
  if (tasksSection.value?.handleBack()) return true;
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

      <!-- `key`: een andere takenlijst begint weer op vandaag, zonder open
           veld of gewapende knop van de vorige. -->
      <TasksSection
        v-if="todoList"
        :key="todoList.id"
        ref="tasksSection"
        :todo-list-id="todoList.id"
        :active="!!activeTodoListId"
      />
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
