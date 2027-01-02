<script setup lang="ts">
import UiAccentLine from "./ui/UiAccentLine.vue";
import UiEyebrow from "./ui/UiEyebrow.vue";

/**
 * Gedeelde kaart voor de auth-schermen: eyebrow, en `Lijstjes` met de oranje
 * streep eronder, zoals op het laadscherm (LST-0112).
 */
defineProps<{ eyebrow: string }>();
</script>

<template>
  <section class="animate-fade">
    <div
      class="mx-auto mt-auth-top max-w-auth rounded-xl border border-line bg-surface px-auth-x py-auth-y shadow-md"
    >
      <div class="mb-6">
        <UiEyebrow class="mb-1">{{ eyebrow }}</UiEyebrow>
        <h1 class="mb-3">Lijstjes</h1>
        <UiAccentLine class="block" />
      </div>
      <slot />
    </div>
  </section>
</template>
