<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";

import { useArmedConfirm } from "../composables/useArmedConfirm";
import { useLists } from "../composables/useLists";
import { useSync } from "../composables/useSync";
import { useTodoLists } from "../composables/useTodoLists";
import { describeParked, type ParkedChange } from "../lib/parkedChanges";
import UiButton from "./ui/UiButton.vue";
import UiDialog from "./ui/UiDialog.vue";
import UiDialogActions from "./ui/UiDialogActions.vue";

/**
 * De wijzigingen die de server blijft weigeren (LST-0070): per wijziging een
 * regel met `Weggooien` (twee tikken, §8.6), en `Probeer opnieuw` voor alles.
 * Nooit een foutcode of ruwe fout (§7.5). Is er niets meer geparkeerd, dan
 * sluit het venster zichzelf.
 */
const emit = defineEmits<{ close: [] }>();

const { parked, parkedWithLater, discardParked, syncNow } = useSync();
const { lists } = useLists();
const { todoLists } = useTodoLists();

const changes = computed(() =>
  parked.value.map((entry) =>
    describeParked(
      entry,
      (id) => lists.value.find((list) => list.id === id)?.title,
      (id) => todoLists.value.find((list) => list.id === id)?.title,
      parkedWithLater.value.has(entry.opId),
    ),
  ),
);

// Altijd open zolang de ouder hem toont (`v-if`); sluiten loopt via `close`.
const open = ref(true);
const contentEl = ref<HTMLElement | null>(null);

const { armedId, arm, disarm, isArmed, dispose } = useArmedConfirm(onDiscard);
onBeforeUnmount(dispose);

watch(changes, (rows) => {
  if (rows.length === 0) emit("close");
  else if (!rows.some((row) => row.opId === armedId.value)) disarm();
});

/** De knop verdwijnt met zijn regel: de focus gaat naar de volgende knop. */
async function onDiscard(opId: string): Promise<void> {
  const index = changes.value.findIndex((row) => row.opId === opId);
  void discardParked(opId);
  await nextTick();
  const buttons = contentEl.value?.querySelectorAll<HTMLElement>("button");
  buttons?.[index]?.focus();
}

function discardLabel(change: ParkedChange): string {
  const action = `${change.name} weggooien (${change.detail})`;
  if (!isArmed(change.opId)) return action;
  return [`Bevestigen: ${action}`, change.warning].filter(Boolean).join(". ");
}
</script>

<template>
  <!-- ESC, klik buiten, het kruis en de Android-terugknop sluiten zonder actie (§8.13). -->
  <UiDialog v-model:open="open" size="sm" closable @cancel="emit('close')">
    <template #eyebrow>Synchronisatie</template>
    <template #title>Niet verstuurd</template>
    <p class="text-sm">
      Deze wijzigingen kon de server niet verwerken. Probeer het opnieuw of gooi
      ze weg.
    </p>
    <div ref="contentEl">
      <ul class="mt-4">
        <li
          v-for="change in changes"
          :key="change.opId"
          class="flex min-h-13.5 items-center justify-between gap-3 border-t border-row-line py-2 last:border-b"
          data-testid="parked-change"
        >
          <div class="grid min-w-0 gap-0.5">
            <span
              class="text-sm leading-row font-semibold wrap-anywhere"
              data-testid="parked-name"
              >{{ change.name }}</span
            >
            <span
              class="text-xs leading-row wrap-anywhere text-muted"
              data-testid="parked-detail"
              >{{ change.detail }}</span
            >
            <span
              v-if="change.warning && isArmed(change.opId)"
              class="text-sm font-medium text-accent-dark"
              data-testid="parked-warning"
              >{{ change.warning }}</span
            >
          </div>
          <UiButton
            class="flex-none"
            variant="text"
            size="sm"
            :armed="isArmed(change.opId)"
            :aria-label="discardLabel(change)"
            @click="arm(change.opId)"
          >
            Weggooien
          </UiButton>
        </li>
      </ul>
      <UiDialogActions>
        <UiButton variant="outline" @click="syncNow()">
          Probeer opnieuw
        </UiButton>
      </UiDialogActions>
    </div>
  </UiDialog>
</template>
