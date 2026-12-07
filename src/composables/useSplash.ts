import { ref, type Ref } from "vue";

// Minimumtoonduur van het laadscherm (AGENTS.md §8.7: "altijd eerst het
// laadscherm, ook als de sessie meteen bekend is"). Zonder sessie is
// `getSession()` puur lokaal en resolved binnen een microtask; zonder deze
// vloer zou de splash geen enkele frame zichtbaar zijn.
export const MIN_SPLASH_MS = 400;

// Vangnet tijdens de eerste hydrate (§8.7): een trage server blokkeert de app
// nooit langer dan dit.
export const HYDRATE_MAX_MS = 3000;

export interface UseSplash {
  hydrating: Ref<boolean>;
  minSplashDone: Ref<boolean>;
  startMinSplash: () => void;
  beginHydrate: (hydration: Promise<unknown>) => void;
  stopHydrating: () => void;
  dispose: () => void;
}

/**
 * Timers van het laadscherm (§8.7). De component beslist zelf wanneer het
 * scherm zichtbaar is (`!initialized || hydrating || !minSplashDone`) en roept
 * `startMinSplash` aan in `onMounted` en `dispose` in `onBeforeUnmount` (§5).
 */
export function useSplash(): UseSplash {
  const hydrating = ref(false);
  const minSplashDone = ref(false);
  let hydrateTimer: ReturnType<typeof setTimeout> | null = null;
  let minSplashTimer: ReturnType<typeof setTimeout> | null = null;

  function clearHydrateTimer(): void {
    if (hydrateTimer) {
      clearTimeout(hydrateTimer);
      hydrateTimer = null;
    }
  }

  function startMinSplash(): void {
    minSplashTimer = setTimeout(() => {
      minSplashTimer = null;
      minSplashDone.value = true;
    }, MIN_SPLASH_MS);
  }

  function beginHydrate(hydration: Promise<unknown>): void {
    hydrating.value = true;
    clearHydrateTimer();
    hydrateTimer = setTimeout(() => {
      hydrateTimer = null;
      hydrating.value = false;
    }, HYDRATE_MAX_MS);
    void hydration.finally(() => {
      clearHydrateTimer();
      hydrating.value = false;
    });
  }

  function stopHydrating(): void {
    clearHydrateTimer();
    hydrating.value = false;
  }

  function dispose(): void {
    stopHydrating();
    if (minSplashTimer) {
      clearTimeout(minSplashTimer);
      minSplashTimer = null;
    }
  }

  return {
    hydrating,
    minSplashDone,
    startMinSplash,
    beginHydrate,
    stopHydrating,
    dispose,
  };
}
