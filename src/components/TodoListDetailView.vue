<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { registerBackHandler } from "../composables/useBackNavigation";
import { useLists } from "../composables/useLists";
import { useTodoLists } from "../composables/useTodoLists";
import { MAX_TITLE_LENGTH, titleSize } from "../lib/titleSize";
import SyncIndicator from "./SyncIndicator.vue";
import TasksSection from "./TasksSection.vue";
import UiAccentLine from "./ui/UiAccentLine.vue";
import UiButton from "./ui/UiButton.vue";
import UiInput from "./ui/UiInput.vue";

/**
 * De pagina van één takenlijst (LST-0051), zoals de pagina van een lijst
 * (`ListDetailView`): de naam als titel (hernoemen zoals een lijst), dan
 * `< Mijn taken` op de plek van `< Alle lijstjes`, dan de dagweergave en
 * Niet ingepland van deze lijst (`TasksSection`). Geen sectieknop.
 */
const { activeTodoListId, setActiveTodoList } = useLists();
const { todoLists, todoListsKnown, renameTodoList } = useTodoLists();

const todoList = computed(() =>
  todoLists.value.find((list) => list.id === activeTodoListId.value),
);

/** Titel in het veld; volgt de lijst, wordt bij `change` opgeslagen. */
const titleDraft = ref("");
watch(
  () => todoList.value?.title,
  (title) => {
    titleDraft.value = title ?? "";
  },
  { immediate: true },
);
/** Volgt het veld tijdens het typen, zodat de letter meteen meekrimpt (#47). */
const titleDraftSize = computed(() => titleSize(titleDraft.value));

function onTitleChange(): void {
  const list = todoList.value;
  if (!list) return;
  const title = titleDraft.value.trim();
  const result = title ? renameTodoList(list.id, title) : null;
  if (!result?.ok) titleDraft.value = list.title;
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
      <!-- De titel krijgt de hele rij; de pill staat in de rij eronder (§7.4). -->
      <header v-if="todoList" class="mb-[18px]" data-testid="title-row">
        <div class="relative min-w-0">
          <!-- De oranje lijn groeit mee zolang de titel focus heeft. -->
          <UiInput
            v-model="titleDraft"
            variant="bare"
            class="peer w-full pb-[9px] font-display text-4xl font-semibold tracking-[-0.045em] text-ellipsis data-[title-size=md]:text-3xl data-[title-size=sm]:text-2xl max-sm:text-3xl max-sm:data-[title-size=md]:text-2xl max-sm:data-[title-size=sm]:text-xl"
            type="text"
            :maxlength="MAX_TITLE_LENGTH"
            :data-title-size="titleDraftSize"
            aria-label="Naam van de takenlijst"
            @change="onTitleChange"
          />
          <UiAccentLine grow class="absolute bottom-0 left-0" />
        </div>
      </header>

      <header
        class="mb-[25px] flex items-center justify-between gap-4"
        data-testid="back-row"
      >
        <UiButton variant="text-muted" @click="goBack">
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
        <SyncIndicator />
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
