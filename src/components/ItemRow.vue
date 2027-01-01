<script setup lang="ts">
import { nextTick, ref, watch } from "vue";

import type { DropSide } from "../composables/useDragReorder";
import type { ListItem } from "../types/app";
import IconPencil from "./icons/IconPencil.vue";
import IconTrash from "./icons/IconTrash.vue";
import UiCheck from "./ui/UiCheck.vue";
import UiDragHandle from "./ui/UiDragHandle.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiInput from "./ui/UiInput.vue";
import UiRow from "./ui/UiRow.vue";
import UiRowText from "./ui/UiRowText.vue";

/**
 * Eén item in de detailweergave. De toestand (bewerken, gewapend, slepen)
 * komt van `ListDetailView`; deze component toont en meldt alleen (§5).
 * Ook gebruikt als zwevende kopie tijdens het slepen (`ghost`, §8.15).
 * `error` is de rode lijn onder het bewerkveld (§7.5).
 */
const props = withDefaults(
  defineProps<{
    item: ListItem;
    editing?: boolean;
    armed?: boolean;
    dragging?: boolean;
    dropSide?: DropSide | null;
    ghost?: boolean;
    error?: string | null;
  }>(),
  {
    editing: false,
    armed: false,
    dragging: false,
    dropSide: null,
    ghost: false,
    error: null,
  },
);

/** Tekst in het bewerkveld (gedeeld met de ouder via `v-model:edit-text`). */
const editText = defineModel<string>("editText", { default: "" });

const emit = defineEmits<{
  toggle: [];
  "start-edit": [];
  "commit-edit": [];
  "cancel-edit": [];
  delete: [];
  "handle-pointerdown": [event: PointerEvent, row: HTMLElement | null];
}>();

/**
 * Het bewerkveld heeft de maat van `UiRowText`. Een doorzichtige rand met een
 * even grote negatieve marge, zoals de sync-pill: zo is het 44px hoog te raken
 * en blijft de rij bij elke lettergrootte even hoog als zonder bewerken (§9).
 */
const fieldClasses =
  "-my-touch-edge flex-1 cursor-text border-y-touch-edge border-transparent px-0.5 py-2 text-base leading-row group-data-done:text-done group-data-done:line-through";

const rowEl = ref<InstanceType<typeof UiRow> | null>(null);
const inputEl = ref<InstanceType<typeof UiInput> | null>(null);

// Bij bewerken meteen de focus in het veld, met de tekst geselecteerd.
watch(
  () => props.editing,
  (editing) => {
    if (!editing) return;
    nextTick(() => {
      inputEl.value?.focus();
      inputEl.value?.select();
    });
  },
  { immediate: true },
);
</script>

<template>
  <UiRow
    ref="rowEl"
    size="item"
    :drag-id="item.id"
    :done="item.done"
    :dragging="dragging"
    :drop-side="dropSide"
    :ghost="ghost"
    :data-invalid="error ? '' : undefined"
  >
    <UiDragHandle
      label="Sleep item om te verplaatsen"
      :grabbing="ghost"
      @pointerdown="emit('handle-pointerdown', $event, rowEl?.$el ?? null)"
    />
    <UiCheck
      class="z-1"
      :checked="item.done"
      :label="item.done ? 'Afvinken ongedaan maken' : 'Item afvinken'"
      @click="emit('toggle')"
    />
    <UiInput
      v-if="editing"
      ref="inputEl"
      v-model="editText"
      variant="bare"
      :class="fieldClasses"
      type="text"
      maxlength="160"
      :aria-label="'Pas item aan: ' + item.text"
      :aria-invalid="error ? 'true' : undefined"
      @keydown.enter.prevent="emit('commit-edit')"
      @keydown.esc.prevent="emit('cancel-edit')"
      @blur="emit('commit-edit')"
    />
    <UiRowText v-else @click="emit('toggle')">{{ item.text }}</UiRowText>
    <UiIconButton
      variant="ghost"
      reveal
      label="Item aanpassen"
      @click.stop="emit('start-edit')"
    >
      <IconPencil />
    </UiIconButton>
    <UiIconButton
      variant="ghost"
      reveal
      :armed="armed"
      :label="
        armed
          ? `Bevestigen: item verwijderen: ${item.text}`
          : `Item verwijderen: ${item.text}`
      "
      @click.stop="emit('delete')"
    >
      <IconTrash class="stroke-thin" />
    </UiIconButton>
    <!-- Een eigen regel onder de rij, gelijk met de tekst. -->
    <UiFieldError v-if="error" class="basis-full pr-0.5 pb-1.75 pl-item-text">
      {{ error }}
    </UiFieldError>
  </UiRow>
</template>
