<script setup lang="ts" generic="T extends string">
import { ref } from "vue";

/**
 * Gesegmenteerde keuze (LST-0053, de Weergave in het menu; LST-0088,
 * `Overzicht | Per dag` op een takenlijst): een `radiogroup` met een knop per
 * optie. De gekozen knop heeft
 * `aria-checked="true"` en de stijl hangt aan dat attribuut. Toetsenbord
 * volgens het ARIA-radiopatroon: alleen de gekozen knop staat in de tabvolgorde
 * en pijltjes, Home en End kiezen en verplaatsen de focus.
 *
 * Past het langste label niet meer naast de andere, zoals met een grote letter
 * op Android, dan staan de knoppen onder elkaar (LST-0138). De grens is gemeten
 * met `Systeem` voor drie opties (`--container-segments`) en met `Overzicht`
 * voor twee (`--container-segments-two`, LST-0151): meet opnieuw bij andere
 * opties.
 */
const props = defineProps<{
  options: readonly { value: T; label: string }[];
  /** Toegankelijke naam van de groep. */
  label: string;
}>();

const model = defineModel<T>({ required: true });

const buttons = ref<HTMLButtonElement[]>([]);

function choose(index: number): void {
  const option = props.options[index];
  if (!option) return;
  model.value = option.value;
  buttons.value[index]?.focus();
}

function onKeydown(event: KeyboardEvent, index: number): void {
  const last = props.options.length - 1;
  const next: Record<string, number> = {
    ArrowRight: index === last ? 0 : index + 1,
    ArrowDown: index === last ? 0 : index + 1,
    ArrowLeft: index === 0 ? last : index - 1,
    ArrowUp: index === 0 ? last : index - 1,
    Home: 0,
    End: last,
  };
  const target = next[event.key];
  if (target === undefined) return;
  event.preventDefault();
  choose(target);
}

const track =
  "grid auto-cols-fr grid-flow-col gap-0.5 rounded-md border border-line bg-paper p-0.75";
const stackThree = "@max-segments:grid-flow-row @max-segments:gap-2";
const stackTwo = "@max-segments-two:grid-flow-row @max-segments-two:gap-2";
/* 36px hoog; het onzichtbare vlak maakt het klikvlak 44px (§9). Onder elkaar
   staan de knoppen daarom 8px uit elkaar: zo valt het niet over de buurknop. */
const segment =
  "relative h-9 rounded-sm px-1 text-xs font-bold text-muted after:absolute after:inset-x-0 after:-inset-y-1 after:my-auto after:min-h-touch after:content-[''] hover:text-ink aria-checked:bg-surface aria-checked:text-ink aria-checked:shadow-sm";
</script>

<template>
  <div
    role="radiogroup"
    :aria-label="label"
    class="@container text-xs font-bold"
  >
    <div :class="[track, options.length > 2 ? stackThree : stackTwo]">
      <button
        v-for="(option, index) in options"
        :key="option.value"
        ref="buttons"
        type="button"
        role="radio"
        :class="segment"
        :aria-checked="option.value === model ? 'true' : 'false'"
        :tabindex="option.value === model ? 0 : -1"
        :data-value="option.value"
        @click="choose(index)"
        @keydown="onKeydown($event, index)"
      >
        {{ option.label }}
      </button>
    </div>
  </div>
</template>
