<script setup lang="ts">
/**
 * De melding in een auth-formulier (AGENTS.md §7.5), voorgelezen zonder te
 * onderbreken. Altijd aanwezig, ook leeg: zo houdt hij zijn plek en leest een
 * schermlezer een nieuwe tekst voor. De tekst is de slot.
 */
</script>

<template>
  <p
    class="min-h-form-message text-sm text-accent"
    data-testid="auth-message"
    role="status"
    aria-live="polite"
  >
    <slot />
  </p>
</template>
