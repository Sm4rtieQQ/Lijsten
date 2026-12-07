import { describe, expect, it } from "vitest";

import {
  addDays,
  isLocalDate,
  localDateString,
  msUntilNextLocalDay,
} from "./localDate";

describe("localDateString — de lokale datum van het apparaat (LST-0039)", () => {
  it("geeft YYYY-MM-DD van de lokale kalenderdag", () => {
    expect(localDateString(new Date(2026, 11, 7, 9, 30))).toBe("2026-12-07");
    expect(localDateString(new Date(2026, 0, 5))).toBe("2026-01-05");
  });

  it("vlak voor middernacht is het nog de lokale dag, niet de UTC-dag", () => {
    // 23:59 lokaal: in een tijdzone ten oosten van UTC is dat in UTC nog
    // dezelfde dag, ten westen al de volgende. De lokale dag blijft leidend.
    const lateEvening = new Date(2026, 5, 30, 23, 59, 59);
    expect(localDateString(lateEvening)).toBe("2026-06-30");
    const justAfterMidnight = new Date(2026, 6, 1, 0, 0, 1);
    expect(localDateString(justAfterMidnight)).toBe("2026-07-01");
  });
});

describe("addDays — rekenen met kalenderdagen", () => {
  it("telt dagen op en af over maand- en jaargrenzen", () => {
    expect(addDays("2026-12-07", -90)).toBe("2026-09-08");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-28", 2)).toBe("2026-03-30"); // over de zomertijd
  });
});

describe("isLocalDate", () => {
  it("herkent alleen een geldige YYYY-MM-DD", () => {
    expect(isLocalDate("2026-12-07")).toBe(true);
    expect(isLocalDate("2026-2-7")).toBe(false);
    expect(isLocalDate("2026-02-30")).toBe(false);
    expect(isLocalDate("2026-12-07T00:00:00Z")).toBe(false);
    expect(isLocalDate(null)).toBe(false);
  });
});

describe("msUntilNextLocalDay — tot de volgende lokale middernacht (LST-0040)", () => {
  it("telt tot 00:00 lokale tijd van de volgende dag", () => {
    expect(msUntilNextLocalDay(new Date(2026, 11, 7, 23, 30))).toBe(
      30 * 60 * 1000,
    );
    expect(msUntilNextLocalDay(new Date(2026, 11, 7, 0, 0, 0, 0))).toBe(
      24 * 60 * 60 * 1000,
    );
  });

  it("geeft nooit 0 of negatief, ook niet precies op middernacht", () => {
    expect(
      msUntilNextLocalDay(new Date(2026, 11, 8, 0, 0, 0, 0)),
    ).toBeGreaterThan(0);
  });
});
