<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { useArmedConfirm } from "../composables/useArmedConfirm";
import { useAuth } from "../composables/useAuth";
import { flushBeforeSignOut } from "../composables/useSync";
import { registerBackHandler } from "../composables/useBackNavigation";
import { useDragReorder } from "../composables/useDragReorder";
import { useLists } from "../composables/useLists";
import { useTodoLists } from "../composables/useTodoLists";
import { MAX_TITLE_LENGTH } from "../lib/titleSize";
import ConfirmDeleteDialog from "./ConfirmDeleteDialog.vue";
import ListCard from "./ListCard.vue";
import SyncIndicator from "./SyncIndicator.vue";
import TasksSection from "./TasksSection.vue";
import UiButton from "./ui/UiButton.vue";
import UiDialog from "./ui/UiDialog.vue";
import UiInput from "./ui/UiInput.vue";
import UiAccentLine from "./ui/UiAccentLine.vue";
import UiEyebrow from "./ui/UiEyebrow.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import type { List } from "../types/app";

const { user, signOut } = useAuth();
const {
  lists,
  activeListId,
  activeSection,
  setActiveList,
  setActiveSection,
  createNewList,
  reorderLists,
  deleteList,
} = useLists();

/**
 * Tijdelijk (LST-0051): Taken toont de dagweergave van de eerste takenlijst,
 * of zonder takenlijst een knop die er een maakt. Die knop pas als de lijsten
 * bekend zijn (cache of gelukte pull): op een leeg apparaat vóór de eerste
 * sync zou hij een tweede `Taken` naast die op de server maken. LST-0051
 * vervangt dit door het takenoverzicht en een eigen pagina per takenlijst.
 */
const { todoLists, todoListsKnown, createTodoList } = useTodoLists();
const bridgeTodoListId = computed(() => todoLists.value[0]?.id ?? null);

const accountOpen = ref(false);
const accountRef = ref<HTMLElement | null>(null);
const accountButtonRef = ref<InstanceType<typeof UiIconButton> | null>(null);
const newListTitle = ref("");
const newListOpen = ref(false);
const deleteTarget = ref<List | null>(null);
const tasksSection = ref<InstanceType<typeof TasksSection> | null>(null);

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

function onDocumentClick(event: MouseEvent): void {
  if (accountRef.value && !accountRef.value.contains(event.target as Node)) {
    accountOpen.value = false;
  }
}

function onDocumentKeydown(event: KeyboardEvent): void {
  // ESC sluit het menu en zet de focus terug op de accountknop (E4).
  if (event.key === "Escape" && accountOpen.value) {
    accountOpen.value = false;
    accountButtonRef.value?.focus();
  }
}
/**
 * Android-terugknop (§8.13): het menu, dan de Taken-toestand (open veld,
 * gewapende knop, andere dag → vandaag), dan Taken → Lijstjes. Een open
 * dialoog gaat zelf voor (UiDialog). De Taken-stappen vraagt HomeView aan
 * `TasksSection`, zodat de volgorde vastligt.
 */
function onBack(): boolean {
  if (activeListId.value) return false; // het overzicht is niet zichtbaar
  if (accountOpen.value) {
    accountOpen.value = false;
    return true;
  }
  if (activeSection.value === "tasks") {
    if (tasksSection.value?.handleBack()) return true;
    setActiveSection("lists");
    return true;
  }
  return false;
}

let offBack: (() => void) | null = null;
onMounted(() => {
  document.addEventListener("click", onDocumentClick);
  document.addEventListener("keydown", onDocumentKeydown);
  offBack = registerBackHandler(onBack);
});
onBeforeUnmount(() => {
  document.removeEventListener("click", onDocumentClick);
  document.removeEventListener("keydown", onDocumentKeydown);
  offBack?.();
});

function toggleAccount(): void {
  accountOpen.value = !accountOpen.value;
}

function openNewListDialog(): void {
  accountOpen.value = false;
  newListOpen.value = true;
}

function onCreateList(): void {
  const listId = createNewList(newListTitle.value);
  newListTitle.value = "";
  newListOpen.value = false;
  if (listId) setActiveList(listId);
}

function openList(list: List): void {
  setActiveList(list.id);
}

function requestDelete(list: List): void {
  deleteTarget.value = list;
}

function onConfirmDelete(): void {
  const target = deleteTarget.value;
  if (target) deleteList(target.id);
  deleteTarget.value = null;
}

// --- Uitloggen (§7.3): uitloggen wist de outbox, dus eerst alles versturen. ---
// Blijven er wijzigingen achter (offline of fout), dan wordt de knop gewapend
// met de twee-staps bevestiging van §8.6; pas de tweede klik logt uit.
const LOGOUT_KEY = "logout";
const loggingOut = ref(false);
const {
  arm: armLogout,
  disarm: disarmLogout,
  isArmed: isLogoutArmed,
  dispose: disposeLogoutConfirm,
} = useArmedConfirm(() => void doSignOut());
onBeforeUnmount(disposeLogoutConfirm);

// Menu dicht → bevestiging vervalt.
watch(accountOpen, (open) => {
  if (!open) disarmLogout();
});

async function doSignOut(): Promise<void> {
  accountOpen.value = false;
  await signOut();
}

async function onLogout(): Promise<void> {
  if (loggingOut.value) return;
  if (isLogoutArmed(LOGOUT_KEY)) {
    armLogout(LOGOUT_KEY); // tweede klik: toch uitloggen
    return;
  }
  loggingOut.value = true;
  const safe = await flushBeforeSignOut();
  loggingOut.value = false;
  if (safe) await doSignOut();
  else armLogout(LOGOUT_KEY);
}

/** Accountmenu (§8.8): paneel en menu-items. Uitloggen gewapend volgt §8.6. */
const menu = {
  panel:
    "absolute top-12 right-0 z-5 grid w-[210px] gap-1 rounded-lg border border-line bg-surface p-3 shadow-md",
  action:
    "rounded-sm px-2 py-[10px] text-left hover:bg-accent-soft hover:text-accent-dark",
  add: "text-sm font-bold text-accent",
  /* Ruimte en een dunne lijn tussen '+ Nieuw lijstje' en het Account-blok. */
  divider: "mx-2 mt-[10px] border-t border-line pt-[10px]",
  email: "overflow-hidden px-2 pt-[2px] pb-1 text-xs text-ellipsis text-muted",
  note: "mx-2 mt-1 text-xs leading-[1.4] text-accent-dark",
  logout:
    "text-xs text-muted disabled:cursor-default disabled:opacity-60 aria-pressed:bg-accent aria-pressed:font-bold aria-pressed:text-white aria-pressed:hover:bg-accent-dark aria-pressed:hover:text-white",
} as const;

// --- Slepen (lijsten herschikken, §8.15): pointer-events + zwevende kopie ---
const {
  draggingId,
  overId,
  side,
  ghost,
  onHandlePointerDown,
  dispose: disposeDrag,
} = useDragReorder({
  ids: () => lists.value.map((list) => list.id),
  onReorder: reorderLists,
});
onBeforeUnmount(disposeDrag);

const draggedList = computed(() =>
  lists.value.find((list) => list.id === draggingId.value),
);
const ghostStyle = computed(() =>
  ghost.value
    ? {
        left: `${ghost.value.left}px`,
        top: `${ghost.value.top}px`,
        width: `${ghost.value.width}px`,
      }
    : {},
);
</script>

<template>
  <section class="animate-fade">
    <!-- Op Taken staat `< Vandaag` direct onder de kop, op dezelfde afstand
         als `< Alle lijstjes` onder de titel van een lijst (§8.18). -->
    <header
      class="mb-9 data-[section=tasks]:mb-[18px]"
      :data-section="activeSection"
    >
      <!-- De titel deelt zijn rij alleen met de accountknop; de sectieknop en
           de pill staan in de rij van de streep eronder, zodat een
           uitklappende pill de titel nooit smaller maakt (§7.4). -->
      <div
        class="flex items-start justify-between gap-4"
        data-testid="title-row"
      >
        <!-- Ruimte onder het h1 houdt de descender van de 'j' heel (§8.10). -->
        <h1
          class="min-w-0 overflow-hidden pb-[9px] text-ellipsis whitespace-nowrap"
        >
          {{ onTasks ? "Mijn taken" : "Mijn lijstjes" }}
        </h1>
        <div ref="accountRef" class="relative flex items-center gap-[14px]">
          <UiIconButton
            ref="accountButtonRef"
            label="Account en acties"
            :aria-expanded="accountOpen"
            aria-controls="account-panel"
            @click="toggleAccount"
          >
            <svg class="stroke-[1.7]" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </UiIconButton>
          <div id="account-panel" :class="menu.panel" :hidden="!accountOpen">
            <button
              :class="[menu.action, menu.add]"
              type="button"
              data-testid="new-list"
              @click="openNewListDialog"
            >
              + Nieuw lijstje
            </button>
            <div :class="menu.divider">
              <UiEyebrow>Account</UiEyebrow>
            </div>
            <span :class="menu.email">{{ user?.email }}</span>
            <p
              v-if="isLogoutArmed(LOGOUT_KEY)"
              :class="menu.note"
              role="status"
            >
              Niet alle wijzigingen zijn verstuurd. Ze gaan verloren als je nu
              uitlogt.
            </p>
            <button
              :class="[menu.action, menu.logout]"
              type="button"
              data-testid="logout"
              :disabled="loggingOut"
              :aria-pressed="isLogoutArmed(LOGOUT_KEY) ? 'true' : 'false'"
              :aria-label="
                isLogoutArmed(LOGOUT_KEY)
                  ? 'Bevestigen: toch uitloggen, niet-verstuurde wijzigingen gaan verloren'
                  : undefined
              "
              @click="onLogout"
            >
              {{
                loggingOut
                  ? "Versturen…"
                  : isLogoutArmed(LOGOUT_KEY)
                    ? "Toch uitloggen"
                    : "Uitloggen"
              }}
            </button>
          </div>
        </div>
      </div>
      <!-- De oranje streep van de lijstpagina staat waar het kopje
           OVERZICHT stond, met de sectieknop ernaast; de pill houdt zijn
           plek rechts (§7.4, LST-0041). De rij is zo hoog als de streep:
           knop en pill steken er gelijk boven en onder uit. Met `mt-[5px]`
           staat de streep op dezelfde hoogte als onder de titel van een lijst
           (het titelveld daar is 5px hoger dan dit h1), en `< Vandaag` dus op
           de plek van `< Alle lijstjes` (§8.18). -->
      <div
        class="mt-[5px] flex h-[3px] items-center justify-between gap-4"
        data-testid="rule-row"
      >
        <div class="flex min-w-0 items-center gap-3">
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
      <!-- Tijdelijk (LST-0051): de eerste takenlijst, of er een maken. -->
      <TasksSection
        v-if="bridgeTodoListId"
        ref="tasksSection"
        :todo-list-id="bridgeTodoListId"
        :active="activeSection === 'tasks' && !activeListId"
      />
      <div
        v-else
        class="mt-9 rounded-xl border border-dashed border-line-dashed px-[25px] py-[40px] text-center"
        data-testid="todo-lists-empty"
      >
        <template v-if="todoListsKnown">
          <p class="mb-[14px] text-muted">Nog geen takenlijst.</p>
          <UiButton variant="text" @click="createTodoList('Taken')">
            Takenlijst maken
          </UiButton>
        </template>
        <p v-else class="text-muted">Takenlijsten ophalen…</p>
      </div>
    </div>

    <div v-show="activeSection === 'lists'" id="section-panel-lists">
      <div class="grid grid-cols-2 gap-[14px] max-sm:grid-cols-1">
        <ListCard
          v-for="list in lists"
          :key="list.id"
          :list="list"
          :dragging="list.id === draggingId"
          :drop-side="list.id === overId ? side : null"
          @open="openList(list)"
          @delete="requestDelete(list)"
          @handle-pointerdown="
            (event, card) => onHandlePointerDown(list.id, event, card)
          "
        />
      </div>

      <!-- Zwevende kopie van de gesleepte kaart (§8.15); geen klikdoel. -->
      <Teleport to="body">
        <div
          v-if="ghost && draggedList"
          class="pointer-events-none fixed z-60 origin-[24px_50%] scale-[1.03] rotate-[1.5deg] motion-reduce:scale-none motion-reduce:rotate-none"
          :style="ghostStyle"
          data-drag-ghost
          aria-hidden="true"
          inert
        >
          <ListCard :list="draggedList" ghost />
        </div>
      </Teleport>

      <div
        v-if="lists.length === 0"
        class="rounded-xl border border-dashed border-line-dashed px-[25px] py-[72px] text-center"
      >
        <div
          class="mx-auto mb-[17px] grid size-[46px] place-items-center rounded-pill bg-accent-soft text-2xl text-accent"
        >
          +
        </div>
        <h2>Nog geen lijstjes</h2>
        <p
          class="mx-auto mt-[10px] mb-[18px] max-w-[300px] leading-[1.55] text-muted"
        >
          Maak je eerste lijstje en houd alles heerlijk overzichtelijk.
        </p>
        <UiButton variant="text" @click="openNewListDialog">
          Maak een lijstje
        </UiButton>
      </div>
    </div>

    <UiDialog v-model:open="newListOpen" closable @submit="onCreateList">
      <template #eyebrow>NIEUW LIJSTJE</template>
      <template #title>Hoe heet het lijstje?</template>
      <UiInput
        v-model="newListTitle"
        variant="underline"
        type="text"
        :maxlength="MAX_TITLE_LENGTH"
        placeholder="Bijvoorbeeld: Boodschappen"
        autocomplete="off"
        autofocus
        aria-label="Naam van het lijstje"
      />
      <UiButton type="submit" block class="mt-[25px]">
        Maak lijstje
        <template #trailing>&#8594;</template>
      </UiButton>
    </UiDialog>

    <ConfirmDeleteDialog
      v-if="deleteTarget"
      :list="deleteTarget"
      @close="deleteTarget = null"
      @confirm="onConfirmDelete"
    />
  </section>
</template>
