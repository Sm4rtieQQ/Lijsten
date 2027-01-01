import { computed, ref, type ComputedRef, type Ref } from "vue";

import { loadLists, loadSeenVersion, saveSeenVersion } from "../lib/storage";
import { compareVersions, isNewerVersion } from "../lib/whatsNew";
import type { WhatsNewRelease } from "../lib/whatsNew";
import { whatsNewData } from "../lib/whatsNewData";

/**
 * "Wat is er nieuw" (§8.21): of de popup na een update vanzelf opent, en de
 * open/dicht-stand die het menu en de popup delen. Singleton-state.
 */
const open = ref(false);

/** De gebruiker voor wie de popup nog vanzelf moet openen. */
let pendingUserId: string | null = null;

interface UseWhatsNew {
  release: ComputedRef<WhatsNewRelease | null>;
  open: Ref<boolean>;
  /** Vanuit het menu: altijd, los van wat al gezien is. */
  openWhatsNew: () => void;
  /** Na een update: opent één keer, en onthoudt dat pas als hij echt opent. */
  openPendingWhatsNew: () => void;
}

// Volle of geblokkeerde opslag houdt de start nooit tegen: hooguit komt de
// popup een volgende keer nog eens.
function readSeenVersion(userId: string): string | null {
  try {
    const seen = loadSeenVersion(userId);
    // Een onleesbare waarde telt als "nog nooit gezien".
    return seen !== null && compareVersions(seen, seen) === 0 ? seen : null;
  } catch {
    return null;
  }
}

function hasCachedLists(userId: string): boolean {
  try {
    return loadLists(userId) !== null;
  } catch {
    return false;
  }
}

/** Een oudere app na een nieuwere laat de nieuwste geziene versie staan. */
function markSeen(userId: string): void {
  const seen = readSeenVersion(userId);
  if (seen !== null && !isNewerVersion(whatsNewData.version, seen)) return;
  try {
    saveSeenVersion(userId, whatsNewData.version);
  } catch {
    // zie hierboven
  }
}

/**
 * Beslist bij het inloggen of starten of er iets nieuws te tonen is. Aanroepen
 * vóór de eerste pull: die vult de cache, en juist een toestel zonder cache
 * (nieuwe installatie, nieuw toestel, na uitloggen) krijgt geen popup.
 */
export function prepareWhatsNew(userId: string): void {
  open.value = false;
  pendingUserId = null;
  const { release } = whatsNewData;
  const seen = readSeenVersion(userId);
  const isNews =
    release !== null &&
    (seen === null
      ? hasCachedLists(userId)
      : isNewerVersion(release.version, seen));
  if (isNews) pendingUserId = userId;
  else markSeen(userId);
}

function openWhatsNew(): void {
  if (whatsNewData.release) open.value = true;
}

function openPendingWhatsNew(): void {
  if (pendingUserId === null) return;
  markSeen(pendingUserId);
  pendingUserId = null;
  openWhatsNew();
}

export function useWhatsNew(): UseWhatsNew {
  return {
    release: computed(() => whatsNewData.release),
    open,
    openWhatsNew,
    openPendingWhatsNew,
  };
}
