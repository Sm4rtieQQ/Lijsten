/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Geen middenpunt of bullet in de eigen bron, ook niet in comments of specs
 * (LST-0094, AGENTS.md §5). Zonder uitzonderingen: ook dit bestand telt mee,
 * dus de tekens staan hier alleen als codepunt.
 */
const CODES = [0xb7, 0x2022];
const chars = CODES.map((code) => String.fromCodePoint(code));
const hex = CODES.map((code) => code.toString(16)).join("|");
const hex4 = CODES.map((code) => code.toString(16).padStart(4, "0")).join("|");
const SEPARATOR = new RegExp(
  [
    ...chars,
    // Escapes in JavaScript: vaste lengte, dus wat erna komt telt niet mee.
    String.raw`\\u(?:${hex4})`,
    String.raw`\\u\{0*(?:${hex})\}`,
    String.raw`\\x(?:${hex})`,
    // Escape in CSS: loopt door tot het eerste teken dat niet hexadecimaal is.
    String.raw`\\0*(?:${hex})(?![0-9a-f])`,
    // Entiteiten in HTML: hexadecimaal, decimaal en op naam.
    `&#x0*(?:${hex});`,
    `&#0*(?:${CODES.join("|")});`,
    "&(?:middot|centerdot|bull|bullet);",
  ].join("|"),
  "i",
);

/** Alle bestanden met tekst; lettertypen en afbeeldingen bevatten een NUL. */
function textFiles(dir: string): [string, string][] {
  return readdirSync(resolve(dir), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry): [string, string] => {
      const path = join(entry.parentPath, entry.name);
      return [path, readFileSync(path, "utf8")];
    })
    .filter(([, text]) => !text.includes("\0"));
}

/** De eigen bron: de app, de Android-schil, de database en de configuratie. */
const files: [string, string][] = [
  ...[
    "index.html",
    "vite.config.ts",
    "capacitor.config.json",
    "android/app/src/main/AndroidManifest.xml",
  ].map((file): [string, string] => [
    file,
    readFileSync(resolve(file), "utf8"),
  ]),
  ...[
    "src",
    "public",
    "scripts",
    "supabase",
    "android/app/src/main/java",
    "android/app/src/main/res",
    "android/app/src/debug",
  ].flatMap(textFiles),
];

describe("scheidingstekens (LST-0094)", () => {
  it("de bron bevat geen middenpunt of bullet", () => {
    const hits = files.flatMap(([file, text]) =>
      text
        .split("\n")
        .flatMap((line, i) =>
          SEPARATOR.test(line) ? [`${file}:${i + 1}: ${line.trim()}`] : [],
        ),
    );
    expect(hits).toEqual([]);
  });

  it("leest de schermen, de specs en de teksten buiten src", () => {
    const names = files.map(([file]) => file).join("\n");
    for (const part of [
      "SyncIndicator.vue",
      "separators.spec.ts",
      "manifest.webmanifest",
      "strings.xml",
      "MainActivity.java",
      "schema.sql",
    ]) {
      expect(names).toContain(part);
    }
  });

  it.each([
    ...chars,
    ...["u00b7", "u00B7", "u{b7}", "xb7", "b7", "u2022"].map((s) => `\\${s}`),
    // Een hexadecimaal teken erna hoort bij de tekst, niet bij de escape.
    ...["u00b7brood", "u2022Eieren", "xb7b", "u00b70"].map((s) => `\\${s}`),
    ...["middot", "bull", "#183", "#xB7", "#8226"].map((s) => `&${s};`),
  ])("herkent %s", (spelling) => {
    expect(SEPARATOR.test(`Melk ${spelling} Winkel`)).toBe(true);
  });

  it.each(["Melk, Winkel", "Synchroniseren…", "\\b70", "#b7b7b7", "1.5"])(
    "laat %s met rust",
    (text) => {
      expect(SEPARATOR.test(text)).toBe(false);
    },
  );
});
