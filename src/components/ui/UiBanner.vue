<script setup lang="ts">
/**
 * De korte melding boven in beeld (AGENTS.md §7.5/§7.6): een pil die over de
 * pagina ligt. De tekst is de slot; hoe lang hij staat regelt de aanroeper.
 *
 * - `success`: iets is gelukt (`role="status"`), met een lijn eromheen.
 * - `negative`: een wijziging is niet bewaard (`role="alert"`), zonder lijn.
 */
type Tone = "success" | "negative";

defineProps<{ tone: Tone }>();

const base =
  "fixed top-safe-top left-1/2 z-30 mt-3.5 max-w-banner -translate-x-1/2 rounded-pill border px-4.5 py-2.5 text-sm font-bold shadow-md";

const tones: Record<Tone, string> = {
  success: "border-success-line bg-success-soft text-success",
  negative: "w-max border-transparent bg-negative-soft text-negative",
};
</script>

<template>
  <p
    :class="[base, tones[tone]]"
    :data-tone="tone"
    :role="tone === 'negative' ? 'alert' : 'status'"
  >
    <slot />
  </p>
</template>
