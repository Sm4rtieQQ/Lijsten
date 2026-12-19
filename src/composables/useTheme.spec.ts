import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DARK_QUERY, THEME_COLOR, THEME_STORAGE_KEY } from "../lib/theme";
import { startTheme, useTheme, type ThemeEnv } from "./useTheme";

/** Een `MediaQueryList` waarvan de test `matches` kan omzetten. */
function fakeMedia(initial: boolean) {
  const listeners = new Set<() => void>();
  const list = {
    matches: initial,
    media: DARK_QUERY,
    addEventListener: (_: "change", fn: () => void) => listeners.add(fn),
    removeEventListener: (_: "change", fn: () => void) => {
      listeners.delete(fn);
    },
  };
  return {
    list,
    listeners,
    set(matches: boolean) {
      list.matches = matches;
      for (const fn of listeners) fn();
    },
  };
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

describe("useTheme — Weergave (LST-0053)", () => {
  let doc: Document;
  let media: ReturnType<typeof fakeMedia>;
  let storage: ReturnType<typeof memoryStorage>;
  let bars: string[];
  let stop: (() => void) | null;

  function start(overrides: Partial<ThemeEnv> = {}) {
    stop = startTheme({
      doc,
      storage,
      matchMedia: (query) => {
        expect(query).toBe(DARK_QUERY);
        return media.list;
      },
      setSystemBars: (theme) => bars.push(theme),
      ...overrides,
    });
  }

  const html = () => doc.documentElement;
  const metaColor = () =>
    doc.querySelector('meta[name="theme-color"]')?.getAttribute("content");

  beforeEach(() => {
    doc = document.implementation.createHTMLDocument("theme");
    const meta = doc.createElement("meta");
    meta.name = "theme-color";
    meta.content = THEME_COLOR.light;
    doc.head.append(meta);
    media = fakeMedia(false);
    storage = memoryStorage();
    bars = [];
    stop = null;
  });

  afterEach(() => {
    stop?.();
    useTheme().setThemePreference("system");
  });

  it("standaard Systeem: volgt het toestel", () => {
    media = fakeMedia(true);
    start();
    expect(useTheme().preference.value).toBe("system");
    expect(useTheme().theme.value).toBe("dark");
    expect(html().dataset.theme).toBe("dark");
    expect(metaColor()).toBe(THEME_COLOR.dark);
    expect(bars).toEqual(["dark"]);
  });

  it("leest de opgeslagen voorkeur van dit toestel", () => {
    storage = memoryStorage({ [THEME_STORAGE_KEY]: "dark" });
    start();
    expect(useTheme().preference.value).toBe("dark");
    expect(html().dataset.theme).toBe("dark");
  });

  it("een onbekende opgeslagen waarde wordt Systeem", () => {
    storage = memoryStorage({ [THEME_STORAGE_KEY]: "paars" });
    start();
    expect(useTheme().preference.value).toBe("system");
    expect(html().dataset.theme).toBe("light");
  });

  it("op Systeem volgt het thema een wissel van het toestel live", () => {
    start();
    expect(html().dataset.theme).toBe("light");
    media.set(true);
    expect(useTheme().theme.value).toBe("dark");
    expect(html().dataset.theme).toBe("dark");
    expect(metaColor()).toBe(THEME_COLOR.dark);
    expect(bars).toEqual(["light", "dark"]);
    media.set(false);
    expect(html().dataset.theme).toBe("light");
  });

  it("op Licht of Donker negeert het een wissel van het toestel", () => {
    start();
    useTheme().setThemePreference("light");
    media.set(true);
    expect(html().dataset.theme).toBe("light");
    useTheme().setThemePreference("dark");
    media.set(false);
    expect(html().dataset.theme).toBe("dark");
  });

  it("een keuze wordt meteen toegepast en per toestel onthouden", () => {
    start();
    useTheme().setThemePreference("dark");
    expect(useTheme().preference.value).toBe("dark");
    expect(html().dataset.theme).toBe("dark");
    expect(metaColor()).toBe(THEME_COLOR.dark);
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe("dark");
    expect(bars.at(-1)).toBe("dark");

    useTheme().setThemePreference("system");
    expect(storage.data.get(THEME_STORAGE_KEY)).toBe("system");
    expect(html().dataset.theme).toBe("light");
  });

  it("zonder werkende opslag blijft de keuze in deze sessie gelden", () => {
    start({
      storage: {
        getItem: () => {
          throw new Error("geen opslag");
        },
        setItem: () => {
          throw new Error("geen opslag");
        },
      },
    });
    expect(useTheme().preference.value).toBe("system");
    useTheme().setThemePreference("dark");
    expect(html().dataset.theme).toBe("dark");
  });

  it("stoppen haalt de listener weg", () => {
    start();
    expect(media.listeners.size).toBe(1);
    stop?.();
    stop = null;
    expect(media.listeners.size).toBe(0);
  });

  it("een fout van de systeembalken breekt het thema niet", () => {
    start({
      setSystemBars: () => {
        throw new Error("geen native");
      },
    });
    useTheme().setThemePreference("dark");
    expect(html().dataset.theme).toBe("dark");
  });
});
