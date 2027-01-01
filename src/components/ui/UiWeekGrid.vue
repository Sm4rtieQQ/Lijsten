<script setup lang="ts">
import { computed, ref } from "vue";

import type { DayMark } from "../../lib/calendar";
import { addDays } from "../../lib/localDate";
import { WEEKDAYS_SHORT } from "../../lib/taskFormat";
import UiDayCell from "./UiDayCell.vue";

/**
 * Weken onder elkaar, maandag eerst (LST-0085): zeven dagnamen en een
 * `UiDayCell` per dag. `v-model` is de gekozen dag, `null` als er geen gekozen
 * is.
 *
 * Toetsenbord: één vak staat in de tabvolgorde. Pijltjes, Home, End, PageUp en
 * PageDown verplaatsen alleen de focus; Enter en spatie kiezen (de klik van de
 * knop). Valt de volgende dag buiten het raster, dan meldt `page` de richting
 * en de dag die daarna de focus krijgt, via `focusDay`.
 */
export interface WeekGridDay extends DayMark {
  /** `YYYY-MM-DD`. */
  date: string;
  /** Zichtbare tekst: `30`, of `1 jan`. */
  text: string;
  /** Toegankelijke naam, met de weekdag: de dagnamen zijn verborgen. */
  label: string;
  today: boolean;
  past: boolean;
  changed: boolean;
}

const props = defineProps<{
  /** Aaneengesloten dagen vanaf een maandag, een veelvoud van zeven. */
  days: readonly WeekGridDay[];
  /** Toegankelijke naam van de groep. */
  label: string;
}>();

const model = defineModel<string | null>({ required: true });

const emit = defineEmits<{
  page: [{ direction: -1 | 1; focus: string }];
}>();

const cells = ref<InstanceType<typeof UiDayCell>[]>([]);

/** De dag met de focus; `null` als de focus buiten het raster staat. */
const focused = ref<string | null>(null);

const isShown = (date: string | null | undefined): date is string =>
  props.days.some((day) => day.date === date);

/**
 * Het ene vak in de tabvolgorde: met de focus in het raster het vak met de
 * focus (anders bleef Tab in het raster hangen), daarbuiten de gekozen dag,
 * anders vandaag, anders de eerste dag.
 */
const tabStop = computed(() =>
  [
    focused.value,
    model.value,
    props.days.find((day) => day.today)?.date,
    props.days[0]?.date,
  ].find(isShown),
);

/** Zet de focus op een getoonde dag; een andere dag doet niets. */
function focusDay(date: string): void {
  // Op datum: Vue garandeert de volgorde van refs in een `v-for` niet.
  cells.value
    .find((cell) => (cell.$el as HTMLElement).dataset.date === date)
    ?.focus();
}

function onKeydown(event: KeyboardEvent, index: number): void {
  // Alt+pijl en dergelijke zijn van de browser.
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const day = props.days[index];
  if (!day) return;
  const weekday = index % 7;
  const steps: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -weekday,
    End: 6 - weekday,
    PageUp: -props.days.length,
    PageDown: props.days.length,
  };
  const step = steps[event.key];
  if (step === undefined) return;
  event.preventDefault();
  const target = addDays(day.date, step);
  if (isShown(target)) focusDay(target);
  else emit("page", { direction: step < 0 ? -1 : 1, focus: target });
}

defineExpose({ focusDay });
</script>

<template>
  <div role="group" :aria-label="label" class="grid grid-cols-7 gap-0.5">
    <span
      v-for="name in WEEKDAYS_SHORT"
      :key="name"
      class="pb-1 text-center text-xs font-semibold text-muted"
      aria-hidden="true"
      >{{ name }}</span
    >
    <UiDayCell
      v-for="(day, index) in days"
      :key="day.date"
      ref="cells"
      :text="day.text"
      :label="day.label"
      :open="day.open"
      :done="day.done"
      :selected="day.date === model"
      :today="day.today"
      :past="day.past"
      :changed="day.changed"
      :tabindex="day.date === tabStop ? 0 : -1"
      :data-date="day.date"
      @click="model = day.date"
      @focus="focused = day.date"
      @blur="focused = null"
      @keydown="onKeydown($event, index)"
    />
  </div>
</template>
