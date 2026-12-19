<script setup lang="ts">
import UiButton from "./ui/UiButton.vue";

/**
 * De lege staat van een overzicht: Lijstjes of Taken (LST-0051), zodat beide
 * er precies hetzelfde uitzien. De knop meldt `create`.
 */
defineProps<{
  title: string;
  text: string;
  action: string;
}>();

const emit = defineEmits<{ create: [] }>();
</script>

<template>
  <div
    class="rounded-xl border border-dashed border-line-dashed px-[25px] py-[72px] text-center"
  >
    <div
      class="mx-auto mb-[17px] grid size-[46px] place-items-center rounded-pill bg-accent-soft text-2xl text-accent"
    >
      +
    </div>
    <h2>{{ title }}</h2>
    <p
      class="mx-auto mt-[10px] mb-[18px] max-w-[300px] leading-[1.55] text-muted"
    >
      {{ text }}
    </p>
    <UiButton variant="text" @click="emit('create')">
      {{ action }}
    </UiButton>
  </div>
</template>
