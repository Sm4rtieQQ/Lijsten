<script setup lang="ts">
// Klein oranje kopje in hoofdletterafstand. Geen eigen marge: de aanroeper
// geeft die mee (alleen layoutklassen). `sm` is het kleinere label in het
// accountmenu.
withDefaults(defineProps<{ size?: "md" | "sm" }>(), { size: "md" });

const sizes = {
  md: "text-xs",
  sm: "text-xs",
} as const;
</script>

<template>
  <p
    :class="['font-bold tracking-[1.45px] text-accent', sizes[size]]"
    :data-size="size"
  >
    <slot />
  </p>
</template>
