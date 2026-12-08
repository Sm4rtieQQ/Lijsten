import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createId,
  isExactTitleMatch,
  isUuid,
  moveId,
  reorderedBy,
} from "./utils";

describe("moveId — drag & drop volgorde", () => {
  const ids = ["a", "b", "c", "d"];

  it("verplaatst naar beneden en naar boven", () => {
    expect(moveId(ids, "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(moveId(ids, "d", "b")).toEqual(["a", "d", "b", "c"]);
  });

  it("geeft null bij hetzelfde of een onbekend id, en muteert niet", () => {
    expect(moveId(ids, "a", "a")).toBeNull();
    expect(moveId(ids, "x", "a")).toBeNull();
    expect(moveId(ids, "a", "x")).toBeNull();
    expect(ids).toEqual(["a", "b", "c", "d"]);
  });
});

describe("isExactTitleMatch (§8.3)", () => {
  it("exact en hoofdlettergevoelig na trim", () => {
    expect(isExactTitleMatch("  Boodschappen ", "Boodschappen")).toBe(true);
    expect(isExactTitleMatch("boodschappen", "Boodschappen")).toBe(false);
  });
});

describe("createId", () => {
  const UUID_V4 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("geeft unieke ids", () => {
    expect(createId()).not.toBe(createId());
  });

  it("geeft een UUID v4 met randomUUID", () => {
    expect(createId()).toMatch(UUID_V4);
  });

  // LST-0054: buiten een secure context (http op het LAN) ontbreekt
  // randomUUID; de uuid-kolommen weigeren dan alles behalve een UUID (22P02).
  it("geeft ook zonder randomUUID (insecure context) een UUID v4", () => {
    const { getRandomValues } = globalThis.crypto;
    vi.stubGlobal("crypto", {
      getRandomValues: getRandomValues.bind(globalThis.crypto),
    });
    const ids = Array.from({ length: 50 }, createId);
    for (const id of ids) expect(id).toMatch(UUID_V4);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("isUuid", () => {
  it("herkent wat de uuid-kolom accepteert", () => {
    expect(isUuid("0b9c3f0e-6a51-4d0e-9a2f-5c1d2e3f4a5b")).toBe(true);
    expect(isUuid("0B9C3F0E-6A51-4D0E-9A2F-5C1D2E3F4A5B")).toBe(true);
    expect(isUuid("1796726846955-qzucqr43")).toBe(false);
    expect(isUuid("")).toBe(false);
  });
});

describe("reorderedBy — alleen een volledige, echte herschikking", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("geeft de entiteiten in de nieuwe volgorde", () => {
    expect(reorderedBy(items, ["c", "a", "b"])).toEqual([
      { id: "c" },
      { id: "a" },
      { id: "b" },
    ]);
  });

  it("null bij een onvolledige lijst, een onbekend of dubbel id, of dezelfde volgorde", () => {
    expect(reorderedBy(items, ["a", "b"])).toBeNull();
    expect(reorderedBy(items, ["a", "b", "x"])).toBeNull();
    expect(reorderedBy(items, ["a", "a", "b"])).toBeNull();
    expect(reorderedBy(items, ["a", "b", "c"])).toBeNull();
  });
});
