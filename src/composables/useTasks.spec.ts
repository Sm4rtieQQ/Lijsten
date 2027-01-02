import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Task } from "../types/app";

const mocks = vi.hoisted(() => ({
  markDirty: vi.fn(),
  registerPuller: vi.fn(),
  listeners: [] as Array<(userId: string | null) => void>,
  syncUser: null as string | null,
  pullTasksFromServer: vi.fn(),
  pullTasksForDay: vi.fn(),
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
  pullTasksFromServer: mocks.pullTasksFromServer,
  pullTasksForDay: mocks.pullTasksForDay,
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

import { NETWORK_ERROR } from "../lib/errorMessages";
import { localDateString } from "../lib/localDate";
import { createOutboxEntry } from "../lib/outbox";
import {
  loadTaskQueue,
  loadTasks,
  saveTaskQueue,
  saveTasks,
  tasksKey,
  tasksPartialKey,
} from "../lib/storage";
import {
  TASK_DESCRIPTION_TOO_LONG,
  TASK_LIST_REQUIRED,
  TASK_NAME_REQUIRED,
  TASK_NAME_TOO_LONG,
  TASK_POSITION_INVALID,
} from "../lib/taskValidation";
import { tasksForDay, unassignedTasks } from "../lib/taskSelectors";
import { todoLists } from "./todoListState";
import { useTasks } from "./useTasks";
import { useToday } from "./useToday";

const USER = "user-a";
const T = useTasks();
/** Zoals `bindSyncUser` in `useSync` de gebruiker doorgeeft. */
const bind = (userId: string | null): void => {
  mocks.syncUser = userId;
  for (const listener of mocks.listeners) listener(userId);
};
const opTypes = (): string[] => loadTaskQueue(USER).map((e) => e.type);
/** De bij `useSync` aangemelde taakpull (bij het laden van de module). */
const registeredPull = mocks.registerPuller.mock.calls.find(
  (call) => call[1] === "tasks",
)?.[0] as () => Promise<string | null>;
const taskPull = (): (() => Promise<string | null>) => registeredPull;

const stored = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  todoListId: "L1",
  name: id,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
  ...patch,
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

/** Lokaal 7 december 2026, 23:30 (in UTC soms al de 8e). */
const LATE = new Date(2026, 11, 7, 23, 30);

/** De takenlijsten die `useTodoLists` zou laden (een taak mag alleen daarin). */
const knownLists = (...ids: string[]): void => {
  todoLists.value = ids.map((id) => ({
    id,
    title: id,
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
  }));
};

beforeEach(() => {
  localStorage.clear();
  knownLists("L1", "L2", "L3");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(LATE);
  mocks.markDirty.mockClear();
  mocks.pullTasksFromServer.mockReset();
  mocks.pullTasksForDay.mockReset();
  bind(USER);
});

afterEach(() => {
  bind(null);
  mocks.supabase = null;
  vi.useRealTimers();
});

describe("useTasks — per gebruiker (LST-0039, §7.1)", () => {
  it("registreert de taakpull bij useSync", () => {
    expect(taskPull()).toBeTypeOf("function");
  });

  it("laadt bij het binden alleen de cache van die gebruiker; null leegt alleen het geheugen", () => {
    saveTasks("user-b", [stored("B1")]);
    T.addTask({ todoListId: "L1", name: "van A" });

    bind("user-b");
    expect(T.tasks.value.map((t) => t.id)).toEqual(["B1"]);

    bind(null);
    expect(T.tasks.value).toEqual([]);
    expect(loadTasks(USER)).toHaveLength(1); // opslag blijft (onvrijwillig uitloggen)
  });

  it("zonder gebonden gebruiker gebeurt er niets", () => {
    bind(null);
    expect(T.addTask({ todoListId: "L1", name: "x" })).toEqual({
      ok: false,
      error: null,
    });
    expect(opTypes()).toEqual([]);
  });
});

describe("useTasks — toevoegen (LST-0039)", () => {
  it("trimt, zet beide tijden op nu en de positie achteraan; task.create in de outbox", () => {
    T.addTask({ todoListId: "L1", name: "eerste" });
    const result = T.addTask({
      todoListId: "L1",
      name: "  Tandarts bellen ",
      description: "  ",
      plannedDate: "2026-12-08",
    });

    expect(result.ok).toBe(true);
    const added = T.tasks.value[1]!;
    expect(added).toMatchObject({
      name: "Tandarts bellen",
      description: null,
      plannedDate: "2026-12-08",
      position: 1,
      completedAt: null,
      completedOn: null,
      createdAt: LATE.toISOString(),
      updatedAt: LATE.toISOString(),
    });
    expect(result).toEqual({ ok: true, id: added.id });
    expect(loadTasks(USER)).toEqual(T.tasks.value);
    expect(opTypes()).toEqual(["task.create", "task.create"]);
    expect(mocks.markDirty).toHaveBeenCalledTimes(2);
  });

  it("weigert een ongeldige naam, beschrijving of datum zonder iets te versturen", () => {
    expect(T.addTask({ todoListId: "L1", name: " " })).toEqual({
      ok: false,
      error: TASK_NAME_REQUIRED,
    });
    expect(T.addTask({ todoListId: "L1", name: "x".repeat(161) })).toEqual({
      ok: false,
      error: TASK_NAME_TOO_LONG,
    });
    expect(
      T.addTask({ todoListId: "L1", name: "x", description: "y".repeat(2001) }),
    ).toEqual({
      ok: false,
      error: TASK_DESCRIPTION_TOO_LONG,
    });
    expect(
      T.addTask({ todoListId: "L1", name: "x", plannedDate: "8-12-2026" }).ok,
    ).toBe(false);
    // `position` is een Postgres `integer`.
    for (const position of [1.5, Number.NaN, 2 ** 31]) {
      expect(T.addTask({ todoListId: "L1", name: "x", position })).toEqual({
        ok: false,
        error: TASK_POSITION_INVALID,
      });
    }
    expect(T.tasks.value).toEqual([]);
    expect(opTypes()).toEqual([]);
  });
});

describe("useTasks — wijzigen, afvinken, verwijderen (LST-0039)", () => {
  let id: string;
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 11, 7, 9, 0));
    const result = T.addTask({ todoListId: "L1", name: "taak" });
    id = result.ok ? result.id : "";
    vi.setSystemTime(LATE);
  });

  it("updateTask zet updated_at op nu en stuurt task.update met de hele taak", () => {
    const result = T.updateTask(id, {
      name: " nieuw ",
      description: "regel",
      plannedDate: null,
    });

    expect(result).toEqual({ ok: true, id });
    expect(T.tasks.value[0]).toMatchObject({
      name: "nieuw",
      description: "regel",
      updatedAt: LATE.toISOString(),
    });
    expect(T.tasks.value[0]!.createdAt).not.toBe(LATE.toISOString());
    const last = loadTaskQueue(USER).at(-1)!;
    expect(last).toMatchObject({ type: "task.update", task: T.tasks.value[0] });
  });

  it("updateTask weigert een ongeldige naam en laat de taak staan", () => {
    expect(T.updateTask(id, { name: "" })).toEqual({
      ok: false,
      error: TASK_NAME_REQUIRED,
    });
    expect(T.tasks.value[0]!.name).toBe("taak");
    expect(opTypes()).toEqual(["task.create"]);
  });

  it("afvinken zet completed_at (ISO) en completed_on (lokale datum, niet UTC)", () => {
    T.setTaskCompleted(id, true);

    expect(T.tasks.value[0]).toMatchObject({
      completedAt: LATE.toISOString(),
      completedOn: "2026-12-07",
      updatedAt: LATE.toISOString(),
    });
  });

  it("uitvinken wist beide; toggleTask wisselt", () => {
    T.toggleTask(id);
    expect(T.tasks.value[0]!.completedOn).toBe("2026-12-07");
    vi.setSystemTime(new Date(2026, 11, 8, 8, 0));

    T.toggleTask(id);

    expect(T.tasks.value[0]).toMatchObject({
      completedAt: null,
      completedOn: null,
      updatedAt: new Date(2026, 11, 8, 8, 0).toISOString(),
    });
    expect(opTypes()).toEqual(["task.create", "task.update", "task.update"]);
  });

  it("opnieuw afvinken wat al af is doet niets", () => {
    T.setTaskCompleted(id, true);
    T.setTaskCompleted(id, true);
    expect(opTypes()).toEqual(["task.create", "task.update"]);
  });

  it("deleteTask haalt hem weg en stuurt task.delete", () => {
    T.deleteTask(id);
    expect(T.tasks.value).toEqual([]);
    expect(loadTaskQueue(USER).at(-1)).toMatchObject({
      type: "task.delete",
      taskId: id,
    });
    expect(loadTasks(USER)).toEqual([]);
  });
});

describe("useTasks — volgorde (LST-0039)", () => {
  beforeEach(() => {
    saveTasks(USER, [
      stored("A", { position: 0 }),
      stored("B", { position: 1 }),
      stored("U", { position: 0, plannedDate: "2026-12-09" }),
    ]);
    bind(USER);
  });

  it("zet de posities van precies deze taken op hun index en stuurt één task.reorder", () => {
    T.reorderTasks(["B", "A"]);

    const pos = Object.fromEntries(
      T.tasks.value.map((t) => [t.id, t.position]),
    );
    expect(pos).toEqual({ A: 1, B: 0, U: 0 });
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "task.reorder", todoListId: "L1", taskIds: ["B", "A"] },
    ]);
    // De volgorde is geen inhoudelijke wijziging: updated_at blijft.
    expect(
      T.tasks.value.every((t) => t.updatedAt === "2026-12-01T09:00:00.000Z"),
    ).toBe(true);
  });

  it("niets bij een onbekend id, een dubbel id of als er niets verandert", () => {
    T.reorderTasks(["A", "X"]);
    T.reorderTasks(["A", "A"]);
    T.reorderTasks(["A", "B"]);
    expect(opTypes()).toEqual([]);
  });
});

describe("useTasks — verplaatsen door slepen (LST-0043)", () => {
  beforeEach(() => {
    saveTasks(USER, [
      stored("D1", { position: 0, plannedDate: "2026-12-07" }),
      stored("D2", { position: 1, plannedDate: "2026-12-07" }),
      stored("U1", { position: 0 }),
      stored("U2", { position: 1, plannedDate: "2026-12-04" }),
      stored("X", { position: 5, plannedDate: "2026-12-08" }),
      stored("Done", {
        position: 2,
        plannedDate: "2026-12-07",
        completedAt: "2026-12-07T10:00:00.000Z",
        completedOn: "2026-12-07",
      }),
    ]);
    bind(USER);
  });
  const byId = (id: string): Task => T.tasks.value.find((t) => t.id === id)!;

  it("moveTask: andere datum, posities = de nieuwe volgorde; task.update en dan één task.reorder", () => {
    const result = T.moveTask("U1", "2026-12-07", ["D1", "U1", "D2"]);

    expect(result).toEqual({ ok: true, id: "U1" });
    expect(byId("U1")).toMatchObject({
      plannedDate: "2026-12-07",
      position: 1,
      updatedAt: LATE.toISOString(),
    });
    expect(byId("D2").position).toBe(2);
    expect(byId("D2").updatedAt).toBe("2026-12-01T09:00:00.000Z");
    expect(loadTaskQueue(USER)).toMatchObject([
      {
        type: "task.update",
        task: { id: "U1", plannedDate: "2026-12-07", position: 1 },
      },
      { type: "task.reorder", todoListId: "L1", taskIds: ["D1", "U1", "D2"] },
    ]);
  });

  it("moveTask naar Niet ingepland (null); achteraan zonder dat de rest verschuift: alleen task.update", () => {
    T.moveTask("D1", null, ["U1", "U2", "D1"]);

    expect(byId("D1")).toMatchObject({ plannedDate: null, position: 2 });
    expect(opTypes()).toEqual(["task.update"]);
  });

  it("een doorgerolde taak op de getoonde dag krijgt die datum", () => {
    T.moveTask("U2", "2026-12-07", ["D1", "D2", "U2"]);
    expect(byId("U2").plannedDate).toBe("2026-12-07");
  });

  it("moveTask weigert een afgeronde taak, een ongeldige datum of een volgorde zonder de taak", () => {
    expect(T.moveTask("Done", null, ["U1", "Done"]).ok).toBe(false);
    expect(T.moveTask("U1", "07-12-2026", ["D1", "U1"]).ok).toBe(false);
    expect(T.moveTask("U1", "2026-12-07", ["D1", "D2"]).ok).toBe(false);
    expect(T.moveTask("U1", "2026-12-07", ["D1", "U1", "U1"]).ok).toBe(false);
    expect(opTypes()).toEqual([]);
  });

  it("moveTaskToDate: datum ±1 dag, achteraan in de lijst, één task.update", () => {
    const result = T.moveTaskToDate("D1", "2026-12-08");

    expect(result).toEqual({ ok: true, id: "D1" });
    expect(byId("D1")).toMatchObject({
      plannedDate: "2026-12-08",
      position: 6,
    });
    expect(
      tasksForDay(T.tasks.value, "L1", "2026-12-08", "2026-12-07").map(
        (t) => t.id,
      ),
    ).toEqual(["X", "D1"]);
    expect(opTypes()).toEqual(["task.update"]);
  });

  it("moveTaskToDate weigert een afgeronde taak of een ongeldige datum, en doet niets bij dezelfde datum", () => {
    expect(T.moveTaskToDate("Done", "2026-12-08").ok).toBe(false);
    expect(T.moveTaskToDate("D1", "morgen").ok).toBe(false);
    expect(T.moveTaskToDate("D1", "2026-12-07")).toEqual({
      ok: true,
      id: "D1",
    });
    expect(opTypes()).toEqual([]);
  });
});

describe("useTasks — takenlijsten (LST-0050)", () => {
  it("een taak zonder (bekende) takenlijst wordt geweigerd, zonder iets te versturen", () => {
    // "elders-verwijderd": een lijst die dit apparaat niet (meer) kent.
    for (const todoListId of ["", "  ", undefined, "elders-verwijderd"]) {
      expect(
        T.addTask({ todoListId: todoListId as string, name: "x" }),
      ).toEqual({ ok: false, error: TASK_LIST_REQUIRED });
    }
    expect(T.tasks.value).toEqual([]);
    expect(opTypes()).toEqual([]);
  });

  it("de positie is per lijst: achteraan in de eigen lijst", () => {
    saveTasks(USER, [
      stored("A", { position: 5 }),
      stored("B", { todoListId: "L2", position: 0 }),
    ]);
    bind(USER);

    T.addTask({ todoListId: "L2", name: "in L2" });
    T.addTask({ todoListId: "L3", name: "in L3" });

    const byName = Object.fromEntries(
      T.tasks.value.map((t) => [t.name, [t.todoListId, t.position]]),
    );
    expect(byName["in L2"]).toEqual(["L2", 1]);
    expect(byName["in L3"]).toEqual(["L3", 0]);
    expect(loadTaskQueue(USER)[0]).toMatchObject({
      type: "task.create",
      task: { todoListId: "L2" },
    });
  });

  it("verhuizen naar een andere lijst: achteraan daar, met behoud van de datum, als task.update", () => {
    saveTasks(USER, [
      stored("A", { position: 0, plannedDate: "2026-12-09" }),
      stored("B", { todoListId: "L2", position: 3 }),
    ]);
    bind(USER);

    expect(T.updateTask("A", { todoListId: "L2" })).toEqual({
      ok: true,
      id: "A",
    });

    expect(T.tasks.value.find((t) => t.id === "A")).toMatchObject({
      todoListId: "L2",
      position: 4,
      plannedDate: "2026-12-09",
      updatedAt: LATE.toISOString(),
    });
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "task.update", task: { id: "A", todoListId: "L2", position: 4 } },
    ]);
  });

  it("verhuizen naar dezelfde lijst verandert de positie niet", () => {
    saveTasks(USER, [
      stored("A", { position: 2 }),
      stored("B", { position: 7 }),
    ]);
    bind(USER);
    T.updateTask("A", { todoListId: "L1" });
    expect(T.tasks.value.find((t) => t.id === "A")!.position).toBe(2);
  });

  it("verhuizen naar een lege of onbekende lijst wordt geweigerd", () => {
    saveTasks(USER, [stored("A")]);
    bind(USER);
    for (const todoListId of [" ", "elders-verwijderd"]) {
      expect(T.updateTask("A", { todoListId })).toEqual({
        ok: false,
        error: TASK_LIST_REQUIRED,
      });
    }
    expect(opTypes()).toEqual([]);
  });

  it("een herschikking over twee lijsten heen wordt geweigerd", () => {
    saveTasks(USER, [stored("A"), stored("B", { todoListId: "L2" })]);
    bind(USER);
    T.reorderTasks(["B", "A"]);
    expect(opTypes()).toEqual([]);
  });

  it("removeTasksOfList haalt de taken van één lijst overal weg en geeft hun ids", async () => {
    saveTasks(USER, [stored("A"), stored("B", { todoListId: "L2" })]);
    bind(USER);
    mocks.supabase = {};
    mocks.pullTasksForDay.mockResolvedValue({
      data: [
        stored("OLD", {
          completedAt: "2026-01-05T10:00:00.000Z",
          completedOn: "2026-01-05",
        }),
      ],
      error: null,
      missingTable: false,
    });
    await T.loadTasksForDay("2026-01-05");

    expect(T.removeTasksOfList("L1").sort()).toEqual(["A", "OLD"]);

    expect(T.tasks.value.map((t) => t.id)).toEqual(["B"]);
    expect(loadTasks(USER)!.map((t) => t.id)).toEqual(["B"]);
    expect(T.olderDays.value["2026-01-05"]).toEqual([]);
    // Geen operaties: de server verwijdert de taken met de lijst mee.
    expect(opTypes()).toEqual([]);
  });
});

describe("useTasks — pull (LST-0039, §7.4)", () => {
  type Result = { data: Task[]; error: string | null; missingTable: boolean };
  const server = (data: Task[]): Result => ({
    data,
    error: null,
    missingTable: false,
  });

  beforeEach(() => {
    mocks.supabase = {};
  });

  it("vervangt state en cache, met de lokale datum als 'vandaag'", async () => {
    mocks.pullTasksFromServer.mockResolvedValue(server([stored("S")]));

    await expect(taskPull()()).resolves.toBeNull();

    expect(mocks.pullTasksFromServer).toHaveBeenCalledWith(
      USER,
      mocks.supabase,
      "2026-12-07",
    );
    expect(T.tasks.value.map((t) => t.id)).toEqual(["S"]);
    expect(loadTasks(USER)).toEqual(T.tasks.value);
  });

  it("lastPull: de taken van vóór en ná de pull; uitloggen wist hem (LST-0087)", async () => {
    saveTasks(USER, [stored("L")]);
    bind(USER);
    expect(T.lastPull.value).toBeNull();
    mocks.pullTasksFromServer.mockResolvedValue(server([stored("S")]));

    await taskPull()();

    const ids = (list?: readonly Task[]) => list?.map((t) => t.id);
    expect(ids(T.lastPull.value?.before)).toEqual(["L"]);
    expect(ids(T.lastPull.value?.after)).toEqual(["S"]);

    bind(null);
    expect(T.lastPull.value).toBeNull();
  });

  it("lastPull: een eigen wijziging staat al in 'vóór' (LST-0087)", async () => {
    T.addTask({ todoListId: "L1", name: "van hier" });
    saveTaskQueue(USER, []); // verstuurd
    const own = T.tasks.value[0]!;
    const back = { ...own, updatedAt: "2026-12-08T08:00:00.000Z" };
    mocks.pullTasksFromServer.mockResolvedValue(server([back]));

    await taskPull()();

    expect(T.lastPull.value?.before.map((t) => t.id)).toEqual([own.id]);
    expect(T.lastPull.value?.after.map((t) => t.id)).toEqual([own.id]);
  });

  it("niet pullen zolang de taakwachtrij niet leeg is", async () => {
    T.addTask({ todoListId: "L1", name: "lokaal" });

    await taskPull()();

    expect(mocks.pullTasksFromServer).not.toHaveBeenCalled();
  });

  it("een wijziging tijdens de pull wint: het antwoord wordt weggegooid", async () => {
    let respond!: (r: Result) => void;
    mocks.pullTasksFromServer.mockReturnValue(
      new Promise<Result>((resolve) => (respond = resolve)),
    );
    const pending = taskPull()();
    T.addTask({ todoListId: "L1", name: "tijdens de pull" });
    saveTaskQueue(USER, []); // al verstuurd vóór het antwoord

    respond(server([]));
    await pending;

    expect(T.tasks.value.map((t) => t.name)).toEqual(["tijdens de pull"]);
    expect(T.lastPull.value).toBeNull();
  });

  it("zonder tasks-tabel: stil overslaan, geen fout, lokale state blijft", async () => {
    saveTasks(USER, [stored("L")]);
    bind(USER);
    mocks.pullTasksFromServer.mockResolvedValue({
      data: [],
      error: null,
      missingTable: true,
    });

    await expect(taskPull()()).resolves.toBeNull();
    expect(T.tasks.value.map((t) => t.id)).toEqual(["L"]);
  });

  it("een echte fout gaat terug naar useSync (de pill wordt rood)", async () => {
    mocks.pullTasksFromServer.mockResolvedValue({
      data: [],
      error: NETWORK_ERROR,
      missingTable: false,
    });

    await expect(taskPull()()).resolves.toBe(NETWORK_ERROR);
    expect(T.lastPull.value).toBeNull();
  });

  it("alleen geparkeerd: de server komt binnen, de geparkeerde taak blijft lokaal (LST-0059)", async () => {
    T.addTask({ todoListId: "L1", name: "lokaal" });
    parkTaskQueue();
    mocks.pullTasksFromServer.mockResolvedValue(server([stored("S")]));

    await expect(taskPull()()).resolves.toBeNull();

    expect(T.tasks.value.map((t) => t.name).sort()).toEqual(["S", "lokaal"]);
    expect(loadTasks(USER)).toEqual(T.tasks.value);
    expect(opTypes()).toEqual(["task.create"]); // blijft bewaard
  });

  it("taken van een lokaal verwijderde takenlijst (geparkeerd) komen niet terug (LST-0059)", async () => {
    knownLists("L1", "L3");
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "todo_list.delete", todoListId: "L2" }),
    ]);
    parkTaskQueue();
    mocks.pullTasksFromServer.mockResolvedValue(
      server([stored("R", { todoListId: "L2" }), stored("S")]),
    );

    await taskPull()();

    expect(T.tasks.value.map((t) => t.id)).toEqual(["S"]);
  });
});

describe("useTasks — zijn de taken ooit opgehaald? (LST-0077)", () => {
  type Result = { data: Task[]; error: string | null; missingTable: boolean };
  const answer = (patch: Partial<Result> = {}): Result => ({
    data: [],
    error: null,
    missingTable: false,
    ...patch,
  });
  const pullWith = (patch: Partial<Result> = {}) => {
    mocks.pullTasksFromServer.mockResolvedValue(answer(patch));
    return taskPull()();
  };
  /** Een pull waarvan de spec zelf bepaalt wanneer het antwoord komt. */
  const pendingPull = () => {
    let respond!: (r: Result) => void;
    mocks.pullTasksFromServer.mockReturnValueOnce(
      new Promise<Result>((resolve) => (respond = resolve)),
    );
    const pull = taskPull()();
    return async (patch: Partial<Result> = {}) => {
      respond(answer(patch));
      await pull;
    };
  };
  const restart = (): void => {
    bind(null);
    bind(USER);
  };
  /** Een volle opslag voor precies deze key. */
  const failWritesTo = (failing: string) => {
    const setItem = Storage.prototype.setItem;
    return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key,
      value,
    ) {
      if (key === failing) throw new DOMException("vol", "QuotaExceededError");
      setItem.call(this, key, value);
    });
  };
  const names = () => T.tasks.value.map((t) => t.name);

  beforeEach(() => {
    mocks.supabase = {};
  });
  afterEach(() => vi.restoreAllMocks());

  it("nog nooit opgehaald: onbekend; zonder gebruiker ook", () => {
    expect(T.tasksKnown.value).toBe(false);
    bind(null);
    expect(T.tasksKnown.value).toBe(false);
  });

  it("opgehaald en leeg: bekend, ook na een herstart zonder verbinding", async () => {
    await pullWith();
    expect(T.tasks.value).toEqual([]);
    expect(T.tasksKnown.value).toBe(true);

    restart();
    expect(T.tasksKnown.value).toBe(true);
  });

  it.each([
    ["met taken", [stored("L")]],
    ["zonder taken", []],
  ])("een cache van vóór deze versie telt als bekend: %s", (_, cache) => {
    saveTasks(USER, cache);
    restart();
    expect(T.tasksKnown.value).toBe(true);
    expect(T.tasks.value).toEqual(cache);
  });

  it("de eerste keer ophalen mislukt (ook offline): blijft onbekend, tot het lukt", async () => {
    await pullWith({ error: NETWORK_ERROR });
    expect(T.tasksKnown.value).toBe(false);
    restart();
    expect(T.tasksKnown.value).toBe(false);

    await pullWith();
    expect(T.tasksKnown.value).toBe(true);
  });

  it("al bekend: een mislukte pull verandert dat niet", async () => {
    await pullWith();
    await pullWith({ error: NETWORK_ERROR });
    expect(T.tasksKnown.value).toBe(true);
  });

  it("zonder tasks-tabel zijn er geen taken: bekend", async () => {
    await pullWith({ missingTable: true });
    expect(T.tasksKnown.value).toBe(true);
  });

  it("een andere gebruiker op hetzelfde apparaat begint onbekend; de eerste blijft bekend", async () => {
    await pullWith();
    bind("user-b");
    expect(T.tasksKnown.value).toBe(false);
    bind(USER);
    expect(T.tasksKnown.value).toBe(true);
  });

  it("gewisseld tijdens de eerste pull: het antwoord van de vorige maakt de nieuwe niet bekend", async () => {
    const respond = pendingPull();
    bind("user-b");
    await respond({ data: [stored("van A")] });

    expect(T.tasksKnown.value).toBe(false);
    expect(T.tasks.value).toEqual([]);
    expect(loadTasks("user-b")).toBeNull();
  });

  it("eigen taken van vóór de eerste pull staan er, maar tellen niet als opgehaald, ook niet na een herstart", async () => {
    T.addTask({ todoListId: "L1", name: "van hier" });
    expect(T.tasksKnown.value).toBe(false);

    restart();
    expect(names()).toEqual(["van hier"]);
    expect(T.tasksKnown.value).toBe(false);

    await pullWith(); // de wachtrij is nog niet leeg: er wordt niet gepulld
    expect(T.tasksKnown.value).toBe(false);

    const own = T.tasks.value[0]!;
    saveTaskQueue(USER, []); // verstuurd
    await pullWith({ data: [own, stored("S")] });
    expect(T.tasksKnown.value).toBe(true);
    restart();
    expect(names().sort()).toEqual(["S", "van hier"]);
    expect(T.tasksKnown.value).toBe(true);
  });

  it("een weggegooid antwoord (hier iets gewijzigd) telt niet; de volgende pull wel", async () => {
    const respond = pendingPull();
    T.addTask({ todoListId: "L1", name: "tijdens de pull" });
    saveTaskQueue(USER, []);
    await respond();
    expect(T.tasksKnown.value).toBe(false);
    restart();
    expect(T.tasksKnown.value).toBe(false);

    await pullWith({ data: T.tasks.value });
    expect(T.tasksKnown.value).toBe(true);
  });

  it("'onvolledig' staat er vóór de cache, en gaat pas weg na de opgehaalde cache", async () => {
    const order: string[] = [];
    const { setItem, removeItem } = Storage.prototype;
    const mine = [tasksKey(USER), tasksPartialKey(USER)];
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key,
      value,
    ) {
      if (mine.includes(key)) order.push(`set ${key}`);
      setItem.call(this, key, value);
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (
      this: Storage,
      key,
    ) {
      if (mine.includes(key)) order.push(`remove ${key}`);
      removeItem.call(this, key);
    });

    T.addTask({ todoListId: "L1", name: "van hier" });
    saveTaskQueue(USER, []);
    await pullWith();

    expect(order).toEqual([
      `set ${tasksPartialKey(USER)}`,
      `set ${tasksKey(USER)}`,
      `set ${tasksKey(USER)}`,
      `remove ${tasksPartialKey(USER)}`,
    ]);
  });

  it("volle opslag bij 'onvolledig': dan ook geen cache die als opgehaald telt", () => {
    failWritesTo(tasksPartialKey(USER));
    // De taak staat al in de wachtrij; alleen de kopie ontbreekt (LST-0071).
    expect(() => T.addTask({ todoListId: "L1", name: "x" })).not.toThrow();
    vi.restoreAllMocks();

    expect(loadTasks(USER)).toBeNull();
    restart();
    expect(names()).toEqual(["x"]);
    expect(T.tasksKnown.value).toBe(false);
  });

  it("volle opslag bij de opgehaalde cache: de oude, onvolledige cache telt na een herstart niet als opgehaald", async () => {
    T.addTask({ todoListId: "L1", name: "van hier" });
    saveTaskQueue(USER, []);
    failWritesTo(tasksKey(USER));
    await expect(pullWith({ data: [stored("S")] })).rejects.toThrow();
    vi.restoreAllMocks();

    restart();
    expect(names()).toEqual(["van hier"]);
    expect(T.tasksKnown.value).toBe(false);
  });
});

describe("useTasks — oudere dagen laden (online, buiten het venster)", () => {
  const OLD = "2026-08-01";
  const oldTask = stored("O", {
    completedAt: "2026-08-01T10:00:00.000Z",
    completedOn: OLD,
  });

  beforeEach(() => {
    mocks.supabase = {};
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  it("een dag binnen het venster staat al op het apparaat: geen request", async () => {
    await expect(T.loadTasksForDay("2026-09-08")).resolves.toEqual({
      ok: true,
    });
    expect(mocks.pullTasksForDay).not.toHaveBeenCalled();
  });

  it("een oudere dag komt in olderDays, niet in de cache, en een pull laat hem staan", async () => {
    mocks.pullTasksForDay.mockResolvedValue({
      data: [oldTask],
      error: null,
      missingTable: false,
    });

    await expect(T.loadTasksForDay(OLD)).resolves.toEqual({ ok: true });
    expect(T.olderDays.value[OLD]).toEqual([oldTask]);
    expect(T.tasks.value).toEqual([]);
    expect(loadTasks(USER) ?? []).toEqual([]);

    mocks.pullTasksFromServer.mockResolvedValue({
      data: [stored("S")],
      error: null,
      missingTable: false,
    });
    await taskPull()();
    expect(T.olderDays.value[OLD]).toEqual([oldTask]);
  });

  it("offline: een leesbare fout, zonder request", async () => {
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: false,
    });

    await expect(T.loadTasksForDay(OLD)).resolves.toEqual({
      ok: false,
      error: NETWORK_ERROR,
    });
    expect(mocks.pullTasksForDay).not.toHaveBeenCalled();
  });

  it("uitvinken van een oude taak zet hem in de cache (open taken staan altijd op het apparaat)", async () => {
    mocks.pullTasksForDay.mockResolvedValue({
      data: [oldTask],
      error: null,
      missingTable: false,
    });
    await T.loadTasksForDay(OLD);

    T.setTaskCompleted("O", false);

    expect(T.olderDays.value[OLD]).toEqual([]);
    expect(T.tasks.value.map((t) => t.id)).toEqual(["O"]);
    expect(loadTasks(USER)!.map((t) => t.id)).toEqual(["O"]);
    expect(opTypes()).toEqual(["task.update"]);
  });

  it("verwijderen van een oude taak haalt hem uit olderDays", async () => {
    mocks.pullTasksForDay.mockResolvedValue({
      data: [oldTask],
      error: null,
      missingTable: false,
    });
    await T.loadTasksForDay(OLD);

    T.deleteTask("O");

    expect(T.olderDays.value[OLD]).toEqual([]);
    expect(opTypes()).toEqual(["task.delete"]);
  });

  it("het antwoord gaat niet over wachtende lokale wijzigingen heen", async () => {
    const edited = stored("E", {
      completedAt: "2026-08-01T11:00:00.000Z",
      completedOn: OLD,
    });
    const deleted = stored("D", {
      completedAt: "2026-08-01T12:00:00.000Z",
      completedOn: OLD,
    });
    const day = {
      data: [oldTask, edited, deleted],
      error: null,
      missingTable: false,
    };
    mocks.pullTasksForDay.mockResolvedValue(day);
    await T.loadTasksForDay(OLD);

    T.updateTask("E", { name: "lokaal bewerkt" });
    T.deleteTask("D");
    T.setTaskCompleted("O", false); // uitgevinkt: naar de cache
    // De server kent die drie wijzigingen nog niet.
    await T.loadTasksForDay(OLD);

    expect(T.olderDays.value[OLD]!.map((t) => [t.id, t.name])).toEqual([
      ["E", "lokaal bewerkt"],
    ]);
    expect(T.tasks.value.map((t) => t.id)).toEqual(["O"]);
  });

  it("wisselen van gebruiker wist olderDays", async () => {
    mocks.pullTasksForDay.mockResolvedValue({
      data: [oldTask],
      error: null,
      missingTable: false,
    });
    await T.loadTasksForDay(OLD);

    bind("user-b");

    expect(T.olderDays.value).toEqual({});
  });
});

describe("useTasks — een al opgeslagen wachtrij blijft intact", () => {
  it("nieuwe operaties komen achteraan (FIFO)", () => {
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "task.delete", taskId: "Z" }),
    ]);
    T.addTask({ todoListId: "L1", name: "nieuw" });
    expect(opTypes()).toEqual(["task.delete", "task.create"]);
  });
});

describe("useTasks + selectors — de afgeleide rollover (LST-0040)", () => {
  const DAY = (day: number, hour = 9): Date => new Date(2026, 11, day, hour, 0);
  const today = (): string => localDateString();
  const opCount = (): number => loadTaskQueue(USER).length;

  it("een rollover schrijft niets: de echte middernachtklok draait, de outbox en cache blijven gelijk", () => {
    vi.useFakeTimers(); // ook de timers: de klok moet echt aflopen
    vi.setSystemTime(DAY(7, 23));
    T.addTask({ todoListId: "L1", name: "te laat", plannedDate: "2026-12-07" });
    const { today: clock, startClock } = useToday();
    const stop = startClock();
    expect(unassignedTasks(T.tasks.value, "L1", clock.value)).toEqual([]);
    const queueBefore = JSON.stringify(loadTaskQueue(USER));
    const cacheBefore = JSON.stringify(loadTasks(USER));
    mocks.markDirty.mockClear();

    vi.advanceTimersByTime(60 * 60 * 1000); // over de middernacht heen
    expect(clock.value).toBe("2026-12-08");
    expect(unassignedTasks(T.tasks.value, "L1", clock.value)).toHaveLength(1);
    vi.advanceTimersByTime(12 * 24 * 60 * 60 * 1000); // en nog twaalf dagen
    stop();

    expect(clock.value).toBe("2026-12-20");
    expect(unassignedTasks(T.tasks.value, "L1", clock.value)).toHaveLength(1);
    expect(JSON.stringify(loadTaskQueue(USER))).toBe(queueBefore);
    expect(JSON.stringify(loadTasks(USER))).toBe(cacheBefore);
    expect(mocks.markDirty).not.toHaveBeenCalled();
    expect(T.tasks.value[0]!.plannedDate).toBe("2026-12-07"); // oude datum blijft
  });

  it("afgevinkt op een andere dag dan gepland: de taak staat op de afrondingsdag", () => {
    vi.setSystemTime(DAY(7));
    const added = T.addTask({
      todoListId: "L1",
      name: "maandag",
      plannedDate: "2026-12-07",
    });
    const id = added.ok ? added.id : "";
    vi.setSystemTime(DAY(9));
    T.setTaskCompleted(id, true);

    expect(
      tasksForDay(T.tasks.value, "L1", "2026-12-09").map((t) => t.id),
    ).toEqual([id]);
    expect(tasksForDay(T.tasks.value, "L1", "2026-12-07")).toEqual([]);
    expect(unassignedTasks(T.tasks.value, "L1", today())).toEqual([]);
  });

  it("uitvinken van een taak van een verleden dag: hij landt in Niet ingepland, zonder extra bewerking", () => {
    vi.setSystemTime(DAY(3));
    const added = T.addTask({
      todoListId: "L1",
      name: "klaar",
      plannedDate: "2026-12-03",
    });
    const id = added.ok ? added.id : "";
    T.setTaskCompleted(id, true);
    vi.setSystemTime(DAY(7));
    expect(unassignedTasks(T.tasks.value, "L1", today())).toEqual([]);
    expect(
      tasksForDay(T.tasks.value, "L1", "2026-12-03", today()).map((t) => t.id),
    ).toEqual([id]);

    T.setTaskCompleted(id, false);

    expect(
      unassignedTasks(T.tasks.value, "L1", today()).map((t) => t.id),
    ).toEqual([id]);
    // Een verleden dag toont alleen wat toen is afgerond: geen dubbele weergave.
    expect(tasksForDay(T.tasks.value, "L1", "2026-12-03", today())).toEqual([]);
    // Alleen de uitvink-bewerking zelf (create, afvinken, uitvinken):
    expect(opCount()).toBe(3);
    expect(T.tasks.value[0]).toMatchObject({
      completedAt: null,
      completedOn: null,
      plannedDate: "2026-12-03",
    });
  });
});

describe("useTasks — eerst de wachtrij, dan de rest (LST-0058)", () => {
  beforeEach(() => {
    saveTasks(USER, [
      stored("A", { position: 0 }),
      stored("B", { position: 1 }),
      stored("U", { position: 0, plannedDate: "2026-12-09" }),
    ]);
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
    ["addTask", () => T.addTask({ todoListId: "L1", name: "Nieuw" })],
    ["updateTask", () => T.updateTask("A", { name: "Anders" })],
    ["toggleTask", () => T.toggleTask("A")],
    ["deleteTask", () => T.deleteTask("A")],
    ["reorderTasks", () => T.reorderTasks(["B", "A"])],
    ["moveTask", () => T.moveTask("U", null, ["U", "A", "B"])],
    ["moveTaskToDate", () => T.moveTaskToDate("A", "2026-12-09")],
  ])("%s: lukt de wachtrij niet, dan verandert er niets", (_, act) => {
    const snapshot = () =>
      JSON.stringify([T.tasks.value, loadTasks(USER), loadTaskQueue(USER)]);
    const before = snapshot();
    failQueueWrites();

    expect(act).toThrow();

    expect(snapshot()).toBe(before);
  });

  it("moveTask met verschuiving schrijft de wachtrij in één keer", () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");

    T.moveTask("U", null, ["U", "A", "B"]);

    const queueWrites = setItem.mock.calls.filter(
      ([key]) => key === `lijstjes:task-queue:${USER}`,
    );
    expect(queueWrites).toHaveLength(1);
    expect(opTypes()).toEqual(["task.update", "task.reorder"]);
  });
});
