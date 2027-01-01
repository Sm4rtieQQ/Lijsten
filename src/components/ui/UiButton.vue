<script setup lang="ts">
import { computed, useSlots } from "vue";

/**
 * Knop met tekst (GitHub-issue #15):
 * - `primary`: oranje vlak, de hoofdactie (pijl via `#trailing`);
 * - `secondary`: oranje tekst met rand (bv. registreren);
 * - `text`: oranje tekst zonder rand (bv. "Wachtwoord vergeten?");
 * - `text-muted`: grijze tekst (bv. terug naar het overzicht);
 * - `outline`: donkere tekst met rand (bv. annuleren in een dialoog);
 * - `danger`: oranje, een destructieve bevestiging (even hoog als
 *   `outline`, kleinere tekst dan `primary`).
 *
 * `armed` (alleen als de knop een twee-stapsbevestiging is, §8.6) zet
 * `aria-pressed`; de gewapende stijl hangt aan dat attribuut en is dus
 * zonder hover zichtbaar. Zonder `armed` krijgt de knop geen `aria-pressed`.
 * Een gebruiker geeft alleen layoutklassen mee (marge, breedte, uitlijning).
 *
 * `trailingClass` zegt wanneer `#trailing` vervalt, bv. `@max-…:sr-only` als de
 * pijl niet naast de tekst past (LST-0141).
 */
type Variant =
  "primary" | "secondary" | "text" | "text-muted" | "outline" | "danger";
type Size = "md" | "sm";

const props = withDefaults(
  defineProps<{
    variant?: Variant;
    size?: Size;
    type?: "button" | "submit" | "reset";
    block?: boolean;
    armed?: boolean | undefined;
    trailingClass?: string;
  }>(),
  {
    variant: "primary",
    size: "md",
    type: "button",
    block: false,
    // Geen `false`: zonder `armed` hoort er geen `aria-pressed` op de knop.
    armed: undefined,
    trailingClass: "",
  },
);

const slots = useSlots();

const variants: Record<Variant, string> = {
  primary:
    "flex justify-center gap-[10px] rounded-md bg-accent p-[14px] font-bold text-on-accent hover:bg-accent-dark",
  secondary:
    "min-h-touch rounded-md border border-line p-[11px] font-bold text-accent enabled:hover:border-accent enabled:hover:bg-accent-soft disabled:cursor-default disabled:opacity-60",
  /* Onzichtbaar klikvlak van 44px hoog: het uiterlijk en de indeling blijven. */
  text: "relative font-bold text-accent after:absolute after:inset-x-0 after:top-1/2 after:h-touch after:-translate-y-1/2 after:content-[''] hover:text-accent-dark disabled:cursor-default disabled:text-disabled",
  /* 32px hoog; het onzichtbare vlak maakt het klikvlak 44px (§9). */
  "text-muted":
    "relative flex items-center gap-[3px] py-[5px] text-sm font-semibold text-muted after:absolute after:inset-x-0 after:-inset-y-1.5 after:my-auto after:min-h-touch after:content-[''] hover:text-ink",
  outline:
    "min-h-touch rounded-md border border-line px-[18px] py-[10px] text-sm font-bold text-ink hover:border-accent hover:bg-accent-soft",
  danger:
    "min-h-touch rounded-md border border-transparent bg-accent px-[18px] py-[10px] text-sm font-bold text-on-accent hover:bg-accent-dark",
};

const sizes: Record<Size, string> = {
  md: "",
  sm: "text-sm",
};

/** Een tekstknop met een icoon ervoor (bv. afgevinkte items verwijderen). */
const textWithIcon = "inline-flex items-center gap-1.5 py-1";

/** Gewapend (§8.6): oranje met witte tekst, ook bij hover. */
const armedLook =
  "transition-[background-color,color,opacity,padding] duration-180 ease-[ease] aria-pressed:rounded-md aria-pressed:bg-accent aria-pressed:px-2 aria-pressed:text-on-accent aria-pressed:hover:bg-accent-dark aria-pressed:hover:text-on-accent";

const classes = computed(() => [
  "[&_svg]:fill-none [&_svg]:stroke-current [&_svg]:[stroke-linecap:round] [&_svg]:[stroke-linejoin:round]",
  variants[props.variant],
  sizes[props.size],
  props.block && "w-full",
  props.variant === "text" && slots.icon && textWithIcon,
  props.armed !== undefined && armedLook,
]);
</script>

<template>
  <button :type="type" :class="classes" :aria-pressed="armed">
    <slot name="icon" />
    <slot />
    <span
      v-if="$slots.trailing"
      class="text-lg leading-4"
      :class="trailingClass"
    >
      <slot name="trailing" />
    </span>
  </button>
</template>
