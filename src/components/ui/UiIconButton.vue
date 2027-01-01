<script setup lang="ts">
import { computed, ref } from "vue";

/**
 * Knop met alleen een icoon; `label` wordt de verplichte `aria-label`.
 * Varianten (GitHub-issue #15):
 * - `outline`: 38px met rand, de accountknop; oranje zolang
 *   `aria-expanded="true"` (menu open, §8.8). Met `disabled` grijs en zonder
 *   hover (LST-0085);
 * - `ghost`: 32px, aanpassen en verwijderen op een item;
 * - `ghost-round`: 44px rond, verwijderen op een lijstkaart
 *   (de gebruiker positioneert hem, bv. `absolute`);
 * - `close`: 32px rond met een kruis, sluiten van een dialoog
 *   (de gebruiker positioneert hem, bv. `absolute`);
 * - `solid`: oranje, item toevoegen (rekt mee in hoogte);
 * - `field`: 32px, in een tekstveld, bv. het oog van een wachtwoordveld
 *   (de gebruiker positioneert hem, bv. `absolute`).
 *
 * Kleiner dan 44px krijgt een onzichtbaar groter klikvlak (§9, touch
 * targets). `armed` werkt als bij `UiButton` (§8.6). `reveal` toont de
 * knop op brede schermen met muis pas bij hover over de `group` eromheen
 * of bij focus; op smalle schermen, op touch en gewapend altijd.
 */
type Variant =
  "outline" | "ghost" | "ghost-round" | "close" | "solid" | "field";

const props = withDefaults(
  defineProps<{
    label: string;
    variant?: Variant;
    type?: "button" | "submit" | "reset";
    armed?: boolean | undefined;
    reveal?: boolean;
  }>(),
  {
    variant: "outline",
    type: "button",
    // Geen `false`: zonder `armed` hoort er geen `aria-pressed` op de knop.
    armed: undefined,
    reveal: false,
  },
);

/** Onzichtbaar klikvlak rond de knop; de knop zelf moet gepositioneerd zijn. */
const hitArea = "after:absolute";

/** Datzelfde klikvlak, 44px en midden op de knop. */
const centeredHitArea = `${hitArea} after:top-1/2 after:left-1/2 after:size-touch after:-translate-1/2`;

const variants: Record<Variant, string> = {
  /* Het klikvlak eindigt op de onderrand en ligt boven (`z-1`): de sync-pill
     eronder houdt zo zijn eigen 44px (LST-0140). Is het menu open, dan ligt
     alleen het klikvlak daarboven: met een kleine letter valt het menu over de
     onderrand van de knop (LST-0144). */
  outline: `relative z-1 grid size-icon-button-lg place-items-center rounded-md border border-line p-2 text-muted hover:border-accent-line hover:text-accent aria-expanded:z-auto aria-expanded:border-accent aria-expanded:bg-accent aria-expanded:text-on-accent disabled:cursor-default disabled:border-line disabled:text-disabled [&_svg]:block [&_svg]:size-full ${hitArea} after:-bottom-px after:left-1/2 after:size-touch after:-translate-x-1/2 aria-expanded:after:z-10`,
  ghost: `relative size-icon-button flex-none rounded-sm p-icon-button-pad text-icon hover:bg-accent-soft hover:text-accent [&_svg]:size-full ${centeredHitArea}`,
  /* De knop is in rem, het klikvlak nooit kleiner dan 44px (LST-0137). Het
     steekt met een kleine letter alleen onder de knop uit: erboven ligt het
     klikvlak van de sync-pill (LST-0149). */
  "ghost-round": `size-11 rounded-pill p-3 text-subtle transition-colors duration-quick ease-standard hover:bg-accent-soft hover:text-accent-dark focus-visible:bg-accent-soft focus-visible:text-accent-dark [&_svg]:size-full ${hitArea} after:top-px after:left-1/2 after:size-touch-grow after:-translate-x-1/2 after:rounded-pill`,
  close: `size-icon-button rounded-pill p-icon-button-pad text-muted hover:bg-paper hover:text-ink [&_svg]:size-full ${centeredHitArea}`,
  solid:
    "grid w-touch place-items-center rounded-md bg-accent text-on-accent hover:bg-accent-dark [&_svg]:w-6",
  field: `size-icon-button rounded-sm p-icon-button-pad text-muted hover:bg-accent-soft hover:text-accent [&_svg]:size-full ${centeredHitArea}`,
};

/** Gewapend (§8.6): oranje met wit icoon, ook bij hover en zonder hover. */
const armedLook =
  "transition-armed duration-quick ease-standard aria-pressed:bg-accent aria-pressed:text-on-accent aria-pressed:hover:bg-accent-dark aria-pressed:hover:text-on-accent";

const revealLook =
  "opacity-0 group-hover:opacity-100 focus:opacity-100 aria-pressed:opacity-100 max-sm:opacity-100 pointer-coarse:opacity-100";

const classes = computed(() => [
  "[&_svg]:fill-none [&_svg]:stroke-current [&_svg]:stroke-round",
  variants[props.variant],
  props.armed !== undefined && armedLook,
  props.reveal && revealLook,
]);

const el = ref<HTMLButtonElement | null>(null);

defineExpose({
  /** Zet de focus op de knop (bv. terug na het sluiten van een menu). */
  focus: () => el.value?.focus(),
});
</script>

<template>
  <button
    ref="el"
    :type="type"
    :class="classes"
    :aria-label="label"
    :aria-pressed="armed"
  >
    <slot />
  </button>
</template>
