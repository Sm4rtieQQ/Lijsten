<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import { useDragReorder } from "../composables/useDragReorder";
import { useLists } from "../composables/useLists";
import { fieldResult, showStorageFull } from "../composables/useStorageNotice";
import { storageWasFull } from "../lib/storage";
import { MAX_TITLE_LENGTH } from "../lib/titleSize";
import type { List } from "../types/app";
import ConfirmDeleteDialog from "./ConfirmDeleteDialog.vue";
import ListCard from "./ListCard.vue";
import NameInput from "./NameInput.vue";
import OverviewCreateLink from "./OverviewCreateLink.vue";
import OverviewEmpty from "./OverviewEmpty.vue";
import UiButton from "./ui/UiButton.vue";
import UiDialog from "./ui/UiDialog.vue";
import UiDragGhost from "./ui/UiDragGhost.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiTextLine from "./ui/UiTextLine.vue";

/**
 * Het lijstenoverzicht: de lijstjes als kaarten, zoals het takenoverzicht
 * (`TodoListsOverview`): dezelfde kaart, lege staat, dialoog voor een nieuw
 * lijstje, slepen (§8.15) en verwijderen na het intypen van de naam (§8.3).
 * Een kaart openen gaat naar de pagina van de lijst (`ListDetailView`).
 */
const {
  lists,
  listsKnown,
  setActiveList,
  createNewList,
  reorderLists,
  deleteList,
} = useLists();

// --- Nieuw lijstje (dialoog) ---
const newListTitle = ref("");
const newListOpen = ref(false);
const newListError = ref<string | null>(null);

// De fout verdwijnt zodra de gebruiker verder typt.
watch(newListTitle, () => {
  newListError.value = null;
});

function openNewListDialog(): void {
  newListError.value = null;
  newListOpen.value = true;
}

function onCreateList(): void {
  const result = fieldResult(() => createNewList(newListTitle.value));
  if (!result.ok && result.error) {
    // Een lege of te lange naam: de dialoog blijft open met de melding.
    newListError.value = result.error;
    return;
  }
  newListTitle.value = "";
  newListOpen.value = false;
  if (result.ok) setActiveList(result.id);
}

// --- Verwijderen (§8.3) ---
const deleteTarget = ref<List | null>(null);
function onConfirmDelete(): void {
  const target = deleteTarget.value;
  // Volle opslag: de dialoog sluit, de lijst blijft en de rode balk zegt waarom.
  if (target && storageWasFull(() => deleteList(target.id))) showStorageFull();
  deleteTarget.value = null;
}

// --- Slepen (lijsten herschikken, §8.15): pointer-events + zwevende kopie ---
const {
  draggingId,
  overId,
  side,
  ghost,
  ghostStyle,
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
</script>

<template>
  <div>
    <div class="grid grid-cols-2 gap-3.5 max-sm:grid-cols-1">
      <ListCard
        v-for="list in lists"
        :key="list.id"
        :list="list"
        :dragging="list.id === draggingId"
        :drop-side="list.id === overId ? side : null"
        @open="setActiveList(list.id)"
        @delete="deleteTarget = list"
        @handle-pointerdown="
          (event, card) => onHandlePointerDown(list.id, event, card)
        "
      />
    </div>

    <!-- Zwevende kopie van de gesleepte kaart (§8.15); geen klikdoel. -->
    <UiDragGhost v-if="ghost && draggedList" :style="ghostStyle">
      <ListCard :list="draggedList" ghost />
    </UiDragGhost>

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
      <UiTextLine v-else tone="loading" data-testid="lists-loading">
        Lijstjes ophalen…
      </UiTextLine>
    </template>
    <OverviewCreateLink
      v-else
      data-testid="new-list"
      @click="openNewListDialog"
    >
      + Nieuw lijstje
    </OverviewCreateLink>

    <UiDialog v-model:open="newListOpen" closable @submit="onCreateList">
      <template #eyebrow>Nieuw lijstje</template>
      <template #title>Hoe heet het lijstje?</template>
      <NameInput
        v-model="newListTitle"
        kind="list"
        :maxlength="MAX_TITLE_LENGTH"
        autofocus
        aria-label="Naam van het lijstje"
        :aria-invalid="newListError ? 'true' : undefined"
      />
      <UiFieldError v-if="newListError" class="mt-2">
        {{ newListError }}
      </UiFieldError>
      <UiButton type="submit" block class="mt-6">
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
  </div>
</template>
