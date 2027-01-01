<script setup lang="ts">
import IconPlus from "./icons/IconPlus.vue";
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
    class="rounded-xl border border-dashed border-line-dashed px-empty-x py-18 text-center"
  >
    <div
      class="mx-auto mb-4 grid size-11.5 place-items-center rounded-pill bg-accent-soft text-accent"
    >
      <IconPlus class="size-5 fill-none stroke-current stroke-round" />
    </div>
    <h2>{{ title }}</h2>
    <p
      class="mx-auto mt-2.5 mb-4.5 max-w-empty leading-lead text-balance text-muted"
    >
      {{ text }}
    </p>
    <UiButton variant="text" @click="emit('create')">
      {{ action }}
    </UiButton>
  </div>
</template>
