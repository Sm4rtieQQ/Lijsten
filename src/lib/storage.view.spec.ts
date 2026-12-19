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
      todoListId: null,
    });
  });

  it("het overzicht wist de key, zoals vroeger", () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "lists", listId: "L1", todoListId: null },
      backend,
    );
    saveView(
      USER,
      { section: "lists", listId: null, todoListId: null },
      backend,
    );
    expect(backend.raw(viewKey(USER))).toBeNull();
  });

  it("een open lijst blijft een JSON-string, zoals vroeger", () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "lists", listId: "L1", todoListId: null },
      backend,
    );
    expect(backend.raw(viewKey(USER))).toBe('"L1"');
    expect(loadView(USER, backend)).toEqual({
      section: "lists",
      listId: "L1",
      todoListId: null,
    });
  });

  it("Taken wordt een object en komt zo terug", () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "tasks", listId: null, todoListId: null },
      backend,
    );
    expect(JSON.parse(backend.raw(viewKey(USER))!)).toEqual({
      section: "tasks",
    });
    expect(loadView(USER, backend)).toEqual({
      section: "tasks",
      listId: null,
      todoListId: null,
    });
  });

  it("een oudere app-versie leest Taken als het overzicht, en een lijst nog als die lijst", () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "tasks", listId: null, todoListId: null },
      backend,
    );
    expect(oldClientRead(backend.raw(viewKey(USER)))).toBeNull();
    saveView(
      USER,
      { section: "lists", listId: "L1", todoListId: null },
      backend,
    );
    expect(oldClientRead(backend.raw(viewKey(USER)))).toBe("L1");
  });

  it("onbekende of kapotte waarden vallen terug op het lijstenoverzicht", () => {
    for (const raw of ["{", "42", "null", '{"section":"agenda"}', "[]"]) {
      const backend = memoryStorage();
      backend.setItem(viewKey(USER), raw);
      expect(loadView(USER, backend)).toEqual({
        section: "lists",
        listId: null,
        todoListId: null,
      });
    }
  });

  it("is per gebruiker (§7.1)", () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "tasks", listId: null, todoListId: null },
      backend,
    );
    expect(loadView("user-b", backend)).toEqual({
      section: "lists",
      listId: null,
      todoListId: null,
    });
  });
});

/**
 * Wat een app-versie van LST-0041/LST-0050 met de key doet: een string is een
 * lijst-id, `{"section":"tasks"}` (en elk object met die sectie) is Taken.
 */
function lst0041ClientRead(raw: string | null): "lists" | "tasks" | string {
  if (raw === null) return "lists";
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed === "string") return parsed;
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    (parsed as { section?: unknown }).section === "tasks"
  ) {
    return "tasks";
  }
  return "lists";
}

describe("laatst bezochte pagina: een open takenlijst (LST-0051, §8.13)", () => {
  it("een open takenlijst wordt Taken plus het id, en komt zo terug", () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "tasks", listId: null, todoListId: "T1" },
      backend,
    );
    expect(JSON.parse(backend.raw(viewKey(USER))!)).toEqual({
      section: "tasks",
      todoListId: "T1",
    });
    expect(loadView(USER, backend)).toEqual({
      section: "tasks",
      listId: null,
      todoListId: "T1",
    });
  });

  it('het takenoverzicht blijft {"section":"tasks"}', () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "tasks", listId: null, todoListId: "T1" },
      backend,
    );
    saveView(
      USER,
      { section: "tasks", listId: null, todoListId: null },
      backend,
    );
    expect(backend.raw(viewKey(USER))).toBe('{"section":"tasks"}');
  });

  it("een oudere app-versie landt op zijn overzicht: vóór LST-0041 Lijstjes, LST-0041/0050 Taken", () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "tasks", listId: null, todoListId: "T1" },
      backend,
    );
    const raw = backend.raw(viewKey(USER));
    expect(oldClientRead(raw)).toBeNull();
    expect(lst0041ClientRead(raw)).toBe("tasks");
  });

  it("een takenlijst-id hoort alleen bij Taken", () => {
    const backend = memoryStorage();
    saveView(
      USER,
      { section: "lists", listId: "L1", todoListId: "T1" },
      backend,
    );
    expect(loadView(USER, backend)).toEqual({
      section: "lists",
      listId: "L1",
      todoListId: null,
    });
  });

  it("een kapot takenlijst-id valt terug op het takenoverzicht", () => {
    for (const raw of [
      '{"section":"tasks","todoListId":42}',
      '{"section":"tasks","todoListId":""}',
      '{"section":"tasks","todoListId":null}',
    ]) {
      const backend = memoryStorage();
      backend.setItem(viewKey(USER), raw);
      expect(loadView(USER, backend)).toEqual({
        section: "tasks",
        listId: null,
        todoListId: null,
      });
    }
  });
});
