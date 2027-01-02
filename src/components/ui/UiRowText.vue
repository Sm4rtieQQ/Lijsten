<script setup lang="ts">
/**
 * De tekst van een `UiRow`; erop tikken vinkt af. Afgevinkt grijs en
 * doorgestreept (§8.5). Gewone tekst, geen knop: voor toetsenbord en
 * schermlezer is het vinkje de enige knop om af te vinken (LST-0079).
 *
 * Een onzichtbaar klikvlak maakt hem 44px hoog (§9, LST-0139, LST-0140); waar
 * dat van het vinkje overlapt, ligt het vinkje boven (`z-1`, binnen de rij).
 *
 * Een woord dat langer is dan de regel breekt af (LST-0154).
 */
</script>

<template>
  <span
    class="relative min-w-0 flex-1 cursor-pointer px-0.5 py-2 text-base leading-row break-words text-ink group-data-done:text-done group-data-done:line-through after:absolute after:inset-x-0 after:top-1/2 after:h-touch after:-translate-y-1/2"
    ><slot
  /></span>
</template>
