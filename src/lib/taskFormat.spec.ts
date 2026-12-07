import { describe, expect, it } from "vitest";

import { formatDateTime, formatDayLabel, formatTime } from "./taskFormat";

describe("formatDayLabel — korte NL-dag zoals 'ma 7 dec' (LST-0041)", () => {
  it("toont weekdag, dag en maand zonder jaar in het jaar van vandaag", () => {
    expect(formatDayLabel("2026-12-07", "2026-12-07")).toBe("ma 7 dec");
    expect(formatDayLabel("2026-12-04", "2026-12-07")).toBe("vr 4 dec");
    expect(formatDayLabel("2026-12-13", "2026-12-07")).toBe("zo 13 dec");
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
    expect(days).toEqual(["ma", "di", "wo", "do", "vr", "za", "zo"]);
  });

  it("kent alle maanden, zonder punt", () => {
    const months = Array.from({ length: 12 }, (_, i) =>
      formatDayLabel(`2026-${String(i + 1).padStart(2, "0")}-01`, "2026-12-07")
        .split(" ")
        .at(-1),
    );
    expect(months).toEqual([
      "jan",
      "feb",
      "mrt",
      "apr",
      "mei",
      "jun",
      "jul",
      "aug",
      "sep",
      "okt",
      "nov",
      "dec",
    ]);
  });

  it("zet het jaar erbij als de dag niet in het jaar van vandaag valt", () => {
    expect(formatDayLabel("2025-12-31", "2026-01-02")).toBe("wo 31 dec 2025");
    expect(formatDayLabel("2027-01-01", "2026-12-07")).toBe("vr 1 jan 2027");
  });

  it("rekent op de kalenderdag, niet op de tijdzone (zomertijddagen)", () => {
    expect(formatDayLabel("2026-03-29", "2026-12-07")).toBe("zo 29 mrt");
    expect(formatDayLabel("2026-10-25", "2026-12-07")).toBe("zo 25 okt");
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

describe("formatDateTime — 'ma 7 dec 2026, 14:05' in lokale tijd (LST-0042)", () => {
  it("toont weekdag, dag, maand, jaar en tijd", () => {
    expect(formatDateTime(new Date(2026, 11, 7, 14, 5).toISOString())).toBe(
      "ma 7 dec 2026, 14:05",
    );
  });

  it("zet altijd het jaar erbij en een voorloopnul bij de tijd", () => {
    expect(formatDateTime(new Date(2025, 0, 3, 9, 0).toISOString())).toBe(
      "vr 3 jan 2025, 09:00",
    );
  });

  it("rekent in lokale tijd: vlak na middernacht blijft op de lokale dag", () => {
    expect(formatDateTime(new Date(2026, 11, 8, 0, 10).toISOString())).toBe(
      "di 8 dec 2026, 00:10",
    );
  });

  it("geeft een lege tekst voor een ongeldig tijdstip", () => {
    expect(formatDateTime("geen tijd")).toBe("");
  });
});
