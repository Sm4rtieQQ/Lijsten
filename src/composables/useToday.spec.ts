// De zomertijd-tests hebben een tijdzone mét zomertijd nodig; de rest is
// tijdzone-onafhankelijk (alles hieronder bouwt tijden met lokale getters).
process.env.TZ = "Europe/Amsterdam";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { localDateString, msUntilNextLocalDay } from "../lib/localDate";
import { refreshToday, startTodayClock, useToday } from "./useToday";

const HOUR = 60 * 60 * 1000;

function setVisibility(doc: Document, state: DocumentVisibilityState): void {
  Object.defineProperty(doc, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  doc.dispatchEvent(new Event("visibilitychange"));
}

describe("useToday — een reactieve 'vandaag' (LST-0040)", () => {
  let doc: Document;
  let stop: (() => void) | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 23, 30));
    doc = document.implementation.createHTMLDocument("today");
  });

  afterEach(() => {
    stop?.();
    stop = null;
    vi.useRealTimers();
  });

  it("de testtijdzone heeft zomertijd (anders bewijzen de DST-tests niets)", () => {
    const winter = new Date(2026, 0, 15).getTimezoneOffset();
    const summer = new Date(2026, 6, 15).getTimezoneOffset();
    expect(winter).not.toBe(summer);
  });

  it("geeft de lokale datum van nu, ook vlak voor middernacht", () => {
    expect(useToday().today.value).toBe("2026-12-07");
  });

  it("refreshToday leest de klok van het meegegeven moment", () => {
    expect(refreshToday(new Date(2026, 11, 8, 0, 1))).toBe("2026-12-08");
    expect(useToday().today.value).toBe("2026-12-07"); // leest de nepklok weer
  });

  it("springt om lokale middernacht, en de dag daarna weer", () => {
    const { today } = useToday();
    stop = startTodayClock(doc);

    vi.advanceTimersByTime(30 * 60 * 1000 - 1);
    expect(today.value).toBe("2026-12-07");
    vi.advanceTimersByTime(1);
    expect(today.value).toBe("2026-12-08");

    vi.advanceTimersByTime(24 * HOUR);
    expect(today.value).toBe("2026-12-09");
  });

  it("ververst zodra het document zichtbaar wordt, niet bij verbergen", () => {
    const { today } = useToday();
    stop = startTodayClock(doc);

    vi.setSystemTime(new Date(2026, 11, 9, 8, 0)); // de timer stond stil
    setVisibility(doc, "hidden");
    expect(today.value).toBe("2026-12-07");
    setVisibility(doc, "visible");
    expect(today.value).toBe("2026-12-09");
  });

  it("zet de middernachttimer opnieuw na terugkeer in de app", () => {
    const { today } = useToday();
    stop = startTodayClock(doc);

    vi.setSystemTime(new Date(2026, 11, 8, 12, 0));
    setVisibility(doc, "visible");
    expect(today.value).toBe("2026-12-08");
    // De volgende middernacht is over 12 uur, niet over de oude 30 minuten.
    vi.advanceTimersByTime(12 * HOUR - 1);
    expect(today.value).toBe("2026-12-08");
    vi.advanceTimersByTime(1);
    expect(today.value).toBe("2026-12-09");
  });

  it("de stopfunctie ruimt timer en listener op", () => {
    const { today } = useToday();
    const stopClock = startTodayClock(doc);
    stopClock();

    vi.advanceTimersByTime(48 * HOUR);
    expect(today.value).toBe("2026-12-07");
    vi.setSystemTime(new Date(2026, 11, 20, 8, 0));
    setVisibility(doc, "visible");
    expect(today.value).toBe("2026-12-07");
    expect(vi.getTimerCount()).toBe(0);
  });

  describe("startClock — één gedeelde klok voor alle gebruikers", () => {
    it("meerdere gebruikers delen één timer en één listener; de laatste stopt hem", () => {
      const add = vi.spyOn(doc, "addEventListener");
      const remove = vi.spyOn(doc, "removeEventListener");
      const { today, startClock } = useToday();

      const stopA = startClock(doc);
      const stopB = startClock(doc);
      expect(vi.getTimerCount()).toBe(1);
      expect(
        add.mock.calls.filter(([t]) => t === "visibilitychange"),
      ).toHaveLength(2);
      expect(
        remove.mock.calls.filter(([t]) => t === "visibilitychange"),
      ).toHaveLength(1);

      stopA();
      expect(vi.getTimerCount()).toBe(1); // B gebruikt hem nog
      vi.advanceTimersByTime(30 * 60 * 1000);
      expect(today.value).toBe("2026-12-08");

      stopB();
      expect(vi.getTimerCount()).toBe(0);
      expect(
        remove.mock.calls.filter(([t]) => t === "visibilitychange"),
      ).toHaveLength(2);
    });

    it("een stopfunctie twee keer aanroepen telt niet dubbel", () => {
      const { startClock } = useToday();
      const stopA = startClock(doc);
      const stopB = startClock(doc);
      stopA();
      stopA();
      expect(vi.getTimerCount()).toBe(1); // B draait nog
      stopB();
      expect(vi.getTimerCount()).toBe(0);
    });

    it("een nieuwe gebruiker zet de timer opnieuw, vanaf de klok van dat moment", () => {
      const { today, startClock } = useToday();
      const stopA = startClock(doc); // timer: over 30 minuten
      vi.setSystemTime(new Date(2026, 11, 7, 23, 45)); // de klok verschoof
      const stopB = startClock(doc);

      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(15 * 60 * 1000);
      expect(today.value).toBe("2026-12-08");
      stopA();
      stopB();
    });
  });

  describe("zomertijd, Europe/Amsterdam (de laatste zondag van maart en oktober)", () => {
    it("lente: 29 maart 2026 is 23 uur lang; de timer rekent op de datum, niet op 24 uur", () => {
      vi.setSystemTime(new Date(2026, 2, 28, 23, 30));
      const { today } = useToday();
      stop = startTodayClock(doc);

      vi.advanceTimersByTime(30 * 60 * 1000);
      expect(today.value).toBe("2026-03-29");
      // Een vaste 24-uursinterval zou hier pas om 01:00 op 30 maart afgaan.
      vi.advanceTimersByTime(23 * HOUR - 1);
      expect(today.value).toBe("2026-03-29");
      vi.advanceTimersByTime(1);
      expect(today.value).toBe("2026-03-30");
    });

    it("herfst: 25 oktober 2026 is 25 uur lang; vroeger afgaan slaat geen dag over of dubbel", () => {
      vi.setSystemTime(new Date(2026, 9, 24, 23, 30));
      const { today } = useToday();
      stop = startTodayClock(doc);

      vi.advanceTimersByTime(30 * 60 * 1000);
      expect(today.value).toBe("2026-10-25");
      // Een vaste 24-uursinterval zou om 23:00 op 25 oktober al 'morgen' tonen.
      vi.advanceTimersByTime(24 * HOUR);
      expect(today.value).toBe("2026-10-25");
      vi.advanceTimersByTime(HOUR - 1);
      expect(today.value).toBe("2026-10-25");
      vi.advanceTimersByTime(1);
      expect(today.value).toBe("2026-10-26");
    });

    it("msUntilNextLocalDay telt de werkelijke lengte van de dag", () => {
      expect(msUntilNextLocalDay(new Date(2026, 2, 29, 0, 0))).toBe(23 * HOUR);
      expect(msUntilNextLocalDay(new Date(2026, 9, 25, 0, 0))).toBe(25 * HOUR);
      expect(msUntilNextLocalDay(new Date(2026, 5, 10, 0, 0))).toBe(24 * HOUR);
    });

    it("de lokale datum klopt rond de omschakeling zelf", () => {
      // Lente: 02:00 → 03:00. Herfst: 03:00 → 02:00.
      expect(localDateString(new Date(2026, 2, 29, 1, 59))).toBe("2026-03-29");
      expect(localDateString(new Date(2026, 2, 29, 3, 0))).toBe("2026-03-29");
      expect(localDateString(new Date(2026, 9, 25, 2, 30))).toBe("2026-10-25");
      expect(localDateString(new Date(2026, 9, 25, 23, 59))).toBe("2026-10-25");
    });
  });
});
