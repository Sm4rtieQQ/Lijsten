/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  DARK_QUERY,
  THEME_COLOR,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
  parseThemePreference,
  resolveTheme,
} from "./theme";

describe("theme — voorkeur en opgelost thema (LST-0053)", () => {
  it("de voorkeuren zijn Licht, Donker en Systeem, in die volgorde", () => {
    expect(THEME_PREFERENCES).toEqual(["light", "dark", "system"]);
  });

  it("de key is per toestel, zonder userId", () => {
    expect(THEME_STORAGE_KEY).toBe("lijstjes:theme");
  });

  it.each([
    ["light", "light"],
    ["dark", "dark"],
    ["system", "system"],
    [null, "system"],
    ["", "system"],
    ["Dark", "system"],
    ['"dark"', "system"],
    [undefined, "system"],
  ])("parseThemePreference(%j) is %s", (raw, expected) => {
    expect(parseThemePreference(raw)).toBe(expected);
  });

  it.each([
    ["light", false, "light"],
    ["light", true, "light"],
    ["dark", false, "dark"],
    ["dark", true, "dark"],
    ["system", false, "light"],
    ["system", true, "dark"],
  ] as const)(
    "resolveTheme(%s, systeem donker %s) is %s",
    (pref, dark, out) => {
      expect(resolveTheme(pref, dark)).toBe(out);
    },
  );

  it("theme-color is de papierkleur van elk thema (tokens.css)", () => {
    const css = readFileSync(resolve("src/styles/tokens.css"), "utf8");
    const darkBlock = css.slice(css.indexOf(':root[data-theme="dark"]'));
    expect(css).toContain(`--color-paper: ${THEME_COLOR.light};`);
    expect(darkBlock).toContain(`--color-paper: ${THEME_COLOR.dark};`);
  });
});

describe("index.html zet het thema vóór de eerste paint", () => {
  const html = readFileSync(resolve("index.html"), "utf8");
  const head = html.slice(0, html.indexOf("</head>"));
  const script = /<script>([\s\S]*?)<\/script>/.exec(head)?.[1] ?? "";

  it("heeft een inline script in de head, vóór de module", () => {
    expect(script).not.toBe("");
    expect(html.indexOf("<script>")).toBeLessThan(
      html.indexOf('<script type="module"'),
    );
  });

  it("leest dezelfde key, media query en kleuren als theme.ts", () => {
    expect(script).toContain(THEME_STORAGE_KEY);
    expect(script).toContain(DARK_QUERY);
    expect(script).toContain(THEME_COLOR.light);
    expect(script).toContain(THEME_COLOR.dark);
  });

  it("heeft een theme-color-meta met de lichte papierkleur als start", () => {
    expect(head).toContain(
      `<meta name="theme-color" content="${THEME_COLOR.light}" />`,
    );
  });

  /** Voert het inline script uit tegen een nep-omgeving. */
  function run(stored: string | null, systemDark: boolean, throws = false) {
    const meta = { content: THEME_COLOR.light };
    const root = { dataset: {} as Record<string, string> };
    const env = {
      localStorage: {
        getItem: (key: string) => {
          if (throws) throw new Error("geen opslag");
          return key === THEME_STORAGE_KEY ? stored : null;
        },
      },
      matchMedia: (query: string) => ({
        matches: query === DARK_QUERY && systemDark,
      }),
      document: {
        documentElement: root,
        querySelector: (selector: string) =>
          selector === 'meta[name="theme-color"]' ? meta : null,
      },
    };
    new Function("localStorage", "matchMedia", "document", script)(
      env.localStorage,
      env.matchMedia,
      env.document,
    );
    return { theme: root.dataset.theme, color: meta.content };
  }

  it.each([
    ["dark", false, "dark"],
    ["light", true, "light"],
    ["system", true, "dark"],
    ["system", false, "light"],
    [null, true, "dark"],
    ["onzin", false, "light"],
  ] as const)("opgeslagen %j, systeem donker %s → %s", (stored, dark, out) => {
    const result = run(stored, dark);
    expect(result.theme).toBe(out);
    expect(result.color).toBe(THEME_COLOR[out]);
  });

  it("zonder opslag (privémodus) volgt het systeem en gooit het niet", () => {
    expect(run(null, true, true).theme).toBe("dark");
  });
});
