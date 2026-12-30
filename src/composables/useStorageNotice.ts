import { readonly, ref } from "vue";

import { STORAGE_FULL } from "../lib/errorMessages";
import { storageWasFull } from "../lib/storage";
import type { TaskResult } from "./useTasks";

/**
 * Wat de gebruiker ziet als de opslag van het apparaat vol is (LST-0071,
 * AGENTS.md §7.5), nooit allebei voor één wijziging:
 *
 * - getypt in een veld: de rode lijn onder dat veld (`fieldResult`);
 * - al het andere: 5 seconden de rode balk van `App.vue` (`showStorageFull`).
 */
const STORAGE_BANNER_MS = 5000;

const visible = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;

/** De rode balk staat er nu. */
export const storageFullVisible = readonly(visible);

/** Toont de rode balk; een volgende mislukte wijziging start de 5 s opnieuw. */
export function showStorageFull(): void {
  hideStorageFull();
  visible.value = true;
  timer = setTimeout(hideStorageFull, STORAGE_BANNER_MS);
}

export function hideStorageFull(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  visible.value = false;
}

/** Een actie uit een veld: bij volle opslag een geweigerd resultaat met de tekst. */
export function fieldResult(action: () => TaskResult): TaskResult {
  let result: TaskResult = { ok: false, error: STORAGE_FULL };
  storageWasFull(() => {
    result = action();
  });
  return result;
}
