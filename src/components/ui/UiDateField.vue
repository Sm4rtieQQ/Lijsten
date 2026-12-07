<script setup lang="ts">
import { computed, ref } from "vue";

import { formatFullDate } from "../../lib/taskFormat";
import UiIconButton from "./UiIconButton.vue";

/**
 * Datumveld (LST-0051). Een native `<input type="date">` toont de datum in
 * de taal van browser of apparaat (bv. `12/07/2026`); hier staat hij altijd
 * als NL-tekst in een knop: `maandag 7 december 2026`. De waarde blijft ISO
 * (`YYYY-MM-DD`); leeg = geen datum, en de wisknop maakt hem leeg.
 *
 * De native input is onzichtbaar, geen tabstop en ligt over de tekst:
 * - `data-picker="button"` (Chrome en WebView 99+): de knop opent de kiezer
 *   met `showPicker()`; de input laat tikken door.
 * - `data-picker="tap"` (oudere WebView, geen `showPicker`): de input vangt
 *   de tik zelf, en een tik op een datuminput opent daar de native kiezer.
 *
 * Andere attributen (`class`, `data-testid`) komen op het buitenste element,
 * dat de onderlijn van een `underline`-veld heeft.
 */
const props = withDefaults(
  defineProps<{
    /** Naam van het veld, voor de toegankelijke naam van de knoppen. */
    label: string;
    /** Tekst zonder datum. */
    emptyText?: string;
  }>(),
  { emptyText: "Geen datum" },
);

const model = defineModel<string>({ default: "" });

const input = ref<HTMLInputElement | null>(null);
const openButton = ref<HTMLButtonElement | null>(null);

const picker =
  typeof HTMLInputElement !== "undefined" &&
  "showPicker" in HTMLInputElement.prototype
    ? "button"
    : "tap";

// Een waarde die de formatter niet kent (bv. een jaar van vijf cijfers uit de
// native kiezer) toont zichzelf, zodat tekst en wisknop kloppen.
const text = computed(() => formatFullDate(model.value) || model.value);

const openLabel = computed(
  () =>
    `${props.label}: ${text.value || props.emptyText.toLowerCase()}. Kies een datum`,
);

function openPicker(): void {
  const el = input.value;
  if (!el) return;
  try {
    if (typeof el.showPicker === "function") {
      el.showPicker();
      return;
    }
  } catch {
    // Bv. niet toegestaan in deze context: val terug op een klik.
  }
  el.click();
}

function onInput(event: Event): void {
  model.value = (event.target as HTMLInputElement).value;
}

function clear(): void {
  model.value = "";
  // De wisknop verdwijnt: focus terug naar het veld, niet naar `<body>`.
  openButton.value?.focus();
}
</script>

<template>
  <div
    class="flex items-center gap-2 border-b border-line focus-within:border-accent"
    :data-picker="picker"
  >
    <div class="relative flex min-w-0 flex-1">
      <button
        ref="openButton"
        type="button"
        class="flex min-w-0 flex-1 items-center justify-between gap-2 py-[13px] text-left text-base text-ink data-empty:text-field-placeholder"
        data-testid="date-field-open"
        :data-empty="text ? undefined : ''"
        :aria-label="openLabel"
        @click="openPicker"
      >
        <span class="truncate">{{ text || emptyText }}</span>
        <svg
          class="size-[18px] flex-none fill-none stroke-current stroke-[1.7] text-muted"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <rect x="3.5" y="5" width="17" height="15" rx="2" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </svg>
      </button>
      <!-- `input` en `change`: oudere WebViews melden een keuze soms alleen
           met `change`; dezelfde waarde twee keer is onschuldig. -->
      <input
        ref="input"
        type="date"
        class="absolute inset-0 opacity-0"
        :class="picker === 'button' ? 'pointer-events-none' : ''"
        tabindex="-1"
        aria-hidden="true"
        :value="model"
        @input="onInput"
        @change="onInput"
      />
    </div>
    <UiIconButton
      v-if="model"
      variant="field"
      class="relative flex-none"
      :label="`${label} wissen`"
      @click="clear"
    >
      <svg class="stroke-2" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 6l12 12M18 6 6 18" />
      </svg>
    </UiIconButton>
  </div>
</template>
