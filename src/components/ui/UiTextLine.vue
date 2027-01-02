<script setup lang="ts">
/**
 * Een regel tekst op de plek van een lijst die er (nog) niet is. De plaats
 * (marge) geeft de aanroeper mee; een `role` of `data-testid` ook.
 *
 * - `loading`: `Lijstjes ophalen…`, gecentreerd;
 * - `muted`: een melding, zoals waarom een oude dag niet te tonen is;
 * - `empty`: er is niets, zoals `Niets gepland.`.
 */
type Tone = "loading" | "muted" | "empty";

withDefaults(defineProps<{ tone?: Tone }>(), { tone: "muted" });

const tones: Record<Tone, string> = {
  loading: "text-center text-muted",
  muted: "text-muted",
  empty: "text-empty",
};
</script>

<template>
  <p :class="['text-sm', tones[tone]]">
    <slot />
  </p>
</template>
