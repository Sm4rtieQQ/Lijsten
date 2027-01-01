<script setup lang="ts">
import { onBeforeUnmount, onMounted } from "vue";

import { useWhatsNew } from "../composables/useWhatsNew";
import UiButton from "./ui/UiButton.vue";
import UiDialog from "./ui/UiDialog.vue";
import UiDialogActions from "./ui/UiDialogActions.vue";

/**
 * "Wat is er nieuw" (§8.21): de korte regels van de nieuwste release die ze
 * heeft. Opent één keer vanzelf na een update, en altijd vanuit het
 * accountmenu. `App.vue` toont hem alleen naast de schermen van een ingelogde
 * gebruiker, dus nooit over het laadscherm, inloggen, bevestigen of herstel.
 */
const { release, open, openPendingWhatsNew } = useWhatsNew();

onMounted(() => {
  // Nooit bovenop een andere dialoog; hij blijft dan staan voor de volgende start.
  if (!document.querySelector("dialog[open]")) openPendingWhatsNew();
});
onBeforeUnmount(() => {
  open.value = false;
});
</script>

<template>
  <UiDialog
    v-if="release"
    v-model:open="open"
    size="sm"
    closable
    data-testid="whats-new"
  >
    <template #eyebrow>Versie {{ release.version }}</template>
    <template #title>Wat is er nieuw</template>
    <ul class="m-0 grid list-none gap-3 p-0">
      <li
        v-for="(line, index) in release.lines"
        :key="index"
        class="text-sm leading-normal"
      >
        <b class="font-bold">{{ line.lead }}</b> {{ line.text }}
      </li>
    </ul>
    <UiDialogActions>
      <UiButton @click="open = false">Sluiten</UiButton>
    </UiDialogActions>
  </UiDialog>
</template>
