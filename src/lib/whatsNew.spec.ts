/// <reference types="node" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildWhatsNew,
  compareVersions,
  findWhatsNewProblem,
  isNewerVersion,
} from "./whatsNew";

const three = `- **Eerste.** Een zin.
- **Tweede.** Nog een zin.
- **Derde.** De laatste zin.`;

const changelog = `# Changelog

Uitleg bovenaan.

## [Nog niet uitgebracht]

### In het kort

- **Straks.** Dit is nog niet uit.

## [1.8.1] — 2027-02-02

### In het kort

Geen

### Opgelost

- Een technische fix.

## [1.8.0] — 2027-02-01

### In het kort

- **Mijn taken.** Naast je lijstjes heb je nu takenlijsten,
  met één dag tegelijk.
- **Zoeken.** Tik op \`Zoek\` om <b>alles</b> te vinden.
- **Sneller.** De app start vlotter.

### Onder de motorkap

- **Geheim.** Technische regel.

## [1.7.0] — 2027-01-10

### Toegevoegd

- Geen kort blok hier.

## [1.6.0] — 2026-12-08

### Toegevoegd

- Oud.
`;

describe("versies vergelijken", () => {
  it("vergelijkt als getallen, niet als tekst", () => {
    expect(isNewerVersion("1.10.0", "1.9.0")).toBe(true);
    expect(isNewerVersion("1.9.0", "1.10.0")).toBe(false);
    expect(isNewerVersion("2.0.0", "1.99.99")).toBe(true);
    expect(isNewerVersion("1.7.0", "1.7.0")).toBe(false);
  });

  it("een onleesbare versie is nooit nieuwer", () => {
    expect(compareVersions("kapot", "1.7.0")).toBeNull();
    expect(isNewerVersion("1.7.0", "")).toBe(false);
    expect(isNewerVersion("1.7", "1.6.0")).toBe(false);
  });
});

describe("buildWhatsNew — het blok `In het kort` uit de changelog", () => {
  it("leest de regels als platte tekst, ook over meerdere regels en met backticks", () => {
    expect(buildWhatsNew(changelog, "1.8.0")).toEqual({
      version: "1.8.0",
      release: {
        version: "1.8.0",
        lines: [
          {
            lead: "Mijn taken.",
            text: "Naast je lijstjes heb je nu takenlijsten, met één dag tegelijk.",
          },
          {
            lead: "Zoeken.",
            text: "Tik op Zoek om <b>alles</b> te vinden.",
          },
          { lead: "Sneller.", text: "De app start vlotter." },
        ],
      },
    });
  });

  it("slaat een release met `Geen` over en neemt de nieuwste met regels", () => {
    const data = buildWhatsNew(changelog, "1.8.1");
    expect(data.version).toBe("1.8.1");
    expect(data.release?.version).toBe("1.8.0");
  });

  it("neemt nooit andere blokken, de kop zonder versie of een nieuwere release mee", () => {
    const text = JSON.stringify(buildWhatsNew(changelog, "1.8.1"));
    expect(text).not.toContain("Technische regel");
    expect(text).not.toContain("Straks");
    expect(buildWhatsNew(changelog, "1.7.0").release).toBeNull();
  });

  it("hangt niet af van de volgorde in het bestand of van Windows-regeleinden", () => {
    const text = `## [1.7.0]\n### In het kort\n${three}\n## [1.10.0]\n### In het kort\n${three}\n`;
    const data = buildWhatsNew(text.replaceAll("\n", "\r\n"), "1.10.0");
    expect(data.release?.version).toBe("1.10.0");
    expect(data.release?.lines[2]).toEqual({
      lead: "Derde.",
      text: "De laatste zin.",
    });
  });
});

describe("findWhatsNewProblem — elke release kiest (AGENTS.md §10.2)", () => {
  const release = (body: string): string => `## [1.7.0] — 2027-01-10\n${body}`;
  const problem = (body: string): string | null =>
    findWhatsNewProblem(release(body), "1.7.0");

  it("keurt drie tot vijf regels en `Geen` goed", () => {
    expect(problem(`\n### In het kort\n\n${three}\n`)).toBeNull();
    expect(problem(`\n### In het kort\n\nGeen\n`)).toBeNull();
  });

  it("meldt een ontbrekende release en een ontbrekend of leeg blok", () => {
    expect(findWhatsNewProblem("# Changelog\n", "1.7.0")).toContain("geen kop");
    expect(problem("\n### Opgelost\n\n- Iets.\n")).toContain("geen blok");
    expect(problem("\n### In het kort\n\n### Opgelost\n\n- Iets.\n")).toContain(
      "0 regels",
    );
  });

  it("meldt te weinig of te veel regels, en een regel zonder vette woorden", () => {
    const line = "- **Kop.** Zin.\n";
    expect(problem(`\n### In het kort\n\n${line.repeat(2)}`)).toContain(
      "2 regels",
    );
    expect(problem(`\n### In het kort\n\n${line.repeat(6)}`)).toContain(
      "6 regels",
    );
    expect(
      problem(`\n### In het kort\n\n${line.repeat(2)}- Zonder kop.\n`),
    ).toContain("Eerste woorden");
  });

  it.each([
    ["losse tekst", "Let op: log opnieuw in."],
    ["een ander lijstteken", "* **Vierde.** Zin."],
    ["een lijst in een lijst", "  - Onderdeel."],
    ["`Geen` naast regels", "Geen"],
  ])("meldt %s: die zou stil uit de popup wegvallen", (_name, stray) => {
    expect(problem(`\n### In het kort\n\n${three}\n${stray}\n`)).toContain(
      `niet in de popup komt: "${stray.trim()}"`,
    );
  });

  it("telt een tweede blok in dezelfde release mee", () => {
    const block = `\n### In het kort\n\n${three}\n`;
    expect(problem(block + block)).toContain("6 regels");
  });

  it("geldt vanaf 1.6.0", () => {
    expect(findWhatsNewProblem(changelog, "1.5.1")).toBeNull();
    expect(findWhatsNewProblem(changelog, "1.6.0")).toContain("geen blok");
    expect(findWhatsNewProblem(changelog, "1.7.0")).toContain("geen blok");
  });

  it("de versie in package.json heeft haar blok in CHANGELOG.md", () => {
    const { version } = JSON.parse(
      readFileSync(resolve("package.json"), "utf8"),
    ) as { version: string };
    const text = readFileSync(resolve("CHANGELOG.md"), "utf8");
    expect(findWhatsNewProblem(text, version)).toBeNull();
  });
});
