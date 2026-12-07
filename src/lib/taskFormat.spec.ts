import { describe, expect, it } from "vitest";

import {
  formatDateTime,
  formatDayLabel,
  formatFullDate,
  formatTime,
} from "./taskFormat";

describe("formatDayLabel — volledige NL-dag zoals 'maandag 7 december' (LST-0041, LST-0051)", () => {
  it("toont weekdag, dag en maand voluit, zonder jaar in het jaar van vandaag", () => {
    expect(formatDayLabel("2026-12-07", "2026-12-07")).toBe(
      "maandag 7 december",
    );
    expect(formatDayLabel("2026-12-04", "2026-12-07")).toBe(
      "vrijdag 4 december",
    );
    expect(formatDayLabel("2026-12-13", "2026-12-07")).toBe(
      "zondag 13 december",
    );
  });

  it("kent alle weekdagen", () => {
    const days = [
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ].map((d) => formatDayLabel(d, "2026-12-07").split(" ")[0]);
    expect(days).toEqual([
      "maandag",
      "dinsdag",
      "woensdag",
      "donderdag",
      "vrijdag",
      "zaterdag",
      "zondag",
    ]);
  });

  it("kent alle maanden, in kleine letters", () => {
    const months = Array.from({ length: 12 }, (_, i) =>
      formatDayLabel(`2026-${String(i + 1).padStart(2, "0")}-01`, "2026-12-07")
        .split(" ")
        .at(-1),
    );
    expect(months).toEqual([
      "januari",
      "februari",
      "maart",
      "april",
      "mei",
      "juni",
      "juli",
      "augustus",
      "september",
      "oktober",
      "november",
      "december",
    ]);
  });

  it("zet het jaar erbij als de dag niet in het jaar van vandaag valt", () => {
    expect(formatDayLabel("2025-12-31", "2026-01-02")).toBe(
      "woensdag 31 december 2025",
    );
    expect(formatDayLabel("2027-01-01", "2026-12-07")).toBe(
      "vrijdag 1 januari 2027",
    );
  });

  it("rekent op de kalenderdag, niet op de tijdzone (zomertijddagen)", () => {
    expect(formatDayLabel("2026-03-29", "2026-12-07")).toBe("zondag 29 maart");
    expect(formatDayLabel("2026-10-25", "2026-12-07")).toBe(
      "zondag 25 oktober",
    );
  });
});

describe("formatFullDate — altijd met jaar, voor het datumveld (LST-0051)", () => {
  it("toont weekdag, dag, maand en jaar voluit", () => {
    expect(formatFullDate("2026-12-07")).toBe("maandag 7 december 2026");
    expect(formatFullDate("2025-01-03")).toBe("vrijdag 3 januari 2025");
  });

  it("geeft een lege tekst voor geen of een ongeldige datum", () => {
    expect(formatFullDate("")).toBe("");
    expect(formatFullDate("7-12-2026")).toBe("");
    expect(formatFullDate("2026-13-01")).toBe("");
    expect(formatFullDate("2026-02-30")).toBe("");
  });

  it("rekent ook jaren onder 100 goed (geen 19xx)", () => {
    expect(formatFullDate("0050-01-01")).toBe("zaterdag 1 januari 50");
  });
});

describe("formatTime — lokale tijd HH:MM van een ISO-tijdstip", () => {
  it("toont uren en minuten met voorloopnul in lokale tijd", () => {
    const local = new Date(2026, 11, 7, 9, 5, 30);
    expect(formatTime(local.toISOString())).toBe("09:05");
    expect(formatTime(new Date(2026, 11, 7, 14, 2).toISOString())).toBe(
      "14:02",
    );
  });

  it("geeft een lege tekst voor een ongeldig tijdstip", () => {
    expect(formatTime("geen tijd")).toBe("");
  });
});

describe("formatDateTime — 'maandag 7 december 2026, 14:05' in lokale tijd (LST-0042, LST-0051)", () => {
  it("toont weekdag, dag, maand, jaar en tijd", () => {
    expect(formatDateTime(new Date(2026, 11, 7, 14, 5).toISOString())).toBe(
      "maandag 7 december 2026, 14:05",
    );
  });

  it("zet altijd het jaar erbij en een voorloopnul bij de tijd", () => {
    expect(formatDateTime(new Date(2025, 0, 3, 9, 0).toISOString())).toBe(
      "vrijdag 3 januari 2025, 09:00",
    );
  });

  it("rekent in lokale tijd: vlak na middernacht blijft op de lokale dag", () => {
    expect(formatDateTime(new Date(2026, 11, 8, 0, 10).toISOString())).toBe(
      "dinsdag 8 december 2026, 00:10",
    );
  });

  it("geeft een lege tekst voor een ongeldig tijdstip", () => {
    expect(formatDateTime("geen tijd")).toBe("");
  });
});
