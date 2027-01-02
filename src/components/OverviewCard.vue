<script setup lang="ts">
import { computed, ref } from "vue";

import type { DropSide } from "../composables/useDragReorder";
import { titleSize } from "../lib/titleSize";
import IconChevronRight from "./icons/IconChevronRight.vue";
import IconTrash from "./icons/IconTrash.vue";
import UiDragHandle from "./ui/UiDragHandle.vue";
import UiIconButton from "./ui/UiIconButton.vue";

/**
 * Eén kaart in een overzicht: een lijst (`ListCard`) of een takenlijst
 * (`TodoListCard`, LST-0051), zodat beide er precies hetzelfde uitzien. Ook
 * gebruikt als zwevende kopie tijdens het slepen (`ghost`): dan zonder
 * `data-drag-id`, zodat hij nooit als doel telt (AGENTS.md §8.15).
 */
const props = withDefaults(
  defineProps<{
    id: string;
    title: string;
    /** Het regeltje onderaan, bv. `2 van 5 afgevinkt` of `3 open taken`. */
    meta: string;
    openLabel: string;
    dragLabel: string;
    deleteLabel: string;
    dragging?: boolean;
    dropSide?: DropSide | null;
    ghost?: boolean;
  }>(),
  { dragging: false, dropSide: null, ghost: false },
);

const emit = defineEmits<{
  open: [];
  delete: [];
  "handle-pointerdown": [event: PointerEvent, card: HTMLElement | null];
}>();

const cardEl = ref<HTMLElement | null>(null);

/** Lange titels krijgen een kleinere letter, op één regel (#47). */
const size = computed(() => titleSize(props.title));

/**
 * Stijl per toestand komt uit data-attributen (§8.15): `data-dragging` is de
 * doorzichtige placeholder, `data-drop` de oranje lijn waar de kaart landt.
 * De drop-after-rand bovenaan blijft de gewone rand, ook bij hover.
 */
const baseClass =
  "group relative flex min-h-card cursor-default flex-col justify-between rounded-lg border p-card-pad text-left max-sm:min-h-card-sm";

/** De kaart in de lijst: doorschijnend, met schaduw bij hover. */
const cardClass = [
  "border-line-strong/75 bg-surface/55 transition-card duration-quick ease-standard",
  "hover:border-line-hover hover:shadow-md",
  "data-dragging:opacity-35",
  "data-[drop=before]:border-t-2 data-[drop=before]:border-t-accent",
  "data-[drop=after]:border-t-line-strong/75 data-[drop=after]:border-b-2 data-[drop=after]:border-b-accent",
];

/** De zwevende kopie: dicht, met schaduw, zonder animatie. */
const ghostClass = "border-line bg-surface shadow-md";
</script>

<template>
  <article
    ref="cardEl"
    :class="[baseClass, ghost ? ghostClass : cardClass]"
    :data-drag-id="ghost ? undefined : id"
    :data-dragging="dragging || undefined"
    :data-drop="dropSide ?? undefined"
    role="button"
    tabindex="0"
    :aria-label="openLabel"
    @click="emit('open')"
    @keydown.enter.prevent="emit('open')"
    @keydown.space.prevent="emit('open')"
  >
    <div class="flex min-w-0 items-center gap-card-gap pr-card-title-end">
      <UiDragHandle
        placement="card"
        :label="dragLabel"
        :grabbing="ghost"
        @keydown.stop
        @pointerdown="emit('handle-pointerdown', $event, cardEl)"
      />
      <span
        class="max-w-full truncate font-display text-xl font-semibold tracking-tight data-[title-size=md]:text-lg data-[title-size=md]:tracking-normal data-[title-size=sm]:text-base data-[title-size=sm]:tracking-normal"
        :data-title-size="size"
        data-testid="list-title"
        >{{ title }}</span
      >
    </div>
    <span class="flex items-center justify-between text-sm text-muted">
      <span>{{ meta }}</span>
      <IconChevronRight
        class="w-5 flex-none fill-none stroke-current text-accent stroke-round"
      />
    </span>
    <UiIconButton
      variant="ghost-round"
      class="absolute top-1.5 right-1.5"
      :label="deleteLabel"
      @click.stop="emit('delete')"
      @keydown.stop
    >
      <IconTrash class="stroke-thin" />
    </UiIconButton>
  </article>
</template>
