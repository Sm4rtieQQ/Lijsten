<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { useArmedConfirm } from "../composables/useArmedConfirm";
import { useAuth } from "../composables/useAuth";
import { flushBeforeSignOut } from "../composables/useSync";
import { registerBackHandler } from "../composables/useBackNavigation";
import { useDragReorder } from "../composables/useDragReorder";
import { useLists } from "../composables/useLists";
import { useTheme } from "../composables/useTheme";
import { MAX_TITLE_LENGTH } from "../lib/titleSize";
import ConfirmDeleteDialog from "./ConfirmDeleteDialog.vue";
import ListCard from "./ListCard.vue";
import OverviewCreateLink from "./OverviewCreateLink.vue";
import OverviewEmpty from "./OverviewEmpty.vue";
import SyncIndicator from "./SyncIndicator.vue";
import TodoListsOverview from "./TodoListsOverview.vue";
import UiButton from "./ui/UiButton.vue";
import UiDialog from "./ui/UiDialog.vue";
import UiInput from "./ui/UiInput.vue";
import UiAccentLine from "./ui/UiAccentLine.vue";
import UiEyebrow from "./ui/UiEyebrow.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiSegmented from "./ui/UiSegmented.vue";
import type { List } from "../types/app";
import type { ThemePreference } from "../lib/theme";

const { user, signOut } = useAuth();
const {
  lists,
  listsKnown,
  activeListId,
  activeSection,
  activeTodoListId,
  setActiveList,
  setActiveSection,
  createNewList,
  reorderLists,
  deleteList,
} = useLists();

/** Weergave (LST-0053): per toestel, het menu blijft open na een keuze. */
const { preference: themePreference, setThemePreference } = useTheme();
const themeChoice = computed<ThemePreference>({
  get: () => themePreference.value,
  set: setThemePreference,
});
const themeOptions = [
  { value: "light", label: "Licht" },
  { value: "dark", label: "Donker" },
  { value: "system", label: "Systeem" },
] as const;

const accountOpen = ref(false);
const accountRef = ref<HTMLElement | null>(null);
const accountButtonRef = ref<InstanceType<typeof UiIconButton> | null>(null);
const newListTitle = ref("");
const newListOpen = ref(false);
const newListError = ref<string | null>(null);

// De fout verdwijnt zodra de gebruiker verder typt.
watch(newListTitle, () => {
  newListError.value = null;
});
const deleteTarget = ref<List | null>(null);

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
  newListError.value = null;
  newListOpen.value = true;
}

function onCreateList(): void {
  const result = createNewList(newListTitle.value);
  if (!result.ok && result.error) {
    // Een lege of te lange naam: de dialoog blijft open met de melding.
    newListError.value = result.error;
    return;
  }
  newListTitle.value = "";
  newListOpen.value = false;
  if (result.ok) setActiveList(result.id);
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
    "absolute top-12 right-0 z-5 grid w-[232px] gap-1 rounded-lg border border-line bg-surface p-3 shadow-md",
  action:
    "rounded-sm px-2 py-[10px] text-left hover:bg-accent-soft hover:text-accent-dark",
  /* Kopje van een blok; het tweede blok (Account) krijgt een dunne lijn erboven. */
  heading: "mx-2",
  divider: "mx-2 mt-[10px] border-t border-line pt-[10px]",
  email: "overflow-hidden px-2 pt-[2px] pb-1 text-xs text-ellipsis text-muted",
  note: "mx-2 mt-1 text-xs leading-[1.4] text-accent-dark",
  logout:
    "text-xs text-muted disabled:cursor-default disabled:opacity-60 aria-pressed:bg-accent aria-pressed:font-bold aria-pressed:text-on-accent aria-pressed:hover:bg-accent-dark aria-pressed:hover:text-on-accent",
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
    <!-- Beide overzichten hebben dezelfde kop en afstand tot de kaarten
         (LST-0051; `Terug naar vandaag` staat nu in de dagkop van een takenlijst). -->
    <header class="mb-9" :data-section="activeSection">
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
            <div :class="menu.heading">
              <UiEyebrow>Weergave</UiEyebrow>
            </div>
            <UiSegmented
              v-model="themeChoice"
              label="Weergave"
              :options="themeOptions"
              class="mx-2 mt-[6px] mb-1"
              data-testid="theme-setting"
            />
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
           (het titelveld daar is 5px hoger dan dit h1). -->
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
      <TodoListsOverview />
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

      <!-- Met kaarten staat de koppeling eronder (LST-0052); zonder kaarten is
           de knop van de lege staat de koppeling, dus geen tweede. -->
      <!-- Een leeg apparaat vóór de eerste sync weet nog niet of er lijstjes
           zijn: dan geen lege staat die zich daarna vult (LST-0060). -->
      <template v-if="lists.length === 0">
        <OverviewEmpty
          v-if="listsKnown"
          title="Nog geen lijstjes"
          text="Maak je eerste lijstje en houd alles heerlijk overzichtelijk."
          action="Maak een lijstje"
          @create="openNewListDialog"
        />
        <p
          v-else
          class="text-center text-sm text-muted"
          data-testid="lists-loading"
        >
          Lijstjes ophalen…
        </p>
      </template>
      <OverviewCreateLink
        v-else
        data-testid="new-list"
        @click="openNewListDialog"
      >
        + Nieuw lijstje
      </OverviewCreateLink>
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
        :aria-invalid="newListError ? 'true' : undefined"
      />
      <p v-if="newListError" class="mt-2 text-sm text-negative" role="alert">
        {{ newListError }}
      </p>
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
