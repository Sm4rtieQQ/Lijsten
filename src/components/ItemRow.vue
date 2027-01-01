<script setup lang="ts">
import { nextTick, ref, watch } from "vue";

import type { DropSide } from "../composables/useDragReorder";
import type { ListItem } from "../types/app";
import IconDragHandle from "./icons/IconDragHandle.vue";
import IconPencil from "./icons/IconPencil.vue";
import IconTrash from "./icons/IconTrash.vue";
import UiCheck from "./ui/UiCheck.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiIconButton from "./ui/UiIconButton.vue";
import UiInput from "./ui/UiInput.vue";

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
 * De rij; de toestand staat in `data-done`, `data-dragging` en
 * `data-drop="before|after"` (§8.15: de oranje lijn staat waar de rij landt).
 * De zwevende kopie (`ghost`) heeft een eigen rand, achtergrond en schaduw.
 */
const rowBase =
  "group isolate flex min-h-[62px] items-center gap-x-[11px] rounded-md border py-2 pr-[10px] pl-[5px] data-invalid:flex-wrap max-sm:pl-[7px]";
const rowInList =
  "mb-[10px] border-row-line bg-row transition-all duration-180 ease-[ease] hover:border-row-line-hover hover:bg-row-hover data-dragging:opacity-35 data-[drop=before]:border-t-2 data-[drop=before]:border-t-accent data-[drop=after]:border-t-transparent data-[drop=after]:border-b-2 data-[drop=after]:border-b-accent";
const rowGhost = "m-0 border-line bg-surface shadow-md";

/** Sleephandvat; alleen hier neemt een vinger het gebaar over (§8.15). */
const handleClasses =
  "relative block w-[22px] touch-none border-0 bg-transparent p-0 text-subtle after:absolute after:-inset-y-3 after:my-auto after:min-h-touch after:-left-handle-edge after:right-0 after:content-[''] [&_svg]:h-5 [&_svg]:w-4 [&_svg]:fill-current";

/** Tekst en bewerkveld: zelfde maat; afgevinkt grijs en doorgestreept (§8.5). */
const textClasses =
  "flex-1 px-[2px] py-[7px] text-base leading-[1.35] group-data-done:text-done group-data-done:line-through";
/**
 * Onzichtbaar klikvlak van 44px hoog (§9, LST-0140), zoals de naam van een taak
 * in `TaskRow`; het vinkje ligt erboven (`z-1`, binnen de rij: `isolate`).
 */
const textHitArea =
  "relative after:absolute after:inset-x-0 after:top-1/2 after:h-touch after:-translate-y-1/2 after:content-['']";
/**
 * Een doorzichtige rand met een even grote negatieve marge, zoals de sync-pill:
 * zo blijft de rij bij elke lettergrootte even hoog als zonder bewerken.
 */
const fieldHitArea = "-my-touch-edge border-y-touch-edge border-transparent";

const rowEl = ref<HTMLElement | null>(null);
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
  <li
    ref="rowEl"
    :class="[rowBase, ghost ? rowGhost : rowInList]"
    :data-drag-id="ghost ? undefined : item.id"
    :data-done="item.done || undefined"
    :data-dragging="dragging || undefined"
    :data-drop="dropSide ?? undefined"
    :data-invalid="error ? '' : undefined"
  >
    <button
      :class="[handleClasses, ghost ? 'cursor-grabbing' : 'cursor-grab']"
      type="button"
      aria-label="Sleep item om te verplaatsen"
      data-drag-handle
      @click.stop
      @pointerdown="emit('handle-pointerdown', $event, rowEl)"
    >
      <IconDragHandle />
    </button>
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
      :class="[textClasses, fieldHitArea, 'cursor-text']"
      type="text"
      maxlength="160"
      :aria-label="'Pas item aan: ' + item.text"
      :aria-invalid="error ? 'true' : undefined"
      @keydown.enter.prevent="emit('commit-edit')"
      @keydown.esc.prevent="emit('cancel-edit')"
      @blur="emit('commit-edit')"
    />
    <span
      v-else
      :class="[textClasses, textHitArea, 'min-w-0 cursor-pointer text-ink']"
      @click="emit('toggle')"
      >{{ item.text }}</span
    >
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
      <IconTrash class="stroke-[1.7]" />
    </UiIconButton>
    <!-- Een eigen regel onder de rij, gelijk met de tekst. -->
    <UiFieldError v-if="error" class="basis-full pr-0.5 pb-1.75 pl-item-text">
      {{ error }}
    </UiFieldError>
  </li>
</template>
