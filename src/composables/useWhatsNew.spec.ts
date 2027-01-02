import { beforeEach, describe, expect, it, vi } from "vitest";

import type { WhatsNewData } from "../lib/whatsNew";

const { data } = vi.hoisted(() => ({
  data: { version: "0.0.0", release: null } as WhatsNewData,
}));
vi.mock("../lib/whatsNewData", () => ({ whatsNewData: data }));

import {
  clearUserData,
  loadSeenVersion,
  saveLists,
  saveSeenVersion,
} from "../lib/storage";
import { prepareWhatsNew, useWhatsNew } from "./useWhatsNew";

const { open, openWhatsNew, openPendingWhatsNew } = useWhatsNew();

/** De app draait `version`; de nieuwste regels horen bij `release`. */
function run(version: string, release: string | null): void {
  data.version = version;
  data.release = release
    ? { version: release, lines: [{ lead: "Kop.", text: "Zin." }] }
    : null;
}

/** Een start van de app: beslissen, en daarna het scherm tonen. */
function start(userId = "a"): boolean {
  prepareWhatsNew(userId);
  openPendingWhatsNew();
  return open.value;
}

beforeEach(() => {
  localStorage.clear();
  open.value = false;
  run("1.7.0", "1.7.0");
});

describe("useWhatsNew — wanneer de popup vanzelf opent (§8.21)", () => {
  it("opent één keer na een update", () => {
    saveSeenVersion("a", "1.6.0");
    expect(start()).toBe(true);
    expect(loadSeenVersion("a")).toBe("1.7.0");
    expect(start()).toBe(false);
  });

  it("opent na de update die dit bracht: niets onthouden, wel lijstjes op het toestel", () => {
    saveLists("a", []);
    expect(start()).toBe(true);
  });

  it("van 1.5.1 naar 1.6.0: wie al lijstjes op het toestel heeft ziet hem één keer, een nieuwe gebruiker niet", () => {
    run("1.6.0", "1.6.0");
    // Letterlijk wat 1.5.1 bewaarde; een geziene versie kende die nog niet.
    localStorage.setItem(
      "lijstjes:data:a",
      JSON.stringify([
        {
          id: "0b9f7c1e-5a52-4d0e-9a0c-3f1d2b7c8e90",
          title: "Boodschappen",
          createdAt: "2026-11-18T09:00:00.000Z",
          items: [
            {
              id: "6d1f0a34-2c8b-4f7e-8b1d-9e5a4c3b2f10",
              listId: "0b9f7c1e-5a52-4d0e-9a0c-3f1d2b7c8e90",
              text: "Melk",
              done: false,
              position: 0,
              createdAt: "2026-11-18T09:01:00.000Z",
            },
          ],
        },
      ]),
    );
    expect(start("a")).toBe(true);
    expect(start("a")).toBe(false);
    expect(start("nieuw")).toBe(false);
  });

  it("een nieuwe installatie, nieuw toestel of opnieuw inloggen krijgt geen popup", () => {
    expect(start()).toBe(false);
    expect(loadSeenVersion("a")).toBe("1.7.0");
    // De eerste pull vult daarna de cache; dat maakt het niet alsnog nieuws.
    saveLists("a", []);
    expect(start()).toBe(false);
    clearUserData("a");
    expect(start()).toBe(false);
  });

  it("een release zonder regels opent niets, de volgende met regels wel", () => {
    saveLists("a", []);
    run("1.7.0", null);
    expect(start()).toBe(false);
    expect(loadSeenVersion("a")).toBe("1.7.0");
    run("1.8.0", "1.8.0");
    expect(start()).toBe(true);
  });

  it("van 1.7.0 naar 1.8.1 (`Geen`) toont de regels van 1.8.0, één keer", () => {
    saveSeenVersion("a", "1.7.0");
    run("1.8.1", "1.8.0");
    expect(start()).toBe(true);
    expect(loadSeenVersion("a")).toBe("1.8.1");
    expect(start()).toBe(false);
  });

  it("wie 1.8.0 al zag, krijgt bij 1.8.1 met `Geen` niets", () => {
    saveSeenVersion("a", "1.8.0");
    run("1.8.1", "1.8.0");
    expect(start()).toBe(false);
    expect(loadSeenVersion("a")).toBe("1.8.1");
  });

  it("vergelijkt als getallen: 1.10.0 is nieuwer dan 1.9.0", () => {
    saveSeenVersion("a", "1.9.0");
    run("1.10.0", "1.10.0");
    expect(start()).toBe(true);
  });

  it("een lagere versie dan de geziene opent niets en vergeet niets", () => {
    saveSeenVersion("a", "1.8.0");
    expect(start()).toBe(false);
    expect(loadSeenVersion("a")).toBe("1.8.0");
  });

  it("telt pas als gezien wanneer hij echt opent", () => {
    saveSeenVersion("a", "1.6.0");
    prepareWhatsNew("a");
    expect(loadSeenVersion("a")).toBe("1.6.0");
    // De app ging dicht op het laadscherm: de volgende start toont hem alsnog.
    expect(start()).toBe(true);
  });

  it("onthoudt per gebruiker", () => {
    saveSeenVersion("a", "1.6.0");
    saveSeenVersion("b", "1.6.0");
    expect(start("a")).toBe(true);
    expect(loadSeenVersion("b")).toBe("1.6.0");
    expect(start("b")).toBe(true);
  });

  it("een andere gebruiker erft de wachtende popup niet", () => {
    saveSeenVersion("a", "1.6.0");
    prepareWhatsNew("a");
    expect(start("b")).toBe(false);
  });
});

describe("useWhatsNew — opslag die niet meewerkt", () => {
  it("een onleesbare waarde telt als nog nooit gezien", () => {
    saveSeenVersion("a", "{kapot");
    expect(start()).toBe(false);
    saveSeenVersion("a", "{kapot");
    saveLists("a", []);
    expect(start()).toBe(true);
    expect(loadSeenVersion("a")).toBe("1.7.0");
  });

  it("volle opslag: de popup opent gewoon, en komt hooguit nog eens", () => {
    saveSeenVersion("a", "1.6.0");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("vol", "QuotaExceededError");
    });
    expect(start()).toBe(true);
    expect(start()).toBe(true);
  });

  it("geblokkeerde opslag: geen popup en geen fout", () => {
    const blocked = (): never => {
      throw new DOMException("dicht", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    expect(start()).toBe(false);
  });
});

describe("useWhatsNew — vanuit het menu", () => {
  it("opent altijd, ook als alles al gezien is", () => {
    saveSeenVersion("a", "1.7.0");
    expect(start()).toBe(false);
    openWhatsNew();
    expect(open.value).toBe(true);
  });

  it("opent niets als geen enkele release regels heeft", () => {
    run("1.7.0", null);
    openWhatsNew();
    expect(open.value).toBe(false);
  });
});
