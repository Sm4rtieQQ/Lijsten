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
      /:focus-visible\s*\{\s*outline: var\(--outline-width-focus\) solid var\(--color-accent\);/,
    );
    expect(token(tokensCss, "--outline-width-focus")).toBe("2px");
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

/*
 * De sync-pill toont minder als zijn ruimte te klein is (§7.4). Hoe breed een
 * tekst is, staat hier in `ch` (de breedte van de `0`), gemeten in Chromium met
 * DM Sans 600 en de breedste cijfers. Die verhouding is bij elke lettergrootte
 * gelijk. Verandert een tekst in de pill, meet dan opnieuw.
 */
describe("ruimte in de sync-pill (LST-0115, LST-0124)", () => {
  const pill = sources["components/SyncIndicator.vue"] ?? "";
  const TIME = 4.343; // 00:00
  const DATE = 8.673; // 04/04/2030
  const DATE_TIME = 13.648; // 04/04/2030, 00:00
  const SYNCED = 12.696; // Gesynchroniseerd
  const NEVER = 1.298; // —
  const PENDING = 7.186; // In wachtrij
  const ERROR = 16.153; // Fout bij synchroniseren
  /** De ruimte opzij en die voor elke tekst; de dot is 0.25rem. */
  const px = (name: string) => Number.parseFloat(token(tokensCss, name) ?? "");
  const one = 2 * px("--spacing-pill") + px("--spacing-pill-mark");
  const two = one + px("--spacing-pill-mark");

  it.each([
    ["--container-pill-synced-time", two, SYNCED + TIME],
    ["--container-pill-time", one, TIME],
    ["--container-pill-date-time", one, DATE_TIME],
    ["--container-pill-date", one, DATE],
    ["--container-pill-synced-never", two, SYNCED + NEVER],
    ["--container-pill-synced", one, SYNCED],
    ["--container-pill-pending-time", two, PENDING + TIME],
    ["--container-pill-pending", one, PENDING],
    ["--container-pill-error", one, ERROR],
  ])("%s is net genoeg voor zijn tekst", (name, px, ch) => {
    const value = /^calc\((\d+)px \+ 0\.25rem \+ ([\d.]+)ch\)$/.exec(
      token(tokensCss, name) ?? "",
    );
    expect(Number(value?.[1])).toBe(px);
    expect(Number(value?.[2])).toBeGreaterThanOrEqual(ch);
    expect(Number(value?.[2])).toBeLessThan(ch + 0.05);
    expect(pill).toContain(`@max-${name.replace("--container-", "")}:`);
  });

  it.each([
    ["--spacing-sync-time", DATE_TIME],
    ["--spacing-sync-label", ERROR],
    ["--spacing-sync-pill", ERROR],
  ])("%s groeit mee met de letter", (name, ch) => {
    const value = /^([\d.]+)ch$/.exec(token(tokensCss, name) ?? "");
    expect(Number(value?.[1])).toBeGreaterThan(ch);
    expect(pill).toContain(`max-w-${name.replace("--spacing-", "")}`);
  });

  // De breedtes hierboven horen bij precies deze teksten.
  it.each([
    ["synced", "Gesynchroniseerd"],
    ["pending", "In wachtrij"],
    ["error", "Fout bij synchroniseren"],
  ])("de tekst van %s is nog de gemeten tekst", (status, text) => {
    expect(pill).toContain(`  ${status}: "${text}",`);
  });

  /** De stijl van een deel (`pill`, `label`, `time`) per vorm, zonder prefix. */
  function hides(form: string, part: string): string {
    const from = pill.indexOf(`const ${part} = [`);
    const list = pill.slice(from, pill.indexOf("\n];", from));
    return [...list.matchAll(/group-data-\[form=([a-z-]+)\]:(\S+?)(?=[\s"])/g)]
      .filter((match) => match[1] === form)
      .map((match) => match[2])
      .join(" ");
  }

  // Eerst verdwijnt het minst belangrijke deel; het laatste deel laat zijn
  // regelhoogte staan, zodat de pill met alleen de dot even hoog blijft.
  it.each([
    ["synced-time", "label", "synced-time", "time", "time"],
    ["synced-date", null, null, "time", "date"],
    ["synced-never", "time", "synced-never", "label", "synced"],
    ["pending-time", "time", "pending-time", "label", "pending"],
    ["pending", null, null, "label", "pending"],
  ])(
    "%s: eerst weg is %s onder %s, dan %s onder %s",
    (form, first, firstLimit, last, lastLimit) => {
      if (first)
        expect(hides(form, first)).toBe(`@max-pill-${firstLimit}:sr-only`);
      const at = `@max-pill-${lastLimit}:`;
      expect(hides(form, last)).toContain(`${at}ml-0 ${at}w-0`);
      expect(hides(form, "pill")).toBe(
        `${at}min-w-touch-grow ${at}justify-center ${at}p-0`,
      );
    },
  );

  it("een fout houdt zijn woorden en eindigt op …", () => {
    expect(hides("error", "label")).toContain("@max-pill-error:text-ellipsis");
    expect(hides("error", "label")).not.toMatch(/:sr-only|:w-0/);
    expect(hides("error", "pill")).toBe("");
  });

  // `hidden` en `invisible` halen de tekst ook weg bij de schermlezer: die leest
  // een nieuwe stand dan niet meer voor (`aria-live`).
  it("wat niet past blijft leesbaar voor de schermlezer", () => {
    expect(pill).not.toMatch(/:(?:hidden|invisible)\b/);
  });

  // `sr-only` is `absolute`: zonder `relative` op het tijdstip knipt zijn
  // `overflow-hidden` het deel `, 14:05` niet af. Dat staat dan naast het scherm
  // en maakt de pagina breder dan de telefoon.
  it("de verborgen klok blijft binnen het tijdstip", () => {
    const time = pill.slice(pill.indexOf("const time = ["));
    expect(time.split("\n")[1]).toMatch(/ relative .*overflow-hidden /);
  });

  it("de wortel is de container waar de grenzen naar kijken", () => {
    expect(pill).toMatch(
      /class="group @container relative flex min-w-0 flex-1 /,
    );
  });

  it("de klikzone krimpt niet mee met een kleine tekstgrootte van de browser (LST-0125)", () => {
    expect(token(tokensCss, "--spacing-touch-grow")).toBe(
      "max(var(--spacing-touch), 2.75rem)",
    );
    expect(pill).toContain(" min-h-touch-grow ");
    expect(pill).toContain("group-data-[collapsed=true]:min-w-touch-grow");
    expect(pill).not.toMatch(/min-[hw]-[1-9]/);
  });
});

/*
 * Met een grote letter past de hint van een toevoegveld niet, en de keuze
 * Licht, Donker, Systeem niet naast elkaar. Gemeten zoals bij de sync-pill,
 * met DM Sans 400 (de hints) en 700 (de keuze), zonder afronding van letters.
 */
describe("ruimte voor hints, de keuze in het menu en de pijl (LST-0138, LST-0141)", () => {
  const add = sources["components/AddInput.vue"] ?? "";
  const password = sources["components/PasswordInput.vue"] ?? "";
  const name = sources["components/NameInput.vue"] ?? "";
  const segmented = sources["components/ui/UiSegmented.vue"] ?? "";
  const theme = sources["components/AccountMenu.vue"] ?? "";
  const todo = sources["components/TodoListDetailView.vue"] ?? "";
  const reset = sources["components/ResetPasswordView.vue"] ?? "";
  const ITEM = 15.014; // Wat wil je onthouden?
  const TASK = 15.928; // Wat moet er gebeuren?
  const PASSWORD = 12.565; // Minimaal 6 tekens (700)
  const LIST = 19.338; // Bijvoorbeeld: Boodschappen
  const TODO_LIST = 12.548; // Bijvoorbeeld: Werk
  const SYSTEM = 6.06; // Systeem
  const OVERVIEW = 6.76; // Overzicht
  // Wachtwoord, en de pijl (20px; uit het systeemfont van Android, niet DM Sans)
  const SAVE = 9.184 + 1.828;

  it.each([
    ["--container-hint-item", "1.5rem", ITEM],
    ["--container-hint-task", "1.5rem", TASK],
    ["--container-hint-password", "45px + 0.75rem", PASSWORD],
    ["--container-segments", "2px + 2.125rem", 3 * SYSTEM],
    ["--container-segments-two", "2px + 1.5rem", 2 * OVERVIEW],
    ["--container-save-password", "38px", SAVE],
  ])("%s is net genoeg voor zijn tekst", (name, around, ch) => {
    const value = /^calc\((.+) \+ ([\d.]+)ch\)$/.exec(
      token(tokensCss, name) ?? "",
    );
    expect(value?.[1]).toBe(around);
    expect(Number(value?.[2])).toBeGreaterThanOrEqual(ch);
    expect(Number(value?.[2])).toBeLessThan(ch + 0.05);
  });

  // Het naamveld heeft geen padding opzij: alleen de tekst telt (LST-0147).
  it.each([
    ["--container-hint-list", LIST],
    ["--container-hint-todo-list", TODO_LIST],
  ])("%s is net genoeg voor zijn tekst", (limit, ch) => {
    const value = /^([\d.]+)ch$/.exec(token(tokensCss, limit) ?? "");
    expect(Number(value?.[1])).toBeGreaterThanOrEqual(ch);
    expect(Number(value?.[1])).toBeLessThan(ch + 0.05);
  });

  // Zonder `@container` kijkt een grens nergens meer naar en wisselt er niets.
  it.each([
    ["AddInput", add, '<div class="@container relative '],
    ["PasswordInput", password, '<span class="@container relative '],
    ["NameInput", name, '<div class="@container relative text-base"'],
    ["UiSegmented", segmented, 'class="@container text-xs font-bold"'],
    ["ResetPasswordView", reset, 'class="@container grid '],
  ])("%s is de container waar zijn grens naar kijkt", (_, source, root) => {
    expect(source).toContain(root);
  });

  // De breedtes hierboven horen bij precies deze teksten.
  it("de teksten zijn nog de gemeten teksten", () => {
    expect(add).toContain('item: { long: "Wat wil je onthouden?"');
    expect(add).toContain('task: { long: "Wat moet er gebeuren?"');
    expect(password).toContain("hint ? 'Minimaal 6 tekens'");
    expect(name).toContain('list: { long: "Bijvoorbeeld: Boodschappen"');
    expect(name).toContain('todoList: { long: "Bijvoorbeeld: Werk"');
    expect([...theme.matchAll(/label: "([^"]+)"/g)].map((m) => m[1])).toEqual([
      "Licht",
      "Donker",
      "Systeem",
    ]);
    expect([...todo.matchAll(/label: "([^"]+)"/g)].map((m) => m[1])).toEqual([
      "Overzicht",
      "Per dag",
    ]);
  });

  it.each(["item", "task"])(
    "%s: onder de grens maakt de lange hint plaats voor de korte",
    (kind) => {
      const at = `@max-hint-${kind}:`;
      expect(add).toContain(`${at}placeholder:text-transparent`);
      expect(add).toContain(`${at}peer-placeholder-shown:text-placeholder`);
    },
  );

  it.each(["list", "todo-list"])(
    "%s: onder de grens maakt het lange voorbeeld plaats voor het korte (LST-0147)",
    (limit) => {
      const at = `@max-hint-${limit}:`;
      expect(name).toContain(`${at}placeholder:text-transparent`);
      expect(name).toContain(
        `${at}peer-placeholder-shown:text-field-placeholder`,
      );
    },
  );

  it("onder de grens wisselt ook de hint van het wachtwoord", () => {
    const at = "@max-hint-password:";
    expect(password).toContain(`${at}placeholder:text-transparent`);
    expect(password).toContain(
      `${at}peer-placeholder-shown:text-field-placeholder`,
    );
  });

  it("de ruimte voor de oog-knop staat in px, net als de knop", () => {
    expect(token(tokensCss, "--spacing-field-eye")).toBe("43px");
    expect(password).toContain(" pr-field-eye ");
  });

  it.each(["segments", "segments-two"])(
    "onder de grens `%s` staat de keuze onder elkaar",
    (limit) => {
      expect(segmented).toContain(`@max-${limit}:grid-flow-row`);
      // Anders valt het klikvlak van 44px over de buurknop.
      expect(segmented).toContain(`@max-${limit}:gap-2`);
    },
  );

  it("onder de grens vervalt de pijl van `Wachtwoord opslaan` (LST-0141)", () => {
    expect(reset).toMatch(
      /trailing-class="@max-save-password:sr-only"[^>]*>\s*Wachtwoord opslaan\s*<template #trailing>&#8594;</,
    );
  });
});

// Gemeten zoals hierboven, met DM Sans 600 (`1 dec`, de breedste maand) en 700
// (het aantal). Een `0` van 400 is 0,684em breed, een van 700 0,704em.
describe("dagvak van de kalender (LST-0150)", () => {
  it("de maand staat er zolang de breedste past", () => {
    const limit = /^([\d.]+)ch$/.exec(
      token(tokensCss, "--container-day-month") ?? "",
    );
    expect(Number(limit?.[1])).toBeGreaterThanOrEqual(3.548);
    expect(Number(limit?.[1])).toBeLessThan(3.548 + 0.05);
  });

  it("de regel met het aantal is met een gewone letter precies 14px", () => {
    const count = /^calc\(0\.875rem \+ max\(0px, ([\d.]+)ch - 14px\)\)$/.exec(
      token(tokensCss, "--spacing-day-count") ?? "",
    );
    const px = Number(count?.[1]) * 0.704 * 12;
    expect(px).toBeLessThanOrEqual(14);
    expect(px).toBeGreaterThan(13.9);
  });
});

// Met een grote letter stond er `Mijn l…`.
it("de titel van het overzicht gaat naar een tweede regel en wordt niet afgeknipt (LST-0148)", () => {
  const h1 = /<h1[^>]*>/.exec(sources["components/HomeView.vue"] ?? "")?.[0];
  expect(h1).toBeDefined();
  expect(h1).not.toMatch(/nowrap|ellipsis|truncate|line-clamp/);
});

describe("klikvlakken (§9, LST-0137)", () => {
  // Een stap van de spacing-schaal is rem en krimpt mee met een kleine
  // lettergrootte in de browser: dan hoort het minimum van 44px erbij.
  it("een klikvlak met een stap van de schaal is minstens 44px hoog", () => {
    const areas = Object.values(sources).flatMap(
      (source) =>
        source.match(/["`][^"`\n]*after:-inset(-[xy])?-[\d.]+ [^"`\n]*["`]/g) ??
        [],
    );
    expect(areas.length).toBeGreaterThan(0);
    expect(
      areas.filter((area) => !area.includes(" after:min-h-touch ")),
    ).toEqual([]);
  });

  it("de naam van een taak en `Uitloggen` zijn 44px hoog te raken (LST-0139)", () => {
    const text = sources["components/ui/UiRowText.vue"] ?? "";
    const menu = sources["components/AccountMenu.vue"] ?? "";
    const hitArea = /class="([^"]*)"/.exec(text)?.[1]?.split(" ");
    expect(hitArea).toEqual(
      expect.arrayContaining(["relative", "after:absolute", "after:h-touch"]),
    );
    expect(/action:\s*"([^"]*)"/.exec(menu)?.[1]).toContain("after:h-touch");
    // Het vinkje ligt boven het klikvlak van de naam, alleen binnen de rij.
    const frame = sources["components/ui/UiRow.vue"] ?? "";
    expect(/base =\s*"([^"]*)"/.exec(frame)?.[1]).toContain(" isolate ");
    for (const name of ["ItemRow", "TaskRow"]) {
      const row = sources[`components/${name}.vue`] ?? "";
      expect(row).toContain("<UiRow\n");
      expect(row).toContain("<UiRowText");
      expect(row).toMatch(/<UiCheck\s+class="z-1"/);
    }
  });

  it("het bewerkveld van een item is 44px hoog te raken (LST-0140)", () => {
    const row = sources["components/ItemRow.vue"] ?? "";
    // Rand en marge even groot: de rij verspringt niet bij bewerken.
    const field = /fieldClasses =\s*"([^"]*)"/.exec(row)?.[1];
    expect(field).toContain("-my-touch-edge ");
    expect(field).toContain(" border-y-touch-edge border-transparent ");
    // Zelfde maat als de tekst die het veld vervangt.
    const text = sources["components/ui/UiRowText.vue"] ?? "";
    const size = " px-0.5 py-2 text-base leading-row ";
    expect(field).toContain(size);
    expect(text).toContain(size);
  });

  it("het handvat op een kaart is 44px breed te raken (LST-0140)", () => {
    const handle = sources["components/ui/UiDragHandle.vue"] ?? "";
    expect(/card: "([^"]*)"/.exec(handle)?.[1]).toContain(
      " after:-right-card-gap after:h-touch after:w-touch ",
    );
    // Het klikvlak loopt precies tot de naam, niet eroverheen.
    expect(token(tokensCss, "--spacing-card-gap")).toMatch(/^\d+px$/);
    expect(sources["components/OverviewCard.vue"]).toContain(" gap-card-gap ");
    expect(sources["components/OverviewCard.vue"]).toMatch(
      /<UiDragHandle\s+placement="card"/,
    );
  });

  it("het handvat van een item en een taak is tot de schermrand te raken (LST-0152)", () => {
    const theme = /^@theme \{[\s\S]*?^\}/m.exec(tokensCss)?.[0] ?? "";
    expect(token(theme, "--spacing-handle-edge")).toBe("26px");
    const handle = sources["components/ui/UiDragHandle.vue"] ?? "";
    expect(/row: "([^"]*)"/.exec(handle)?.[1]).toContain(
      " after:min-h-touch after:-left-handle-edge after:right-0",
    );
    for (const name of ["ItemRow", "TaskRow"]) {
      const row = sources[`components/${name}.vue`] ?? "";
      expect(row).toContain("<UiDragHandle");
      expect(row).not.toContain("placement=");
    }
    // Op een telefoon telt de rand van de rij mee tot de schermrand.
    expect(sources["components/ui/UiRow.vue"]).toContain("max-sm:pl-row-start");
    expect(token(theme, "--spacing-row-start")).toBe("7px");
  });

  // De accountknop ligt over de bovenkant van de pill: onder de knop houdt de
  // pill een eigen klikvlak van 44px. Dat hangt aan de wortel, want de pill
  // zelf knipt af (`overflow-hidden`).
  it("de ingeklapte pill is onder de accountknop 44px hoog te raken (LST-0140)", () => {
    const pill = sources["components/SyncIndicator.vue"] ?? "";
    const classes = /const pill = (\[[\s\S]*?\n\]);/.exec(pill)?.[1] ?? "";
    expect(classes).toContain(
      "after:top-1/2 after:mt-touch-drop after:h-touch after:w-touch-grow ",
    );
    expect(classes).toContain("overflow-hidden");
    expect(classes).not.toMatch(/["\s]relative["\s]/);
  });

  // Met een heel kleine letter in de browser schuift alles in `rem` op, maar de
  // accountknop niet. Alles tussen die knop en het midden van de pill staat in
  // px, dus de kleinste zakking is hier uit te rekenen.
  it("het tweede klikvlak blijft ook met een kleine letter onder de accountknop (LST-0149)", () => {
    const px = (text: string | undefined, pattern: RegExp) =>
      Number(pattern.exec(text ?? "")?.[1]);
    const home = sources["components/HomeView.vue"];
    const title =
      px(token(tokensCss, "--text-3xl"), /^(\d+)px$/) *
        px(token(tokensCss, "--leading-title"), /^([\d.]+)$/) +
      px(token(tokensCss, "--spacing-title-tail"), /^(\d+)px$/);
    const row =
      px(token(tokensCss, "--spacing-title-line"), /^(\d+)px$/) +
      px(token(tokensCss, "--spacing-accent-line"), /^(\d+)px$/) / 2;
    expect(home).toMatch(/<h1 class="[^"]*\bpb-title-tail"/);
    expect(home).toMatch(/class="mt-title-line flex h-accent-line /);
    const account = px(
      token(tokensCss, "--spacing-icon-button-lg"),
      /^(\d+)px$/,
    );
    expect(sources["components/ui/UiIconButton.vue"]).toMatch(
      /outline: `[^`]*\bsize-icon-button-lg /,
    );
    expect(mainCss).toMatch(/h1 \{[^}]*line-height: var\(--leading-title\);/);
    const touch = px(token(tokensCss, "--spacing-touch"), /^(\d+)px$/);
    const needed = touch / 2 - (title + row - account);
    const drop = px(
      token(tokensCss, "--spacing-touch-drop"),
      /^max\(([\d.]+)px, 0\.375rem\)$/,
    );
    expect(needed).toBeGreaterThan(0);
    expect(drop).toBeGreaterThanOrEqual(needed);
    expect(drop - needed).toBeLessThan(0.5);
  });

  // De rij van de pill is 3px hoog en het klikvlak steekt eronder uit: de eerste
  // kaart (of het lege vak) begint pas onder dat vlak. Plus 1px: de browser rondt
  // de rand van de kaart af op hele pixels.
  it("het tweede klikvlak eindigt ook met een kleine letter boven de eerste kaart (LST-0149)", () => {
    const least = (name: string, rest: string) => {
      const [, px, rem] =
        /^max\(([\d.]+)px, ([\d.]+rem)\)$/.exec(token(tokensCss, name) ?? "") ??
        [];
      expect(rem).toBe(rest);
      return Number(px);
    };
    const touch = Number.parseFloat(token(tokensCss, "--spacing-touch") ?? "");
    const needed =
      touch / 2 + least("--spacing-touch-drop", "0.375rem") - 3 / 2 + 1;
    const gap = least("--spacing-header-gap", "2.25rem");
    expect(gap).toBeGreaterThanOrEqual(needed);
    expect(gap - needed).toBeLessThan(0.5);
    expect(sources["components/HomeView.vue"]).toMatch(
      /<header class="mb-header-gap"[\s\S]*class="mt-title-line flex h-accent-line /,
    );
  });

  // Uitgeklapt ligt de accountknop over het rechter eind: daar hoort het
  // tweede klikvlak, over de hele strook onder de knop.
  it("de uitgeklapte pill is ook rechts 44px hoog te raken (LST-0145)", () => {
    const pill = sources["components/SyncIndicator.vue"] ?? "";
    const classes = /const pill = (\[[\s\S]*?\n\]);/.exec(pill)?.[1] ?? "";
    // `right-0` en `touch`, geen `rem`: anders steekt het vlak bij een grote
    // letter buiten het scherm en is het bij een kleine te smal.
    expect(classes).toContain(
      " group-data-[collapsed=false]:after:right-0 group-data-[collapsed=false]:after:w-touch ",
    );
    expect(pill).toContain(
      ":data-collapsed=\"isCollapsed ? 'true' : 'false'\"",
    );
  });

  it("de doorzichtige rand en zijn marge zijn één maat (LST-0140)", () => {
    // Alleen een token in `@theme` levert een utility op.
    const theme = /^@theme \{[\s\S]*?^\}/m.exec(tokensCss)?.[0] ?? "";
    expect(token(theme, "--spacing-touch-edge")).toBe("13px");
    expect(token(theme, "--border-width-touch-edge")).toBe(
      "var(--spacing-touch-edge)",
    );
    expect(token(theme, "--border-width-touch-pill")).toBe(
      "var(--spacing-touch-pill)",
    );
    expect(sources["components/SyncIndicator.vue"]).toMatch(
      /-mx-touch-pill -my-touch-edge .* border-x-touch-pill border-y-touch-edge border-transparent /,
    );
  });

  it.each([
    "--spacing-button",
    "--spacing-button-sm",
    "--spacing-button-gap",
    "--spacing-field-line",
    "--spacing-icon-button",
    "--spacing-icon-button-pad",
    "--spacing-add-field",
    "--spacing-add-field-pad",
    "--spacing-add-field-sm",
    "--spacing-handle",
    "--spacing-row-gap",
    "--spacing-item-row",
    "--spacing-task-row",
    "--spacing-snug",
    "--spacing-form-message",
  ])(
    "%s staat in px: een kleine letter in de browser maakt hem niet kleiner",
    (name) => {
      expect(token(tokensCss, name)).toMatch(/^\d+px$/);
    },
  );

  // Twee icoonknoppen naast elkaar in een rij: het potlood en de prullenbak.
  it("in een rij raken de klikvlakken van twee icoonknoppen elkaar niet", () => {
    const px = (name: string) =>
      Number.parseFloat(token(tokensCss, name) ?? "");
    expect(
      px("--spacing-icon-button") + px("--spacing-row-gap"),
    ).toBeGreaterThanOrEqual(px("--spacing-touch"));
    expect(sources["components/ui/UiRow.vue"]).toContain(" gap-x-row-gap ");
  });

  // De eerste rij ligt anders over de onderkant van het klikvlak.
  it("`Verwijder afgevinkte items` ligt boven de eerste rij (LST-0140)", () => {
    expect(sources["components/ListDetailView.vue"]).toMatch(
      /class="z-1"\s+data-testid="clear-completed"/,
    );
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
    ["`rounded-full` i.p.v. `rounded-pill`", /(?<![\w-])rounded-full(?![\w-])/],
    ["losse duur i.p.v. `duration-quick`", /(?<![\w-])(duration|delay)-\d/],
  ])("gebruikt geen %s", (_name, pattern) => {
    const hits = files
      .filter(([, text]) => pattern.test(text))
      .map(([file]) => file);
    expect(hits).toEqual([]);
  });
});

/**
 * Losse waarden (§9, LST-0091). Gemeten wordt elke klasse, elk `style`-attribuut
 * met een vaste waarde, de maat en lijndikte van een `<svg>`, elke vaste kleur
 * en elke declaratie in `main.css`. De punten en vormen binnen een tekening
 * zijn de tekening zelf, geen stijl.
 */
describe("geen losse waarden (LST-0091)", () => {
  /** Een klasse in delen: de varianten, met als laatste de utility. */
  function parts(name: string): string[] {
    const found = [""];
    let depth = 0;
    for (const char of name) {
      if (char === "[" || char === "(") depth++;
      if (char === "]" || char === ")") depth--;
      if (char === ":" && depth === 0) found.push("");
      else found[found.length - 1] += char;
    }
    return found;
  }

  /** `mb-[18px]`, `w-(--x)`, `bg-accent/[0.3]` of `[margin:3px]`. */
  const looseUtility =
    /^[!-]?[a-z@][\w./-]*[-/][[(]|^!?\[(?:--[\w-]+|[a-z][a-z-]*):[^\]]/;
  /** Een maat als voorwaarde: `max-[600px]:`. Haken om een toestand mogen. */
  const looseCondition = /\[[^\]]*\d(?:px|r?em|ch|%|d?v[hw])/;

  function looseClasses(text: string): string[] {
    return text.split(/[\s"'`]+/).filter((word) => {
      const all = parts(word);
      const utility = all.pop() ?? "";
      return (
        looseUtility.test(utility) ||
        all.some((variant) => looseCondition.test(variant))
      );
    });
  }

  /** De kleuren die CSS bij naam kent; `transparent` en `currentColor` niet. */
  const colorNames = `
    aliceblue antiquewhite aqua aquamarine azure beige bisque black
    blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse
    chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
    darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta
    darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
    darkslateblue darkslategray darkslategrey darkturquoise darkviolet
    deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite
    forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green
    greenyellow grey honeydew hotpink indianred indigo ivory khaki
    lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral
    lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey
    lightpink lightsalmon lightseagreen lightskyblue lightslategray
    lightslategrey lightsteelblue lightyellow lime limegreen linen magenta
    maroon mediumaquamarine mediumblue mediumorchid mediumpurple
    mediumseagreen mediumslateblue mediumspringgreen mediumturquoise
    mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite
    navy oldlace olive olivedrab orange orangered orchid palegoldenrod
    palegreen paleturquoise palevioletred papayawhip peachpuff peru pink
    plum powderblue purple rebeccapurple red rosybrown royalblue
    saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue
    slateblue slategray slategrey snow springgreen steelblue tan teal
    thistle tomato turquoise violet wheat white whitesmoke yellow
    yellowgreen`
    .trim()
    .split(/\s+/)
    .join("|");
  const colorName = `(?<![\\w-])(?:${colorNames})(?![\\w-])`;
  const namedColor = new RegExp(colorName, "i");
  /** `fill="red"`, `:style="{ color: 'red' }"`. */
  const colorAttribute = new RegExp(
    `\\s(?::|v-bind:)?(?:fill|stroke|style|(?:[a-z]+-)?color)=(?:"[^"]*?${colorName}[^"]*"|'[^']*?${colorName}[^']*')`,
    "gi",
  );
  /** `{ color: "red" }` in het script. */
  const colorProperty = new RegExp(
    `(?:color|background|fill|stroke): ["\`]${colorName}["\`]`,
    "gi",
  );

  function looseMarkup(text: string): string[] {
    return [
      // `style` is er alleen voor waarden die pas tijdens het draaien bekend zijn.
      /\sstyle="[^"]*"/g,
      /\s(?::|v-bind:)style="[^"]*\d[^"]*"/g,
      /<svg\b[^>]*\s:?(?:width|height)=/g,
      /\s:?stroke-width=/g,
      /(?<![&\w])#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})\b/gi,
      /(?<![\w.-])(?:(?:rgb|hsl)a?|hwb|(?:ok)?l(?:ab|ch)|color(?:-mix)?)\(/g,
      colorAttribute,
      colorProperty,
    ].flatMap((pattern) => text.match(pattern) ?? []);
  }

  /** Declaraties met een vaste kleur, of een getal (geen nul) buiten een token. */
  function looseDeclarations(css: string): string[] {
    return [
      ...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/[\w-]+:\s*([^;{}]+);/g),
    ]
      .filter((match) => {
        const loose = (match[1] ?? "").replace(/var\(--[\w-]+\)/g, "");
        return (
          /(?<!\w|\w-)[\d.]*[1-9]|#[\da-f]{3}/i.test(loose) ||
          namedColor.test(loose)
        );
      })
      .map((match) => match[0]);
  }

  const vue = Object.entries(sources).filter(([file]) => file.endsWith(".vue"));

  it("geen klasse heeft een losse waarde", () => {
    expect(
      Object.entries(sources).flatMap(([file, text]) =>
        looseClasses(text).map((name) => `${file}: ${name}`),
      ),
    ).toEqual([]);
  });

  it("geen template heeft een losse maat, lijndikte of kleur", () => {
    expect(vue.length).toBeGreaterThan(30);
    expect(
      vue.flatMap(([file, text]) =>
        looseMarkup(text).map((hit) => `${file}: ${hit}`),
      ),
    ).toEqual([]);
  });

  it("main.css neemt elke maat uit een token", () => {
    expect(looseDeclarations(mainCss)).toEqual([]);
  });

  // De controle zelf: een ingeplante losse waarde valt op.
  it.each([
    "mb-[18px]",
    "-mt-[3px]",
    "size-[46px]",
    "text-[13px]",
    "text-[#333]",
    "bg-[rgb(0,0,0)]",
    "rounded-t-[4px]",
    "shadow-[0_1px_2px_#000]",
    "leading-[1.3]",
    "tracking-[0.02em]",
    "stroke-[1.7]",
    "ease-[cubic-bezier(0.2,0,0,1)]",
    "grid-cols-[1fr_auto]",
    "w-[calc(100%-4px)]",
    "w-(--spacing-touch)",
    "bg-accent/[0.28]",
    "[margin:3px]",
    "[--gap2:3px]",
    "[--2x:3px]",
    "max-sm:mb-[18px]",
    "after:-right-[7px]",
    "data-[state=open]:p-[3px]",
    "[&_svg]:h-[18px]",
    "max-[600px]:hidden",
    "@max-[20ch]:hidden",
    "!p-[3px]",
  ])("ziet de losse klasse %s", (name) => {
    expect(looseClasses(`<p class="flex ${name} mt-1">`)).toEqual([name]);
    expect(looseClasses(`const base = "${name}";`)).toEqual([name]);
  });

  it.each([
    "mb-4.5",
    "-mt-2",
    "w-touch",
    "bg-accent/28",
    "-translate-y-1/2",
    "[&_svg]:h-5",
    "data-[state=ready]:transition-none",
    "group-data-[form=synced-time]:@max-pill-time:p-0",
    "group-data-dragging/tasks:-mt-2",
  ])("laat de stap of het token %s door", (name) => {
    expect(looseClasses(`<p class="flex ${name}">`)).toEqual([]);
  });

  it.each([
    '<p style="margin: 3px">',
    "<p :style=\"{ width: '12px' }\">",
    '<svg class="w-5" width="20" viewBox="0 0 24 24">',
    '<svg viewBox="0 0 24 24" :height="size">',
    '<path stroke-width="1.7" d="M1 1h2" />',
    '<path fill="#e66d35" d="M1 1h2" />',
    '<path fill="rgb(1 2 3)" d="M1 1h2" />',
    '<path fill="red" d="M1 1h2" />',
    "<path fill='red' d=\"M1 1h2\" />",
    '<path :fill="on ? \'red\' : tint" d="M1 1h2" />',
    '<feFlood flood-color="red" />',
    "<p :style=\"{ color: 'red' }\">",
    'const tint = { backgroundColor: "white" };',
    '<p :style="tint" title="color-mix(in srgb, red, blue)">',
  ])("ziet de losse waarde in %s", (markup) => {
    expect(looseMarkup(markup)).toHaveLength(1);
  });

  it("meet de stijl en niet de vorm van een tekening", () => {
    expect(
      looseMarkup(
        '<svg class="w-5 stroke-2" viewBox="0 0 24 24"><rect x="3" width="18" height="17" rx="2" /></svg><p :style="ghostStyle">&#8594;</p>',
      ),
    ).toEqual([]);
  });

  it.each([
    '<path fill="none" stroke="currentColor" d="M1 1h2" />',
    '<path :fill="tint" stroke="transparent" color="inherit" />',
    "<p :style=\"{ color: 'var(--color-ink)' }\">red</p>",
  ])("laat %s door", (markup) => {
    expect(looseMarkup(markup)).toEqual([]);
  });

  it.each([
    "margin: 3px;",
    "margin: -3px;",
    "top: -12px;",
    "line-height: 1.2;",
    "opacity: 0.5;",
    "color: #fff;",
    "color: red;",
    "background-color: white;",
    "border-top: var(--border-width-thin) solid red;",
    "box-shadow: var(--shadow-card) black;",
    "background: linear-gradient(var(--color-ink), blue);",
  ])("ziet de losse declaratie %s", (declaration) => {
    expect(looseDeclarations(`p {\n  ${declaration}\n}`)).toHaveLength(1);
  });

  it.each([
    "margin: 0;",
    "gap: var(--spacing-2x);",
    "color: var(--color-ink) !important;",
    "border-color: var(--color-ink) var(--color-paper);",
    "background: transparent;",
    "fill: currentColor;",
    "stroke: none;",
    "color: inherit;",
  ])("laat de declaratie %s door", (declaration) => {
    expect(looseDeclarations(`p {\n  ${declaration}\n}`)).toEqual([]);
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
