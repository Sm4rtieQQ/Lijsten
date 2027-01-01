import { ref } from "vue";

/**
 * Staat het venster met niet verstuurde wijzigingen open (LST-0070)? Elke
 * sync-pill opent hetzelfde venster en `App.vue` toont het: zo blijft het staan
 * als de pagina erachter verdwijnt, zoals bij het weggooien van het lijstje dat
 * nu open is.
 */
const showParked = ref(false);

export function useParkedDialog() {
  return { showParked };
}
