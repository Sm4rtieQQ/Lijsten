import { SystemBars, SystemBarsStyle } from "@capacitor/core";
import { readonly, ref, type Ref } from "vue";

import { isNativePlatform } from "../lib/platform";
import {
  DARK_QUERY,
  THEME_COLOR,
  THEME_STORAGE_KEY,
  parseThemePreference,
  resolveTheme,
  type Theme,
  type ThemePreference,
} from "../lib/theme";

/**
 * Weergave (LST-0053): Licht, Donker of Systeem, per toestel onthouden.
 * `index.html` zet het thema al vóór de eerste paint; `startTheme` (App.vue,
 * `onMounted`, §5) neemt het over: het leest de voorkeur, volgt het toestel
 * live zolang de voorkeur Systeem is, en past het thema toe op
 * `<html data-theme>`, de `theme-color`-meta en de Android-systeembalken.
 */

/** Het deel van een `MediaQueryList` dat hier nodig is. */
interface MediaList {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
}

export interface ThemeEnv {
  doc: Document | undefined;
  storage: Pick<Storage, "getItem" | "setItem"> | undefined;
  matchMedia: ((query: string) => MediaList) | undefined;
  /** Kleur van de iconen in de status- en navigatiebalk (alleen native). */
  setSystemBars: (theme: Theme) => void;
}

const preference = ref<ThemePreference>("system");
const theme = ref<Theme>("light");
let env: ThemeEnv | null = null;
let media: MediaList | null = null;

function setNativeSystemBars(next: Theme): void {
  if (!isNativePlatform()) return;
  // Dark = lichte iconen op een donkere achtergrond (Capacitor 9 SystemBars).
  const style = next === "dark" ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
  void SystemBars.setStyle({ style }).catch(() => undefined);
}

function defaultEnv(): ThemeEnv {
  let storage: ThemeEnv["storage"];
  try {
    storage = globalThis.localStorage;
  } catch {
    storage = undefined; // opslag geblokkeerd: de keuze geldt alleen nu
  }
  return {
    doc: globalThis.document,
    storage,
    matchMedia:
      typeof globalThis.matchMedia === "function"
        ? (query) => globalThis.matchMedia(query)
        : undefined,
    setSystemBars: setNativeSystemBars,
  };
}

function apply(): void {
  const next = resolveTheme(preference.value, media?.matches === true);
  theme.value = next;
  const doc = env?.doc;
  if (doc) {
    doc.documentElement.dataset.theme = next;
    doc
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", THEME_COLOR[next]);
  }
  try {
    env?.setSystemBars(next);
  } catch {
    // de systeembalken zijn bijzaak; het thema zelf staat al
  }
}

function onSystemChange(): void {
  if (preference.value === "system") apply();
}

function readStored(from: ThemeEnv): string | null {
  try {
    return from.storage?.getItem(THEME_STORAGE_KEY) ?? null;
  } catch {
    return null; // opslag geblokkeerd: Systeem
  }
}

/** Start de weergave; geeft de stopfunctie terug. */
export function startTheme(next: ThemeEnv = defaultEnv()): () => void {
  env = next;
  preference.value = parseThemePreference(readStored(next));
  media = next.matchMedia?.(DARK_QUERY) ?? null;
  media?.addEventListener("change", onSystemChange);
  apply();

  const own = media;
  return () => {
    own?.removeEventListener("change", onSystemChange);
    if (media === own) media = null;
    if (env === next) env = null;
  };
}

function setThemePreference(next: ThemePreference): void {
  preference.value = next;
  try {
    env?.storage?.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // opslag vol of geblokkeerd: de keuze geldt in deze sessie
  }
  apply();
}

export function useTheme(): {
  preference: Readonly<Ref<ThemePreference>>;
  theme: Readonly<Ref<Theme>>;
  setThemePreference: (next: ThemePreference) => void;
} {
  return {
    preference: readonly(preference),
    theme: readonly(theme),
    setThemePreference,
  };
}
