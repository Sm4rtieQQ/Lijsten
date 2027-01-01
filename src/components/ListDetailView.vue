<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";

import { useArmedConfirm } from "../composables/useArmedConfirm";
import { registerBackHandler } from "../composables/useBackNavigation";
import { useDragReorder } from "../composables/useDragReorder";
import { useLists } from "../composables/useLists";
import { showStorageFull } from "../composables/useStorageNotice";
import { STORAGE_FULL } from "../lib/errorMessages";
import { storageWasFull } from "../lib/storage";
import EditableTitle from "./EditableTitle.vue";
import ItemRow from "./ItemRow.vue";
import SyncIndicator from "./SyncIndicator.vue";
import UiButton from "./ui/UiButton.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiInput from "./ui/UiInput.vue";
import type { ListItem } from "../types/app";

const {
  currentList,
  activeListId,
  setActiveList,
  renameList,
  addItem,
  toggleItem,
  renameItem,
  deleteItem,
  clearCompleted,
  reorderItems,
} = useLists();

const list = computed(() => currentList());
const newItemText = ref("");
const editingItemId = ref<string | null>(null);
const editingText = ref("");

// Volle opslag (§7.5): de rode lijn onder het veld, tot er verder getypt wordt.
const addError = ref<string | null>(null);
const editError = ref<string | null>(null);
watch(newItemText, () => {
  addError.value = null;
});
watch(editingText, () => {
  editError.value = null;
});

// --- Slepen (items herschikken, §8.15): pointer-events + zwevende kopie ---
const {
  draggingId,
  overId,
  side,
  ghost,
  ghostStyle,
  onHandlePointerDown,
  cancel: cancelDrag,
  dispose: disposeDrag,
} = useDragReorder({
  ids: () => list.value?.items.map((item) => item.id) ?? [],
  onReorder: (ids) => {
    const id = activeListId.value;
    if (id) reorderItems(id, ids);
  },
});

const draggedItem = computed(() =>
  list.value?.items.find((item) => item.id === draggingId.value),
);

const itemCount = computed(() => list.value?.items.length ?? 0);
const doneCount = computed(
  () => list.value?.items.filter((item) => item.done).length ?? 0,
);
const canClear = computed(() => doneCount.value > 0);

// --- Dubbele bevestiging (§8.6): één armed knop tegelijk, 5s timeout ---
const CLEAR_KEY = "clear";

function itemKey(itemId: string): string {
  return `item:${itemId}`;
}

const { armedId, arm, disarm, isArmed, dispose } = useArmedConfirm(onConfirmed);

function onConfirmed(key: string): void {
  if (key === CLEAR_KEY) {
    clearCompletedItems();
    return;
  }
  if (key.startsWith("item:")) removeItem(key.slice("item:".length));
}

function removeItem(itemId: string): void {
  if (editingItemId.value === itemId) cancelEdit();
  deleteItem(itemId);
}

function clearCompletedItems(): void {
  const id = activeListId.value;
  if (id) clearCompleted(id);
}

/** Android-terugknop (§8.13): eerst bewerken annuleren, dan naar het overzicht. */
function onBack(): boolean {
  if (!activeListId.value) return false;
  if (editingItemId.value) cancelEdit();
  else if (armedId.value) disarm();
  else goBack();
  return true;
}

let offBack: (() => void) | null = null;
onMounted(() => {
  offBack = registerBackHandler(onBack);
});
onBeforeUnmount(() => {
  leaveEdit();
  dispose();
  disposeDrag();
  offBack?.();
});

// Bij schakelen naar een andere lijst alle lokale edit/drag-state resetten.
watch(activeListId, () => {
  newItemText.value = "";
  leaveEdit();
  cancelDrag();
  disarm();
});

// Gewapende knop herstellen als het bijbehorende item verdwijnt, of als er
// niets meer afgevinkt is (de clear-knop is dan sowieso uitgeschakeld).
watch(
  () => list.value?.items.map((item) => item.id) ?? [],
  (ids) => {
    const key = armedId.value;
    if (key?.startsWith("item:") && !ids.includes(key.slice("item:".length))) {
      disarm();
    }
  },
);
watch(canClear, (value) => {
  if (!value) disarm();
});

function goBack(): void {
  setActiveList(null);
}

/** Leeg of ongeldig: `EditableTitle` zet de oude titel terug (zoals een takenlijst). */
function saveTitle(title: string): boolean {
  const id = activeListId.value;
  if (!id) return true;
  return renameList(id, title).ok;
}

function onAddItem(): void {
  const id = activeListId.value;
  if (!id || !newItemText.value.trim()) return;
  if (storageWasFull(() => addItem(id, newItemText.value))) {
    addError.value = STORAGE_FULL;
    return;
  }
  newItemText.value = "";
}

function onToggle(item: ListItem): void {
  toggleItem(item.id);
}

function onDeleteItem(item: ListItem): void {
  // Eerste klik: wapenen. Tweede klik (dezelfde key): verwijderen.
  arm(itemKey(item.id));
}

function startEdit(item: ListItem): void {
  // Hetzelfde item met de rode lijn: de getypte tekst blijft staan.
  if (editError.value && editingItemId.value === item.id) return;
  leaveEdit();
  editingItemId.value = item.id;
  editingText.value = item.text;
}

function commitEdit(itemId: string): void {
  if (editingItemId.value !== itemId) return;
  cancelEdit();
  // Leeg gemaakt: de oude tekst blijft staan. Verwijderen doet alleen de
  // prullenbak (twee-staps knop, §8.6).
  const text = editingText.value.trim();
  if (text && storageWasFull(() => renameItem(itemId, text))) {
    editingItemId.value = itemId;
    editError.value = STORAGE_FULL;
  }
}

function cancelEdit(): void {
  editingItemId.value = null;
  editError.value = null;
}

/**
 * Het bewerkveld gaat weg zonder dat de gebruiker annuleert (andere pagina,
 * ander item). Stond de rode lijn er nog, dan neemt de rode balk het over.
 */
function leaveEdit(): void {
  if (editError.value) showStorageFull();
  cancelEdit();
}

function onClearCompleted(): void {
  if (!canClear.value) return;
  // Eerste klik: wapenen. Tweede klik: afgevinkte items verwijderen.
  arm(CLEAR_KEY);
}
</script>

<template>
  <section class="animate-fade">
    <template v-if="activeListId && list">
      <EditableTitle
        :key="list.id"
        :title="list.title"
        label="Naam van het lijstje"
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
          Alle lijstjes
        </UiButton>
        <SyncIndicator />
      </header>

      <form
        class="flex h-[58px] gap-[5px] rounded-lg border border-form-line bg-surface p-[6px] shadow-sm focus-within:border-focus focus-within:shadow-focus"
        novalidate
        @submit.prevent="onAddItem"
      >
        <UiInput
          v-model="newItemText"
          variant="bare"
          class="flex-1 px-3 placeholder:text-placeholder"
          type="text"
          maxlength="160"
          placeholder="Wat wil je onthouden?"
          autocomplete="off"
          aria-label="Nieuw item toevoegen"
          :aria-invalid="addError ? 'true' : undefined"
        />
        <UiIconButton variant="solid" type="submit" label="Toevoegen">
          <svg class="stroke-[2.3]" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </UiIconButton>
      </form>
      <UiFieldError v-if="addError" class="mx-1 mt-2">
        {{ addError }}
      </UiFieldError>

      <div
        class="mx-[2px] mt-[18px] mb-[10px] flex justify-between text-sm text-muted"
      >
        <span>{{ itemCount === 1 ? "1 item" : `${itemCount} items` }}</span>
        <UiButton
          variant="text"
          data-testid="clear-completed"
          :disabled="!canClear"
          :armed="isArmed(CLEAR_KEY)"
          :aria-label="
            isArmed(CLEAR_KEY)
              ? 'Bevestigen: afgevinkte items verwijderen'
              : 'Verwijder afgevinkte items'
          "
          @click="onClearCompleted"
        >
          <template #icon>
            <svg
              class="size-4 flex-none stroke-[1.8]"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M20.5 3.5 11.5 12.5" />
              <path d="M10 11l3 3" />
              <path d="M10 11 3.5 16.5" />
              <path d="M13 14 8.5 21.5" />
              <path d="M3.5 16.5 8.5 21.5" />
            </svg>
          </template>
          <span>Verwijder afgevinkt</span>
          <span v-if="doneCount > 0">({{ doneCount }})</span>
        </UiButton>
      </div>

      <ul v-if="list.items.length">
        <ItemRow
          v-for="item in list.items"
          :key="item.id"
          v-model:edit-text="editingText"
          :item="item"
          :editing="editingItemId === item.id"
          :armed="isArmed(itemKey(item.id))"
          :dragging="item.id === draggingId"
          :drop-side="item.id === overId ? side : null"
          :error="editingItemId === item.id ? editError : null"
          @toggle="onToggle(item)"
          @start-edit="startEdit(item)"
          @commit-edit="commitEdit(item.id)"
          @cancel-edit="cancelEdit"
          @delete="onDeleteItem(item)"
          @handle-pointerdown="
            (event, row) => onHandlePointerDown(item.id, event, row)
          "
        />
      </ul>

      <div v-else class="mt-11 text-center text-sm text-empty">
        Je lijstje is leeg. Voeg hierboven iets toe.
      </div>
      <!-- Zwevende kopie van het gesleepte item (§8.15); geen klikdoel. -->
      <Teleport to="body">
        <ul
          v-if="ghost && draggedItem"
          class="pointer-events-none fixed z-60 m-0 origin-[24px_50%] scale-103 rotate-[1.5deg] p-0 motion-reduce:scale-100 motion-reduce:rotate-none"
          data-drag-ghost
          :style="ghostStyle"
          aria-hidden="true"
          inert
        >
          <ItemRow :item="draggedItem" ghost />
        </ul>
      </Teleport>
    </template>
  </section>
</template>
