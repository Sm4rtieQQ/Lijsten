<script setup lang="ts">
/**
 * De zwevende kopie van wat gesleept wordt (AGENTS.md §8.15): een lichte
 * kanteling boven alles, geen klikdoel en onzichtbaar voor de schermlezer. De
 * slot is de kaart of rij zelf; die brengt rand, achtergrond en schaduw mee.
 * De plaats op het scherm geeft de aanroeper mee als `style`. Met
 * `data-over-arrow` is de kopie doorzichtig, zodat de pijl eronder te zien is.
 *
 * `tag`: `ul` om een rij (`<li>`), `div` om een kaart.
 */
defineOptions({ inheritAttrs: false });
withDefaults(defineProps<{ tag?: "div" | "ul" }>(), { tag: "div" });
</script>

<template>
  <Teleport to="body">
    <component
      :is="tag"
      v-bind="$attrs"
      class="pointer-events-none fixed z-60 origin-ghost scale-ghost rotate-ghost transition-opacity duration-quick ease-standard data-over-arrow:opacity-45 motion-reduce:scale-none motion-reduce:rotate-none"
      data-drag-ghost
      aria-hidden="true"
      inert
    >
      <slot />
    </component>
  </Teleport>
</template>
