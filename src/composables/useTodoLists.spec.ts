import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Task, TodoList } from "../types/app";

const mocks = vi.hoisted(() => ({
  markDirty: vi.fn(),
  registerPuller: vi.fn(),
  listeners: [] as Array<(userId: string | null) => void>,
  syncUser: null as string | null,
  pullTodoListsFromServer: vi.fn(),
  /** Standaard geen server; de pull-tests zetten hier een nep-client neer. */
  supabase: null as object | null,
}));

vi.mock("../lib/supabase", () => ({
  get supabase() {
    return mocks.supabase;
  },
  isSupabaseConfigured: false,
}));
vi.mock("../lib/sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/sync")>()),
  pullTodoListsFromServer: mocks.pullTodoListsFromServer,
}));
vi.mock("./useSync", () => ({
  markDirty: mocks.markDirty,
  registerPuller: mocks.registerPuller,
  getSyncUser: () => mocks.syncUser,
  onSyncUserChange: (listener: (userId: string | null) => void) => {
    mocks.listeners.push(listener);
    return () => undefined;
  },
}));

import { createOutboxEntry } from "../lib/outbox";
import {
  loadTaskQueue,
  loadTasks,
  loadTodoLists,
  saveTaskQueue,
  saveTasks,
  saveTodoLists,
  StorageFullError,
} from "../lib/storage";
import {
  TODO_LIST_TITLE_REQUIRED,
  LIST_TITLE_TOO_LONG,
} from "../lib/taskValidation";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

const USER = "user-a";
const L = useTodoLists();
const T = useTasks();
/** Zoals `bindSyncUser` in `useSync` de gebruiker doorgeeft. */
const bind = (userId: string | null): void => {
  mocks.syncUser = userId;
  for (const listener of mocks.listeners) listener(userId);
};
const opTypes = (): string[] => loadTaskQueue(USER).map((e) => e.type);
/** De pulls van de taakwachtrij (bij het laden): eerst `useTasks`, dan `useTodoLists`. */
const taskQueuePulls = mocks.registerPuller.mock.calls
  .filter((call) => call[1] === "tasks")
  .map((call) => call[0] as () => Promise<string | null>);
const todoListPull = (): (() => Promise<string | null>) =>
  taskQueuePulls.at(-1)!;

const list = (id: string, patch: Partial<TodoList> = {}): TodoList => ({
  id,
  title: id,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
  ...patch,
});
const task = (id: string, todoListId: string): Task => ({
  id,
  todoListId,
  name: id,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
});

/** Parkeert de hele opgeslagen taakwachtrij (de server weigerde hem blijvend). */
const parkTaskQueue = (): void =>
  saveTaskQueue(
    USER,
    loadTaskQueue(USER).map((entry) => ({
      ...entry,
      attempts: 3,
      rejections: 3,
      lastError: "Geen toegang tot deze gegevens.",
      lastCode: "23503",
      parkedAt: "2026-12-18T10:00:00.000Z",
    })),
  );

const NOW = new Date(2026, 11, 7, 12, 0);

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.markDirty.mockClear();
  mocks.pullTodoListsFromServer.mockReset();
  bind(USER);
});

afterEach(() => {
  bind(null);
  mocks.supabase = null;
  vi.useRealTimers();
});

describe("useTodoLists — per gebruiker (LST-0050)", () => {
  it("todoListsKnown: alleen met een cache of na een gelukte pull", async () => {
    bind(USER);
    expect(L.todoListsKnown.value).toBe(false); // leeg apparaat, nog geen sync

    saveTodoLists(USER, []);
    bind(USER);
    expect(L.todoListsKnown.value).toBe(true); // de server had geen lijsten

    localStorage.clear();
    bind(USER);
    mocks.supabase = {};
    mocks.pullTodoListsFromServer.mockResolvedValue({
      data: [],
      error: null,
      missingTable: true,
    });
    await todoListPull()();
    expect(L.todoListsKnown.value).toBe(true);
  });

  it("registreert zijn pull bij de taakwachtrij, ná die van useTasks", () => {
    expect(taskQueuePulls).toHaveLength(2);
  });

  it("laadt bij het binden alleen de cache van die gebruiker", () => {
    saveTodoLists("user-b", [list("B")]);
    saveTodoLists(USER, [list("A")]);
    bind(USER);
    expect(L.todoLists.value.map((l) => l.id)).toEqual(["A"]);
    bind(null);
    expect(L.todoLists.value).toEqual([]);
  });

  it("zonder gebonden gebruiker gebeurt er niets", () => {
    bind(null);
    expect(L.createTodoList("x")).toEqual({ ok: false, error: null });
    expect(loadTaskQueue(USER)).toEqual([]);
  });
});

describe("useTodoLists — aanmaken en hernoemen", () => {
  it("maakt een lijst bovenaan, met de tijden van nu, en zet todo_list.create in de taakwachtrij", () => {
    L.createTodoList("Werk");
    const result = L.createTodoList("  Thuis ");

    expect(result.ok).toBe(true);
    expect(L.todoLists.value.map((l) => l.title)).toEqual(["Thuis", "Werk"]);
    expect(L.todoLists.value[0]).toMatchObject({
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
    expect(result).toEqual({ ok: true, id: L.todoLists.value[0]!.id });
    expect(loadTodoLists(USER)).toEqual(L.todoLists.value);
    expect(opTypes()).toEqual(["todo_list.create", "todo_list.create"]);
    expect(mocks.markDirty).toHaveBeenCalledTimes(2);
  });

  it("weigert een lege of te lange titel (zoals todo_lists in tasks.sql)", () => {
    expect(L.createTodoList("  ")).toEqual({
      ok: false,
      error: TODO_LIST_TITLE_REQUIRED,
    });
    expect(L.createTodoList("x".repeat(25))).toEqual({
      ok: false,
      error: LIST_TITLE_TOO_LONG,
    });
    expect(L.createTodoList("x".repeat(24)).ok).toBe(true);
    expect(opTypes()).toEqual(["todo_list.create"]);
  });

  it("hernoemen zet de titel en updated_at en stuurt todo_list.update", () => {
    saveTodoLists(USER, [list("A")]);
    bind(USER);

    expect(L.renameTodoList("A", " Nieuw ")).toEqual({ ok: true, id: "A" });

    expect(L.todoLists.value[0]).toMatchObject({
      title: "Nieuw",
      updatedAt: NOW.toISOString(),
    });
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "todo_list.update", todoList: { id: "A", title: "Nieuw" } },
    ]);
  });

  it("hernoemen naar dezelfde titel, naar een ongeldige of van een onbekende lijst doet niets", () => {
    saveTodoLists(USER, [list("A")]);
    bind(USER);
    expect(L.renameTodoList("A", "A")).toEqual({ ok: true, id: "A" });
    expect(L.renameTodoList("A", "")).toEqual({
      ok: false,
      error: TODO_LIST_TITLE_REQUIRED,
    });
    expect(L.renameTodoList("X", "y")).toEqual({ ok: false, error: null });
    expect(opTypes()).toEqual([]);
  });
});

describe("useTodoLists — verwijderen", () => {
  it("haalt de lijst en zijn taken weg en schrapt hun wachtende operaties", () => {
    saveTodoLists(USER, [list("A"), list("B")]);
    saveTasks(USER, [task("T1", "A"), task("T2", "B")]);
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "todo_list.update", todoList: list("A") }),
      createOutboxEntry({ type: "task.create", task: task("T1", "A") }),
      createOutboxEntry({ type: "task.create", task: task("T2", "B") }),
    ]);
    bind(USER);

    L.deleteTodoList("A");

    expect(L.todoLists.value.map((l) => l.id)).toEqual(["B"]);
    expect(loadTodoLists(USER)!.map((l) => l.id)).toEqual(["B"]);
    expect(T.tasks.value.map((t) => t.id)).toEqual(["T2"]);
    expect(loadTasks(USER)!.map((t) => t.id)).toEqual(["T2"]);
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "task.create", task: { id: "T2" } },
      { type: "todo_list.delete", todoListId: "A" },
    ]);
    expect(mocks.markDirty).toHaveBeenCalled();
  });

  it("de delete wacht op taken met een wachtende create of update (bv. een verhuizing uit de lijst)", () => {
    saveTodoLists(USER, [list("A"), list("B")]);
    saveTasks(USER, [task("T2", "B")]);
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "task.update", task: task("T2", "B") }),
    ]);
    bind(USER);

    L.deleteTodoList("A");

    expect(loadTaskQueue(USER).at(-1)).toMatchObject({
      type: "todo_list.delete",
      todoListId: "A",
      waitForTaskIds: ["T2"],
    });
  });

  it("een onbekende lijst verwijderen doet niets", () => {
    L.deleteTodoList("X");
    expect(opTypes()).toEqual([]);
  });
});

describe("useTodoLists — volgorde", () => {
  beforeEach(() => {
    saveTodoLists(USER, [list("A"), list("B"), list("C")]);
    bind(USER);
  });

  it("zet de nieuwe volgorde en stuurt één todo_list.reorder", () => {
    L.reorderTodoLists(["C", "A", "B"]);
    expect(L.todoLists.value.map((l) => l.id)).toEqual(["C", "A", "B"]);
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "todo_list.reorder", todoListIds: ["C", "A", "B"] },
    ]);
  });

  it("niets bij een onvolledige lijst, een onbekend id of dezelfde volgorde", () => {
    L.reorderTodoLists(["A", "B"]);
    L.reorderTodoLists(["A", "B", "X"]);
    L.reorderTodoLists(["A", "B", "C"]);
    expect(opTypes()).toEqual([]);
  });
});

describe("useTodoLists — pull", () => {
  beforeEach(() => {
    mocks.supabase = {};
  });

  it("vervangt state en cache", async () => {
    mocks.pullTodoListsFromServer.mockResolvedValue({
      data: [list("S")],
      error: null,
      missingTable: false,
    });
    await expect(todoListPull()()).resolves.toBeNull();
    expect(L.todoLists.value.map((l) => l.id)).toEqual(["S"]);
    expect(loadTodoLists(USER)!.map((l) => l.id)).toEqual(["S"]);
  });

  it("niet pullen zolang de taakwachtrij niet leeg is", async () => {
    L.createTodoList("lokaal");
    await todoListPull()();
    expect(mocks.pullTodoListsFromServer).not.toHaveBeenCalled();
  });

  it("een wijziging tijdens de pull wint: het antwoord wordt weggegooid", async () => {
    mocks.pullTodoListsFromServer.mockImplementation(async () => {
      L.createTodoList("tijdens de pull");
      return { data: [list("S")], error: null, missingTable: false };
    });
    await todoListPull()();
    expect(L.todoLists.value.map((l) => l.title)).toEqual(["tijdens de pull"]);
  });

  it("zonder todo_lists-tabel: stil overslaan, geen fout", async () => {
    saveTodoLists(USER, [list("A")]);
    bind(USER);
    mocks.pullTodoListsFromServer.mockResolvedValue({
      data: [],
      error: null,
      missingTable: true,
    });
    await expect(todoListPull()()).resolves.toBeNull();
    expect(L.todoLists.value.map((l) => l.id)).toEqual(["A"]);
  });

  it("een echte fout gaat terug naar useSync (de pill wordt rood)", async () => {
    mocks.pullTodoListsFromServer.mockResolvedValue({
      data: [],
      error: "Synchronisatie mislukt.",
      missingTable: false,
    });
    await expect(todoListPull()()).resolves.toBe("Synchronisatie mislukt.");
  });

  it("volle opslag: ook als de kopie niet past zijn de takenlijsten bekend (LST-0090)", async () => {
    localStorage.clear();
    bind(USER);
    expect(L.todoListsKnown.value).toBe(false);
    mocks.pullTodoListsFromServer.mockResolvedValue({
      data: [],
      error: null,
      missingTable: false,
    });
    const full = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("vol", "QuotaExceededError");
      });

    await expect(todoListPull()()).rejects.toThrow(StorageFullError);
    full.mockRestore();

    expect(L.todoListsKnown.value).toBe(true);
  });

  it("een geparkeerde taak bevriest de takenlijsten niet meer (gedeelde wachtrij, LST-0059)", async () => {
    saveTodoLists(USER, [list("A")]);
    bind(USER);
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "task.create", task: task("t1", "A") }),
    ]);
    parkTaskQueue();
    mocks.pullTodoListsFromServer.mockResolvedValue({
      data: [list("A"), list("S")],
      error: null,
      missingTable: false,
    });

    await todoListPull()();

    expect(L.todoLists.value.map((l) => l.id)).toEqual(["A", "S"]);
  });

  it("een geparkeerde hernoeming houdt de lokale titel (LST-0059)", async () => {
    saveTodoLists(USER, [list("A")]);
    bind(USER);
    L.renameTodoList("A", "Lokaal");
    parkTaskQueue();
    mocks.pullTodoListsFromServer.mockResolvedValue({
      data: [list("A", { title: "Server" }), list("S")],
      error: null,
      missingTable: false,
    });

    await todoListPull()();

    expect(L.todoLists.value.map((l) => l.title)).toEqual(["Lokaal", "S"]);
    expect(loadTodoLists(USER)).toEqual(L.todoLists.value);
  });
});

describe("useTodoLists — eerst de wachtrij, dan de rest (LST-0058)", () => {
  beforeEach(() => {
    saveTodoLists(USER, [list("A"), list("B")]);
    saveTasks(USER, [task("t1", "A"), task("t2", "B")]);
    bind(USER);
  });
  afterEach(() => vi.restoreAllMocks());

  /** Een volle opslag voor de taakwachtrij: elke schrijfpoging daarop faalt. */
  function failQueueWrites(): void {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === `lijstjes:task-queue:${USER}`) {
        throw new DOMException("vol", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    });
  }

  it.each<[string, () => unknown]>([
    ["createTodoList", () => L.createTodoList("Nieuw")],
    ["renameTodoList", () => L.renameTodoList("A", "Anders")],
    ["deleteTodoList", () => L.deleteTodoList("A")],
    ["reorderTodoLists", () => L.reorderTodoLists(["B", "A"])],
  ])("%s: lukt de wachtrij niet, dan verandert er niets", (_, act) => {
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "task.create", task: task("t1", "A") }),
    ]);
    const snapshot = () =>
      JSON.stringify([
        L.todoLists.value,
        T.tasks.value,
        loadTodoLists(USER),
        loadTasks(USER),
        loadTaskQueue(USER),
      ]);
    const before = snapshot();
    failQueueWrites();

    expect(act).toThrow();

    expect(snapshot()).toBe(before);
  });

  it("deleteTodoList: faalt de taken-cache na de wachtrij, dan klopt het geheugen wel", () => {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === `lijstjes:tasks:${USER}`) {
        throw new DOMException("vol", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    });

    // De wachtrij is geschreven, dus de wijziging gaat mee: geen fout (LST-0071).
    expect(() => L.deleteTodoList("A")).not.toThrow();

    expect(opTypes()).toEqual(["todo_list.delete"]);
    expect(L.todoLists.value.map((l) => l.id)).toEqual(["B"]);
    expect(T.tasks.value.map((t) => t.id)).toEqual(["t2"]);
  });

  it("deleteTodoList schoont en zet de delete in één schrijfactie", () => {
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "task.create", task: task("t1", "A") }),
      createOutboxEntry({ type: "task.create", task: task("t2", "B") }),
    ]);
    const setItem = vi.spyOn(Storage.prototype, "setItem");

    L.deleteTodoList("A");

    const queueWrites = setItem.mock.calls.filter(
      ([key]) => key === `lijstjes:task-queue:${USER}`,
    );
    expect(queueWrites).toHaveLength(1);
    expect(opTypes()).toEqual(["task.create", "todo_list.delete"]);
  });
});
