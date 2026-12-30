<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";

import { showStorageFull } from "../composables/useStorageNotice";
import { STORAGE_FULL } from "../lib/errorMessages";
import { storageWasFull } from "../lib/storage";
import { MAX_TITLE_LENGTH, titleSize } from "../lib/titleSize";
import UiAccentLine from "./ui/UiAccentLine.vue";
import UiFieldError from "./ui/UiFieldError.vue";
import UiInput from "./ui/UiInput.vue";

/**
 * De titel van een lijst of takenlijst als invoerveld (§8.16): hij volgt de
 * lijst en wordt bij `change` opgeslagen. Weigert `save` de naam (leeg of
 * ongeldig), dan komt de oude titel terug. Is de opslag vol, dan blijft de
 * getypte naam staan met de rode lijn eronder tot de gebruiker verder typt
 * (§7.5); sluit de pagina eerder, dan neemt de rode balk het over.
 */
const props = defineProps<{
  title: string;
  /** `aria-label` van het veld (`Naam van het lijstje` / `Naam van de takenlijst`). */
  label: string;
  /** Slaat de naam op; `false` = geweigerd. */
  save: (title: string) => boolean;
}>();

const draft = ref("");
const error = ref<string | null>(null);
/** Er staat een naam die de volle opslag weigerde, ook als de rode lijn al weg is. */
let unsaved = false;
watch(
  () => props.title,
  (title) => {
    // Een geweigerde naam is nog niet bewaard: een wijziging van buiten (sync)
    // haalt die niet weg.
    if (!unsaved) draft.value = title;
  },
  { immediate: true },
);
/** Volgt het veld tijdens het typen, zodat de letter meteen meekrimpt (#47). */
const draftSize = computed(() => titleSize(draft.value));

// De fout verdwijnt zodra de gebruiker verder typt.
watch(draft, () => {
  error.value = null;
});

function onChange(): void {
  let saved = false;
  const full = storageWasFull(() => {
    saved = props.save(draft.value);
  });
  unsaved = full;
  error.value = full ? STORAGE_FULL : null;
  if (!full && !saved) draft.value = props.title;
}

/**
 * De browser vuurt geen `change` als de tekst weer die van de vorige `change` is.
 * Enter probeert een geweigerde naam daarom zelf nog eens, en blur ook zodra de
 * rode lijn door verder typen weg is.
 */
function onEnter(): void {
  if (unsaved) onChange();
}
function onBlur(): void {
  if (unsaved && !error.value) onChange();
}

onBeforeUnmount(() => {
  if (unsaved) showStorageFull();
});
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
        :aria-invalid="error ? 'true' : undefined"
        @change="onChange"
        @keydown.enter="onEnter"
        @blur="onBlur"
      />
      <UiAccentLine grow class="absolute bottom-0 left-0" />
    </div>
    <UiFieldError v-if="error" class="mt-2">
      {{ error }}
    </UiFieldError>
  </header>
</template>
