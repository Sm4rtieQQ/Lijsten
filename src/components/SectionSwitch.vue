<script setup lang="ts">
import { nextTick, ref } from "vue";

import type { Section } from "../lib/storage";

/**
 * Wissel tussen de secties van het beginscherm: `[ Lijstjes | Taken ]`
 * (LST-0041). Tabs volgens het ARIA-patroon: `aria-selected`, alleen de
 * gekozen tab in de tabvolgorde, pijl links/rechts wisselt (rondgaand). De
 * panelen staan in `HomeView` (`section-panel-<sectie>`). De stijl hangt aan
 * `aria-selected` (§9).
 */
const section = defineModel<Section>({ required: true });

const tabs: { id: Section; label: string }[] = [
  { id: "lists", label: "Lijstjes" },
  { id: "tasks", label: "Taken" },
];

const tabEls = ref<HTMLButtonElement[]>([]);

function select(id: Section): void {
  section.value = id;
}

function onKeydown(event: KeyboardEvent, index: number): void {
  const step =
    event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (step === 0) return;
  event.preventDefault();
  const next = (index + step + tabs.length) % tabs.length;
  select(tabs[next]!.id);
  void nextTick(() => tabEls.value[next]?.focus());
}

/**
 * Elke tab is 36px; samen met de 3px binnenrand en de rand is de schakelaar
 * 44px hoog. Het onzichtbare vlak maakt ook de tab zelf 44px (§9).
 */
const tabClasses =
  "relative h-9 rounded-sm px-[14px] text-sm font-bold text-muted transition-colors duration-180 ease-[ease] after:absolute after:inset-x-0 after:-inset-y-1 after:content-[''] hover:text-accent-dark aria-selected:bg-accent aria-selected:text-white aria-selected:hover:text-white";
</script>

<template>
  <div
    class="inline-flex gap-[2px] rounded-md border border-line bg-surface p-[3px]"
    role="tablist"
    aria-label="Onderdeel"
  >
    <button
      v-for="(tab, index) in tabs"
      :id="`section-tab-${tab.id}`"
      :key="tab.id"
      ref="tabEls"
      :class="tabClasses"
      type="button"
      role="tab"
      :data-section="tab.id"
      :aria-selected="section === tab.id ? 'true' : 'false'"
      :aria-controls="`section-panel-${tab.id}`"
      :tabindex="section === tab.id ? 0 : -1"
      @click="select(tab.id)"
      @keydown="onKeydown($event, index)"
    >
      {{ tab.label }}
    </button>
  </div>
</template>
