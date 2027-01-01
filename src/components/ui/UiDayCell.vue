<script setup lang="ts">
import { computed, ref } from "vue";

import IconCheck from "../icons/IconCheck.vue";

/**
 * Dagvak van de kalender (LST-0085): een knop met een tekst en een markering.
 * - `day`: het dagnummer met daaronder het aantal open taken, of het vinkje
 *   als er niets open staat en er wel iets is afgerond;
 * - `wide`: over de volle breedte (`Niet ingepland`), altijd met het aantal,
 *   tenzij dat onbekend is (`open` is `null`, LST-0077).
 *
 * Met een grote letter op Android (LST-0150) groeit het vak mee in de hoogte, en
 * past `1 jan` niet, dan blijft alleen het nummer staan
 * (`--container-day-month` in tokens.css).
 *
 * `label` wordt de verplichte `aria-label`. De toestand staat in attributen:
 * gekozen `aria-pressed`, vandaag `aria-current="date"`, voorbij `data-past`,
 * net gewijzigd door een synchronisatie `data-changed`.
 */
type Variant = "day" | "wide";

const props = withDefaults(
  defineProps<{
    variant?: Variant;
    text: string;
    label: string;
    open?: number | null;
    done?: number;
    selected: boolean;
    today?: boolean;
    past?: boolean;
    changed?: boolean;
  }>(),
  { variant: "day", open: 0, done: 0 },
);

const base =
  "group @container flex min-h-touch min-w-0 items-center rounded-md border text-sm transition-[background-color,border-color] duration-180 ease-standard motion-reduce:transition-none aria-pressed:bg-accent-soft data-changed:border-accent-line data-changed:bg-accent-soft";

/* De rand van vandaag wijkt voor die van een wijziging, los van de volgorde
   waarin Tailwind de regels schrijft. */
const variants: Record<Variant, string> = {
  day: "flex-col justify-center gap-px border-transparent p-0 aria-[current=date]:not-data-changed:border-accent",
  wide: "w-full justify-between border-row-line px-3 py-0 aria-pressed:border-accent-line",
};

const showCount = computed(
  () => props.open !== null && (props.variant === "wide" || props.open > 0),
);

/** `1 jan`: het nummer, en de maand die kan vervallen. */
const parts = computed(() => {
  const space = props.variant === "day" ? props.text.indexOf(" ") : -1;
  return space < 0
    ? { text: props.text, month: "" }
    : { text: props.text.slice(0, space), month: props.text.slice(space) };
});

const el = ref<HTMLButtonElement | null>(null);

defineExpose({
  /** Zet de focus op het vak (pijltjestoetsen in `UiWeekGrid`). */
  focus: () => el.value?.focus(),
});
</script>

<template>
  <button
    ref="el"
    type="button"
    :class="[base, variants[variant]]"
    :aria-label="label"
    :aria-pressed="selected"
    :aria-current="today ? 'date' : undefined"
    :data-past="past || undefined"
    :data-changed="changed || undefined"
  >
    <span
      class="text-sm leading-compact font-semibold whitespace-nowrap group-data-past:font-medium group-data-past:text-muted"
      >{{ parts.text
      }}<span v-if="parts.month" class="@max-day-month:hidden">{{
        parts.month
      }}</span></span
    >
    <!-- Altijd dezelfde hoogte: een dag zonder markering houdt zijn nummer op
         dezelfde plek. -->
    <span
      class="grid h-day-count place-items-center text-xs leading-3.5 font-bold text-accent tabular-nums"
    >
      <template v-if="showCount">{{ open }}</template>
      <IconCheck v-else-if="done > 0" class="text-positive" />
    </span>
  </button>
</template>
