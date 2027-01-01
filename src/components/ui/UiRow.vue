<script setup lang="ts">
import { computed } from "vue";

import type { DropSide } from "../../composables/useDragReorder";

/**
 * Het kader van een rij in een lijst: een item of een taak. De inhoud
 * (handvat, vinkje, `UiRowText`, knoppen) is de slot.
 *
 * De toestand staat in `data-done`, `data-dragging` en
 * `data-drop="before|after"` (§8.15: de oranje lijn staat waar de rij landt).
 * De aanroeper geeft zelf mee wat maar één soort rij kent: `data-invalid` (de
 * foutregel komt onder de rij) en `data-changed` (de tint van `UiDayCell`).
 *
 * - `ghost`: de zwevende kopie, met eigen rand, achtergrond en schaduw.
 * - `handle` uit: een rij die je niet versleept, onder de kalender. Met minder
 *   beweging verschijnt de tint daar zonder overgang, net als in `UiDayCell`.
 * - `isolate`: `z-1` van het vinkje geldt alleen binnen de rij.
 */
type Size = "item" | "task";

const props = withDefaults(
  defineProps<{
    size: Size;
    /** Waaraan het slepen de rij herkent; de zwevende kopie heeft er geen. */
    dragId: string;
    done?: boolean;
    dragging?: boolean;
    dropSide?: DropSide | null;
    ghost?: boolean;
    handle?: boolean;
  }>(),
  {
    done: false,
    dragging: false,
    dropSide: null,
    ghost: false,
    handle: true,
  },
);

const base =
  "group isolate flex items-center gap-x-row-gap rounded-md border pr-snug data-invalid:flex-wrap data-changed:border-accent-line data-changed:bg-accent-soft";
const sizes: Record<Size, string> = {
  item: "min-h-item-row py-2",
  task: "min-h-task-row py-1.5",
};
const margins: Record<Size, string> = { item: "mb-2.5", task: "mb-2" };
const withHandle = "pl-1 max-sm:pl-row-start";
const withoutHandle = "pl-row-gap motion-reduce:transition-none";
const inList =
  "border-row-line bg-row transition-row duration-quick ease-standard hover:border-row-line-hover hover:bg-row-hover data-dragging:opacity-35 data-[drop=before]:border-t-2 data-[drop=before]:border-t-accent data-[drop=after]:border-t-transparent data-[drop=after]:border-b-2 data-[drop=after]:border-b-accent";
const floating = "m-0 border-line bg-surface shadow-md";

const classes = computed(() => [
  base,
  sizes[props.size],
  props.handle ? withHandle : withoutHandle,
  props.ghost ? floating : [margins[props.size], inList],
]);
</script>

<template>
  <li
    :class="classes"
    :data-drag-id="ghost ? undefined : dragId"
    :data-done="done || undefined"
    :data-dragging="dragging || undefined"
    :data-drop="dropSide ?? undefined"
  >
    <slot />
  </li>
</template>
