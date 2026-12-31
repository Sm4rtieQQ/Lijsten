import { describe, expect, it } from "vitest";

import {
  WEEKDAYS_SHORT,
  formatCalendarCell,
  formatCalendarDay,
  formatCalendarDayLabel,
  formatCalendarRange,
  formatDate,
  formatDateTime,
  formatDayHeader,
  formatDayLabel,
  formatShortDay,
  formatTime,
  formatUnassignedLabel,
} from "./taskFormat";

describe("formatDayHeader — de dagkop in twee regels: 'Maandag' en '07-12' (LST-0051)", () => {
  it("geeft de weekdag met hoofdletter en de dag als dd-mm", () => {
    expect(formatDayHeader("2026-12-07", "2026-12-07")).toEqual({
      weekday: "Maandag",
      day: "07-12",
    });
    expect(formatDayHeader("2026-03-01", "2026-12-07")).toEqual({
      weekday: "Zondag",
      day: "01-03",
    });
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
    ].map((d) => formatDayHeader(d, "2026-12-07").weekday);
    expect(days).toEqual([
      "Maandag",
      "Dinsdag",
      "Woensdag",
      "Donderdag",
      "Vrijdag",
      "Zaterdag",
      "Zondag",
    ]);
  });

  it("zet het jaar erbij als de dag niet in het jaar van vandaag valt", () => {
    expect(formatDayHeader("2025-12-31", "2026-01-02")).toEqual({
      weekday: "Woensdag",
      day: "31-12-2025",
    });
    expect(formatDayHeader("2027-01-01", "2026-12-07").day).toBe("01-01-2027");
  });

  it("rekent op de kalenderdag, niet op de tijdzone (zomertijddagen)", () => {
    expect(formatDayHeader("2026-03-29", "2026-12-07").weekday).toBe("Zondag");
    expect(formatDayHeader("2026-10-25", "2026-12-07").weekday).toBe("Zondag");
  });

  it("een ongeldige datum toont zichzelf, zonder weekdag", () => {
    expect(formatDayHeader("geen datum", "2026-12-07")).toEqual({
      weekday: "",
      day: "geen datum",
    });
  });
});

describe("formatShortDay en formatDayLabel — dezelfde dag in een regel of zin", () => {
  it("formatShortDay: '04-12', met jaar buiten dit jaar (de doorgerold-regel)", () => {
    expect(formatShortDay("2026-12-04", "2026-12-07")).toBe("04-12");
    expect(formatShortDay("2025-12-30", "2026-01-02")).toBe("30-12-2025");
    expect(formatShortDay("geen datum", "2026-12-07")).toBe("geen datum");
  });

  it("formatDayLabel: 'maandag 07-12', voor zinnen en toegankelijke namen", () => {
    expect(formatDayLabel("2026-12-07", "2026-12-07")).toBe("maandag 07-12");
    expect(formatDayLabel("2025-12-31", "2026-01-02")).toBe(
      "woensdag 31-12-2025",
    );
    expect(formatDayLabel("geen datum", "2026-12-07")).toBe("geen datum");
  });
});

describe("formatDate — dd/mm/jjjj voor het datumveld (LST-0051)", () => {
  it("toont dag, maand en jaar met voorloopnullen", () => {
    expect(formatDate("2026-12-07")).toBe("07/12/2026");
    expect(formatDate("2025-01-03")).toBe("03/01/2025");
  });

  it("geeft een lege tekst voor geen of een ongeldige datum", () => {
    expect(formatDate("")).toBe("");
    expect(formatDate("7-12-2026")).toBe("");
    expect(formatDate("2026-13-01")).toBe("");
    expect(formatDate("2026-02-30")).toBe("");
  });

  it("rekent ook jaren onder 100 goed (geen 19xx)", () => {
    expect(formatDate("0050-01-01")).toBe("01/01/0050");
    expect(formatDayHeader("0050-01-01", "2026-12-07")).toEqual({
      weekday: "Zaterdag",
      day: "01-01-0050",
    });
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

describe("formatDateTime — '07/12/2026, 14:05' in lokale tijd (LST-0042, LST-0051)", () => {
  it("toont de datum zoals het datumveld, en de tijd", () => {
    expect(formatDateTime(new Date(2026, 11, 7, 14, 5).toISOString())).toBe(
      "07/12/2026, 14:05",
    );
    expect(formatDateTime(new Date(2025, 0, 3, 9, 0).toISOString())).toBe(
      "03/01/2025, 09:00",
    );
  });

  it("rekent in lokale tijd: vlak na middernacht blijft op de lokale dag", () => {
    expect(formatDateTime(new Date(2026, 11, 8, 0, 10).toISOString())).toBe(
      "08/12/2026, 00:10",
    );
  });

  it("geeft een lege tekst voor een ongeldig tijdstip", () => {
    expect(formatDateTime("geen tijd")).toBe("");
  });
});

describe("kalenderteksten — maanden als woorden (LST-0084)", () => {
  const TODAY = "2026-12-30";

  it("de korte dagnamen beginnen op maandag", () => {
    expect(WEEKDAYS_SHORT).toEqual(["ma", "di", "wo", "do", "vr", "za", "zo"]);
  });

  it("formatCalendarRange: zonder jaar als beide dagen in dit jaar vallen", () => {
    expect(formatCalendarRange("2026-10-19", "2026-11-22", TODAY)).toBe(
      "19 okt – 22 nov",
    );
  });

  it("formatCalendarRange: alleen de dag buiten dit jaar krijgt zijn jaar", () => {
    expect(formatCalendarRange("2026-12-28", "2027-01-31", TODAY)).toBe(
      "28 dec – 31 jan 2027",
    );
    expect(formatCalendarRange("2026-12-28", "2027-01-31", "2027-01-02")).toBe(
      "28 dec 2026 – 31 jan",
    );
  });

  it("formatCalendarRange: hetzelfde andere jaar staat er één keer, twee andere jaren allebei", () => {
    expect(formatCalendarRange("2027-02-01", "2027-03-07", TODAY)).toBe(
      "1 feb – 7 mrt 2027",
    );
    expect(formatCalendarRange("2027-12-27", "2028-01-30", TODAY)).toBe(
      "27 dec 2027 – 30 jan 2028",
    );
  });

  it("formatCalendarCell: het dagnummer, met de maand op de eerste", () => {
    expect(formatCalendarCell("2026-12-30")).toBe("30");
    expect(formatCalendarCell("2026-12-02")).toBe("2");
    const firsts = Array.from({ length: 12 }, (_, i) =>
      formatCalendarCell(`2027-${String(i + 1).padStart(2, "0")}-01`),
    );
    expect(firsts).toEqual([
      "1 jan",
      "1 feb",
      "1 mrt",
      "1 apr",
      "1 mei",
      "1 jun",
      "1 jul",
      "1 aug",
      "1 sep",
      "1 okt",
      "1 nov",
      "1 dec",
    ]);
  });

  it("formatCalendarDay: voluit, met jaar buiten dit jaar", () => {
    expect(formatCalendarDay("2026-12-30", TODAY)).toBe("woensdag 30 december");
    expect(formatCalendarDay("2027-01-01", TODAY)).toBe(
      "vrijdag 1 januari 2027",
    );
    const months = Array.from({ length: 12 }, (_, i) =>
      formatCalendarDay(
        `2026-${String(i + 1).padStart(2, "0")}-15`,
        TODAY,
      ).replace(/^\S+ 15 /, ""),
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

  it("formatCalendarDayLabel: open en afgerond, een nul blijft weg", () => {
    expect(formatCalendarDayLabel("2026-12-30", TODAY, 3, 2)).toBe(
      "woensdag 30 december, 3 open taken, 2 afgerond",
    );
    expect(formatCalendarDayLabel("2026-12-31", TODAY, 2, 0)).toBe(
      "donderdag 31 december, 2 open taken",
    );
    expect(formatCalendarDayLabel("2026-12-31", TODAY, 1, 0)).toBe(
      "donderdag 31 december, 1 open taak",
    );
    expect(formatCalendarDayLabel("2026-12-29", TODAY, 0, 2)).toBe(
      "dinsdag 29 december, 2 afgerond",
    );
    expect(formatCalendarDayLabel("2027-01-01", TODAY, 0, 0)).toBe(
      "vrijdag 1 januari 2027, geen taken",
    );
  });

  it("formatUnassignedLabel: meervoud, enkelvoud en geen", () => {
    expect(formatUnassignedLabel(4)).toBe("Niet ingepland, 4 taken");
    expect(formatUnassignedLabel(1)).toBe("Niet ingepland, 1 taak");
    expect(formatUnassignedLabel(0)).toBe("Niet ingepland, geen taken");
  });

  it("formatUnassignedLabel: zonder aantal als dat onbekend is (LST-0077)", () => {
    expect(formatUnassignedLabel(null)).toBe("Niet ingepland");
  });

  it("een ongeldige datum toont zichzelf", () => {
    expect(formatCalendarRange("geen", "datum", TODAY)).toBe("geen – datum");
    expect(formatCalendarCell("geen datum")).toBe("geen datum");
    expect(formatCalendarDay("geen datum", TODAY)).toBe("geen datum");
  });
});
