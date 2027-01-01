import { describe, expect, it } from "vitest";

import {
  clearUserData,
  loadTodoTab,
  loadView,
  saveTodoTab,
  saveView,
  todoTabKey,
  viewKey,
  type StorageBackend,
} from "./storage";

function memoryStorage(): StorageBackend {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
}

const USER = "user-a";

describe("laatst gebruikte weergave van een takenlijst (LST-0088, §8.13)", () => {
  it("de key is per userId", () => {
    expect(todoTabKey("u")).toBe("lijstjes:todo-tab:u");
  });

  it("zonder opgeslagen weergave: Per dag", () => {
    expect(loadTodoTab(USER, memoryStorage())).toBe("day");
  });

  it("onthoudt de weergave, alleen voor die gebruiker", () => {
    const backend = memoryStorage();
    saveTodoTab(USER, "overview", backend);
    expect(loadTodoTab(USER, backend)).toBe("overview");
    expect(loadTodoTab("user-b", backend)).toBe("day");
    saveTodoTab(USER, "day", backend);
    expect(loadTodoTab(USER, backend)).toBe("day");
  });

  it("een onbekende of kapotte waarde leest als Per dag", () => {
    for (const raw of [
      '"week"',
      "{kapot",
      "null",
      "42",
      '{"tab":"overview"}',
    ]) {
      const backend = memoryStorage();
      backend.setItem(todoTabKey(USER), raw);
      expect(loadTodoTab(USER, backend)).toBe("day");
    }
  });

  it("staat los van de laatst bezochte pagina", () => {
    const backend = memoryStorage();
    const view = { section: "tasks", listId: null, todoListId: "T1" } as const;
    saveView(USER, view, backend);
    const raw = backend.getItem(viewKey(USER));
    saveTodoTab(USER, "overview", backend);
    expect(backend.getItem(viewKey(USER))).toBe(raw);
    expect(loadView(USER, backend)).toEqual(view);
  });

  it("clearUserData wist hem, alleen van die gebruiker", () => {
    const backend = memoryStorage();
    saveTodoTab(USER, "overview", backend);
    saveTodoTab("user-b", "overview", backend);
    clearUserData(USER, backend);
    expect(backend.getItem(todoTabKey(USER))).toBeNull();
    expect(loadTodoTab("user-b", backend)).toBe("overview");
  });
});
