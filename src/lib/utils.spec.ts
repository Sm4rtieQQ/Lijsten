import { describe, expect, it } from "vitest";

import { createId, isExactTitleMatch, moveId, reorderedBy } from "./utils";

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
  it("geeft unieke ids", () => {
    expect(createId()).not.toBe(createId());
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
