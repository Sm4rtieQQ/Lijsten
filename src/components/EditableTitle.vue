<script setup lang="ts">
import { computed, ref, watch } from "vue";

import { MAX_TITLE_LENGTH, titleSize } from "../lib/titleSize";
import UiAccentLine from "./ui/UiAccentLine.vue";
import UiInput from "./ui/UiInput.vue";

/**
 * De titel van een lijst of takenlijst als invoerveld (§8.16): hij volgt de
 * lijst en wordt bij `change` opgeslagen. Weigert `save` de naam (leeg of
 * ongeldig), dan komt de oude titel terug.
 */
const props = defineProps<{
  title: string;
  /** `aria-label` van het veld (`Naam van het lijstje` / `Naam van de takenlijst`). */
  label: string;
  /** Slaat de naam op; `false` = geweigerd. */
  save: (title: string) => boolean;
}>();

const draft = ref("");
watch(
  () => props.title,
  (title) => {
    draft.value = title;
  },
  { immediate: true },
);
/** Volgt het veld tijdens het typen, zodat de letter meteen meekrimpt (#47). */
const draftSize = computed(() => titleSize(draft.value));

function onChange(): void {
  if (!props.save(draft.value)) draft.value = props.title;
}
</script>

<template>
  <!-- De titel krijgt de hele rij; de pill staat in de rij eronder (§7.4). -->
  <header class="mb-[18px]" data-testid="title-row">
    <div class="relative min-w-0">
      <!-- De oranje lijn groeit mee zolang de titel focus heeft. -->
      <UiInput
        v-model="draft"
        variant="bare"
        class="peer w-full pb-[9px] font-display text-4xl font-semibold tracking-[-0.045em] text-ellipsis data-[title-size=md]:text-3xl data-[title-size=sm]:text-2xl max-sm:text-3xl max-sm:data-[title-size=md]:text-2xl max-sm:data-[title-size=sm]:text-xl"
        type="text"
        :maxlength="MAX_TITLE_LENGTH"
        :data-title-size="draftSize"
        :aria-label="label"
        @change="onChange"
      />
      <UiAccentLine grow class="absolute bottom-0 left-0" />
    </div>
  </header>
</template>
