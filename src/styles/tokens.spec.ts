/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Vitest vervangt CSS-imports door een lege string, dus de stijlbestanden
 * worden rechtstreeks van schijf gelezen, vanaf de projectroot (de werkmap
 * van Vitest).
 */
const read = (path: string): string => readFileSync(resolve(path), "utf8");

const tokensCss = read("src/styles/tokens.css");
const mainCss = read("src/styles/main.css");

/** Alle bron- en stijlbestanden (geen specs), om tokenverwijzingen te controleren. */
const sources = Object.fromEntries(
  readdirSync(resolve("src"), { recursive: true, encoding: "utf8" })
    .filter(
      (file) => /\.(vue|css|ts)$/.test(file) && !file.endsWith(".spec.ts"),
    )
    .map((file) => [file, read(`src/${file}`)]),
);

/** Waarde van een custom property, of `undefined`. */
function token(css: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|[\\s;{])${name}:\\s*([^;]+);`).exec(css);
  return match?.[1]?.trim();
}

describe("main.css", () => {
  it("legt de laagvolgorde vast, zonder laag legacy", () => {
    expect(mainCss).toContain("@layer theme, base, components, utilities;");
    expect(mainCss).not.toContain("legacy");
  });

  it("importeert Tailwind en de tokens", () => {
    expect(mainCss).toContain('@import "tailwindcss";');
    expect(mainCss).toContain('@import "./tokens.css";');
  });

  it("importeert de zelf gehoste fonts", () => {
    expect(mainCss).toContain('@import "./fonts.css";');
  });

  it("importeert geen andere CSS dan Tailwind, fonts en tokens", () => {
    const imports = [...mainCss.matchAll(/@import\s+"([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(imports).toEqual(["tailwindcss", "./fonts.css", "./tokens.css"]);
  });

  it("de oude src/styles.css bestaat niet meer", () => {
    expect(existsSync(resolve("src/styles.css"))).toBe(false);
  });

  it("heeft een globale :focus-visible-ring in de accentkleur", () => {
    expect(mainCss).toMatch(
      /:focus-visible\s*\{\s*outline: 2px solid var\(--color-accent\);/,
    );
  });
});

describe("tokens.css", () => {
  it("wist het standaardpalet van Tailwind", () => {
    expect(tokensCss).toContain("--color-*: initial;");
  });

  it.each([
    ["--color-paper", "#f7f1e8"],
    ["--color-surface", "#fffdfa"],
    ["--color-ink", "#342e2a"],
    ["--color-muted", "#938a80"],
    ["--color-line", "#e4d7c6"],
    ["--color-accent", "#e66d35"],
    ["--color-accent-dark", "#ce5925"],
    ["--color-accent-soft", "#f9dfd0"],
    ["--color-on-accent", "#fff"],
    ["--radius-md", "12px"],
    ["--radius-xl", "20px"],
    ["--text-base", "16px"],
    ["--leading-compact", "1.1"],
    ["--leading-caption", "1.3"],
    ["--ease-standard", "ease"],
    ["--breakpoint-sm", "521px"],
  ])("%s is %s", (name, value) => {
    expect(token(tokensCss, name)).toBe(value);
  });

  it("definieert de keyframes van de animatietokens", () => {
    expect(tokensCss).toContain("--animate-fade: fade ");
    expect(tokensCss).toContain("@keyframes fade {");
    expect(tokensCss).toContain("--animate-spin-fast: spin ");
    expect(tokensCss).toContain("@keyframes spin {");
  });
});

/** De inhoud van het eerste blok `<selector> {` … `}` (zonder geneste blokken). */
function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) return "";
  const end = css.indexOf("}", start);
  return css.slice(start + selector.length + 2, end);
}

/** Namen van de custom properties met een prefix in een blok. */
function names(css: string, prefix: string): string[] {
  return [...css.matchAll(new RegExp(`(${prefix}[a-z0-9-]+):`, "g"))].map(
    (match) => match[1] ?? "",
  );
}

describe("donker thema (LST-0053)", () => {
  const lightTheme = block(tokensCss, "@theme");
  const dark = block(tokensCss, ':root[data-theme="dark"]');

  it("staat in de themalaag, met color-scheme dark", () => {
    expect(tokensCss).toMatch(
      /@layer theme\s*\{[^@]*:root\[data-theme="dark"\]/,
    );
    expect(dark).toMatch(/color-scheme:\s*dark;/);
  });

  it("het lichte thema zet color-scheme light (een donker toestel wint niet)", () => {
    expect(block(tokensCss, ":root")).toMatch(/color-scheme:\s*light;/);
  });

  it("elk kleurtoken heeft een donkere waarde, en er komt er geen bij", () => {
    const light = names(lightTheme, "--color-").sort();
    expect(light.length).toBeGreaterThan(30);
    expect(names(dark, "--color-").sort()).toEqual(light);
  });

  it("elke schaduw heeft een donkere waarde", () => {
    expect(names(dark, "--shadow-").sort()).toEqual(
      names(lightTheme, "--shadow-").sort(),
    );
  });

  it.each([
    ["--color-paper", "#1b1815"],
    ["--color-surface", "#25211d"],
    ["--color-ink", "#f3ece2"],
    ["--color-muted", "#a69b8e"],
    ["--color-line", "#3a332c"],
    ["--color-accent", "#f0804a"],
    ["--color-accent-soft", "#40271a"],
    ["--color-on-accent", "#1b1815"],
  ])("%s is donker %s", (name, value) => {
    expect(token(dark, name)).toBe(value);
  });

  it("een kleur in het donkere blok is een waarde, geen verwijzing naar een ander token", () => {
    expect(dark).not.toMatch(/--color-[a-z0-9-]+:\s*var\(/);
  });
});

describe("schaal van radii, lettergroottes en schaduwen", () => {
  const files = Object.entries(sources).filter(([file]) =>
    /\.(vue|ts)$/.test(file),
  );

  it("wist de standaardschalen van Tailwind", () => {
    expect(tokensCss).toContain("--radius-*: initial;");
    expect(tokensCss).toContain("--text-*: initial;");
    expect(tokensCss).toContain("--shadow-*: initial;");
  });

  it.each([
    [
      "radius",
      "rounded",
      /(?<![\w-])rounded-([a-z0-9]+)(?![\w-])/g,
      "--radius-",
    ],
    [
      "schaduw",
      "shadow",
      /(?<![\w-])shadow-([a-z0-9]+)(?![\w-])/g,
      "--shadow-",
    ],
    [
      "lettergrootte",
      "text",
      /(?<![\w-])text-(xs|sm|base|lg|xl|\d+xl)(?![\w-])/g,
      "--text-",
    ],
  ])(
    "gebruikt alleen bestaande %s-tokens",
    (_kind, _utility, pattern, prefix) => {
      const missing = files.flatMap(([file, text]) =>
        [...text.matchAll(pattern)]
          .map((match) => match[1] ?? "")
          .filter((name) => token(tokensCss, `${prefix}${name}`) === undefined)
          .map((name) => `${file}: ${name}`),
      );
      expect(missing).toEqual([]);
    },
  );

  it.each([
    ["een losse lettergrootte", /(?<![\w-])text-\[\d+(?:\.\d+)?px\]/],
    ["een losse radius", /(?<![\w-])rounded(?:-[a-z]+)?-\[[^\]]+\]/],
    ["een losse schaduw", /(?<![\w-])shadow-\[[^\]]+\]/],
    ["`rounded-full` i.p.v. `rounded-pill`", /(?<![\w-])rounded-full(?![\w-])/],
  ])("gebruikt geen %s", (_name, pattern) => {
    const hits = files
      .filter(([, text]) => pattern.test(text))
      .map(([file]) => file);
    expect(hits).toEqual([]);
  });
});

describe("gebruikte CSS-variabelen", () => {
  /** Variabelen die Tailwind zelf definieert, of die de code per element zet. */
  const setElsewhere = new Set<string>(["--tw-"]);
  const defined = new Set(
    Object.values(sources).flatMap((text) =>
      [...text.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1]),
    ),
  );

  it("verwijst alleen naar gedefinieerde variabelen", () => {
    const undefinedRefs = Object.entries(sources).flatMap(([file, text]) =>
      [...text.matchAll(/var\((--[a-z0-9-]+)/g)]
        .map((match) => match[1] ?? "")
        .filter(
          (name) =>
            !defined.has(name) &&
            ![...setElsewhere].some((prefix) => name.startsWith(prefix)),
        )
        .map((name) => `${file}: ${name}`),
    );
    expect(undefinedRefs).toEqual([]);
  });
});
