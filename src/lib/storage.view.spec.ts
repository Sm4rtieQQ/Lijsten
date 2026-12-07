import { describe, expect, it } from "vitest";

import { loadView, saveView, viewKey, type StorageBackend } from "./storage";

function memoryStorage(): StorageBackend & { raw(key: string): string | null } {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
    raw: (key) => store.get(key) ?? null,
  };
}

/**
 * Wat een app-versie van vóór LST-0041 met de key doet (`loadActiveView`):
 * alleen een string is een lijst-id, al het andere is het overzicht.
 */
function oldClientRead(raw: string | null): string | null {
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "string" ? parsed : null;
  } catch {
    return null;
  }
}

const USER = "user-a";

describe("laatst bezochte pagina: lijsten, een lijst of Taken (LST-0041, §8.13)", () => {
  it("zonder opgeslagen pagina: het lijstenoverzicht", () => {
    expect(loadView(USER, memoryStorage())).toEqual({
      section: "lists",
      listId: null,
    });
  });

  it("het overzicht wist de key, zoals vroeger", () => {
    const backend = memoryStorage();
    saveView(USER, { section: "lists", listId: "L1" }, backend);
    saveView(USER, { section: "lists", listId: null }, backend);
    expect(backend.raw(viewKey(USER))).toBeNull();
  });

  it("een open lijst blijft een JSON-string, zoals vroeger", () => {
    const backend = memoryStorage();
    saveView(USER, { section: "lists", listId: "L1" }, backend);
    expect(backend.raw(viewKey(USER))).toBe('"L1"');
    expect(loadView(USER, backend)).toEqual({ section: "lists", listId: "L1" });
  });

  it("Taken wordt een object en komt zo terug", () => {
    const backend = memoryStorage();
    saveView(USER, { section: "tasks", listId: null }, backend);
    expect(JSON.parse(backend.raw(viewKey(USER))!)).toEqual({
      section: "tasks",
    });
    expect(loadView(USER, backend)).toEqual({
      section: "tasks",
      listId: null,
    });
  });

  it("een oudere app-versie leest Taken als het overzicht, en een lijst nog als die lijst", () => {
    const backend = memoryStorage();
    saveView(USER, { section: "tasks", listId: null }, backend);
    expect(oldClientRead(backend.raw(viewKey(USER)))).toBeNull();
    saveView(USER, { section: "lists", listId: "L1" }, backend);
    expect(oldClientRead(backend.raw(viewKey(USER)))).toBe("L1");
  });

  it("onbekende of kapotte waarden vallen terug op het lijstenoverzicht", () => {
    for (const raw of ["{", "42", "null", '{"section":"agenda"}', "[]"]) {
      const backend = memoryStorage();
      backend.setItem(viewKey(USER), raw);
      expect(loadView(USER, backend)).toEqual({
        section: "lists",
        listId: null,
      });
    }
  });

  it("is per gebruiker (§7.1)", () => {
    const backend = memoryStorage();
    saveView(USER, { section: "tasks", listId: null }, backend);
    expect(loadView("user-b", backend)).toEqual({
      section: "lists",
      listId: null,
    });
  });
});
