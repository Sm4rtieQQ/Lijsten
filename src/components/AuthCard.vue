<script setup lang="ts">
import UiEyebrow from "./ui/UiEyebrow.vue";

/** Gedeelde kaart voor de auth-schermen: eyebrow + `Lijstjes` + vinkje. */
defineProps<{ eyebrow: string }>();
</script>

<template>
  <section class="animate-fade">
    <div
      class="mx-auto mt-auth-top max-w-auth rounded-xl border border-line bg-surface px-auth-x py-auth-y shadow-md"
    >
      <div class="mb-4.5 flex items-center justify-between">
        <div>
          <UiEyebrow class="mb-1">{{ eyebrow }}</UiEyebrow>
          <h1 class="mb-3">Lijstjes</h1>
        </div>
        <div
          class="grid size-12 place-items-center rounded-lg bg-accent text-2xl font-bold text-on-accent"
          aria-hidden="true"
        >
          &#10003;
        </div>
      </div>
      <slot />
    </div>
  </section>
</template>
