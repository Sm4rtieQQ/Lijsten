import { describe, expect, it } from "vitest";

import { rowInGap } from "./rowInGap";

const box = (id: string, left: number, top: number) => ({
  id,
  left,
  top,
  right: left + 100,
  bottom: top + 50,
});

describe("rowInGap (LST-0153)", () => {
  // a b
  // c d
  // e
  const grid = [
    box("a", 0, 0),
    box("b", 110, 0),
    box("c", 0, 60),
    box("d", 110, 60),
    box("e", 0, 120),
  ];

  it("tussen twee kaarten naast elkaar: de kaart waar de lijn bij het gat hoort", () => {
    expect(rowInGap(grid, "a", 105, 80)).toBe("c");
    expect(rowInGap(grid, "e", 105, 80)).toBe("d");
  });

  it("tussen twee kaarten boven elkaar telt de eigen kolom", () => {
    expect(rowInGap(grid, "a", 150, 55)).toBe("b");
    expect(rowInGap(grid, "e", 150, 55)).toBe("d");
  });

  it("de lege plek naast de laatste kaart is die kaart", () => {
    expect(rowInGap(grid, "a", 150, 140)).toBe("e");
  });

  it("een rij uit een ander blok komt vóór de rij eronder", () => {
    expect(rowInGap(grid, "x", 50, 55)).toBe("c");
  });

  it("boven de eerste, onder de laatste en zonder rijen: niets", () => {
    expect(rowInGap(grid, "a", 50, -5)).toBeNull();
    expect(rowInGap(grid, "a", 50, 175)).toBeNull();
    expect(rowInGap([], "a", 50, 5)).toBeNull();
  });
});
