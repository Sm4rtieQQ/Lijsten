<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

import { registerBackHandler } from "../composables/useBackNavigation";
import { useLists } from "../composables/useLists";
import AccountMenu from "./AccountMenu.vue";
import ListsOverview from "./ListsOverview.vue";
import SyncIndicator from "./SyncIndicator.vue";
import TodoListsOverview from "./TodoListsOverview.vue";
import UiAccentLine from "./ui/UiAccentLine.vue";
import UiButton from "./ui/UiButton.vue";

/**
 * Het overzicht: de kop (titel, accountmenu, sectieknop, pill) en de twee
 * secties, Lijstjes (`ListsOverview`) en Taken (`TodoListsOverview`).
 */
const { activeListId, activeSection, activeTodoListId, setActiveSection } =
  useLists();

const accountOpen = ref(false);

/**
 * Wisselen tussen Lijstjes en Taken (LST-0041): een knop naast de oranje
 * streep onder de titel, in de stijl van `< Alle lijstjes`, met de titel van
 * de andere sectie (`Mijn taken >` / `Mijn lijstjes >`). Het `aria-label`
 * (`Naar Mijn taken`) bevat de zichtbare tekst en zegt waar hij heen gaat;
 * het houdt de Maestro-markering `Mijn lijstjes` (de titel) bovendien uniek.
 */
const onTasks = computed(() => activeSection.value === "tasks");
function toggleSection(): void {
  setActiveSection(onTasks.value ? "lists" : "tasks");
}

/**
 * Android-terugknop (§8.13): het menu, dan Taken → Lijstjes. Een open
 * dialoog gaat zelf voor (UiDialog); een open lijst of takenlijst handelt
 * zijn eigen pagina af.
 */
function onBack(): boolean {
  // het overzicht is niet zichtbaar
  if (activeListId.value || activeTodoListId.value) return false;
  if (accountOpen.value) {
    accountOpen.value = false;
    return true;
  }
  if (activeSection.value === "tasks") {
    setActiveSection("lists");
    return true;
  }
  return false;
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
    <!-- Beide overzichten hebben dezelfde kop en afstand tot de kaarten
         (LST-0051; `Terug naar vandaag` staat nu in de dagkop van een takenlijst). -->
    <header class="mb-header-gap" :data-section="activeSection">
      <!-- De titel deelt zijn rij alleen met de accountknop; de sectieknop en
           de pill staan in de rij van de streep eronder, zodat een
           uitklappende pill de titel nooit smaller maakt (§7.4). -->
      <div
        class="flex items-start justify-between gap-4"
        data-testid="title-row"
      >
        <!-- Ruimte onder het h1 houdt de descender van de 'j' heel (§8.10). Past
             de titel niet, dan gaat hij naar een tweede regel (LST-0148). -->
        <h1 class="min-w-0 overflow-hidden pb-[9px]">
          {{ onTasks ? "Mijn taken" : "Mijn lijstjes" }}
        </h1>
        <AccountMenu v-model:open="accountOpen" />
      </div>
      <!-- De oranje streep van de lijstpagina staat waar het kopje
           OVERZICHT stond, met de sectieknop ernaast; de pill houdt zijn
           plek rechts (§7.4, LST-0041). De rij is zo hoog als de streep:
           knop en pill steken er gelijk boven en onder uit. Met `mt-[5px]`
           staat de streep op dezelfde hoogte als onder de titel van een lijst
           (het titelveld daar is 5px hoger dan dit h1). De pill krijgt alle
           ruimte naast de knop; `-mr-1.5` telt het lege stuk achter de pijl mee
           (LST-0124). `z-1`: waar de twee elkaar raken wint de knop, ook in een
           browser die een container een eigen laag geeft. -->
      <div
        class="mt-[5px] flex h-[3px] items-center gap-px"
        data-testid="rule-row"
      >
        <div class="relative z-1 -mr-1.5 flex items-center gap-3">
          <UiAccentLine class="flex-none" data-testid="home-rule" />
          <UiButton
            variant="text-muted"
            class="flex-none"
            data-testid="section-toggle"
            :aria-label="onTasks ? 'Naar Mijn lijstjes' : 'Naar Mijn taken'"
            @click="toggleSection"
          >
            {{ onTasks ? "Mijn lijstjes" : "Mijn taken" }}
            <template #trailing>
              <svg
                class="w-[21px] stroke-2"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="m9 18 6-6-6-6" />
              </svg>
            </template>
          </UiButton>
        </div>
        <SyncIndicator />
      </div>
    </header>

    <div v-show="activeSection === 'tasks'" id="section-panel-tasks">
      <TodoListsOverview />
    </div>

    <div v-show="activeSection === 'lists'" id="section-panel-lists">
      <ListsOverview />
    </div>
  </section>
</template>
