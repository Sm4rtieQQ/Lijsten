<script setup lang="ts">
import IconDragHandle from "../icons/IconDragHandle.vue";

/**
 * Het sleephandvat (AGENTS.md §8.15). `data-drag-handle` houdt de
 * pull-to-refresh hier weg (§8.14), en `touch-none` laat een vinger alleen hier
 * slepen in plaats van scrollen. De aanroeper luistert naar `pointerdown`.
 *
 * Het onzichtbare klikvlak (§9) hangt af van de plek:
 * - `row`: voor een item of taak, op een telefoon tot de schermrand (LST-0152);
 * - `card`: op een kaart, 44 × 44px en niet over de titel heen (LST-0140).
 */
type Placement = "row" | "card";

withDefaults(
  defineProps<{
    label: string;
    placement?: Placement;
    /** In de zwevende kopie: de cursor houdt vast. */
    grabbing?: boolean;
  }>(),
  { placement: "row", grabbing: false },
);

const base =
  "relative block w-handle flex-none touch-none text-subtle after:absolute [&_svg]:h-5 [&_svg]:w-4 [&_svg]:fill-current";

const placements: Record<Placement, string> = {
  row: "after:-inset-y-3 after:my-auto after:min-h-touch after:-left-handle-edge after:right-0",
  card: "h-handle group-data-dragging:cursor-grabbing after:top-1/2 after:-right-card-gap after:h-touch after:w-touch after:-translate-y-1/2",
};
</script>

<template>
  <button
    :class="[
      base,
      placements[placement],
      grabbing ? 'cursor-grabbing' : 'cursor-grab',
    ]"
    type="button"
    data-drag-handle
    :aria-label="label"
    @click.stop
  >
    <IconDragHandle />
  </button>
</template>
