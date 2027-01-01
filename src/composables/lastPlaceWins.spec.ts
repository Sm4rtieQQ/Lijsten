import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("../lib/supabase", () => ({
  get supabase() {
    return mocks.client;
  },
  isSupabaseConfigured: true,
}));
// Eén instantie: het slot over tabbladen heen staat in useSync.multitab.spec.ts.
vi.mock("../lib/flushLock", () => ({
  withFlushLock: (_userId: string, fn: () => Promise<unknown>) => fn(),
}));

import { SENT_PLACE } from "../lib/outbox";
import { loadTaskQueue } from "../lib/storage";
import { fakeSupabase } from "../lib/testing/fakeSupabase";
import { isParked } from "../types/sync";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, syncWithServer } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * De laatst gekozen plek van een taak wint, op de server en op het apparaat
 * (LST-0099, LST-0131, LST-0143). Echte sync en opslag, tegen een nep-Supabase.
 */
const USER = "00000000-0000-4000-8000-0000000000a9";
const DAY = "2027-01-04";
const OTHER_DAY = "2027-01-05";

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

let server: ReturnType<typeof fakeSupabase>;
/** De server weigert de nieuwe taak `a`. */
let refused = false;
/** Verzoeken komen aan, maar hun antwoord niet. */
let answerLost = false;
let listId = "";

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}
const add = (name: string, plannedDate: string = DAY): string =>
  ok(TASKS.addTask({ todoListId: listId, name, plannedDate }));

type Place = [name: unknown, day: unknown, position: unknown];
const onDevice = (): Place[] =>
  TASKS.tasks.value
    .map((t): Place => [t.name, t.plannedDate, t.position])
    .sort();
const onServer = (): Place[] =>
  server
    .rows("tasks")
    .map((row): Place => [row.name, row.planned_date, row.position])
    .sort();

async function restart(): Promise<void> {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

/** Alles verstuurd, en de gekozen plekken staan op de server en het apparaat. */
async function expectPlaces(chosen: Place[]): Promise<void> {
  expect(loadTaskQueue(USER)).toEqual([]);
  expect(onServer()).toEqual(chosen);
  expect(onDevice()).toEqual(chosen);
  await restart();
  expect(onDevice()).toEqual(chosen);
}

beforeEach(async () => {
  refused = false;
  answerLost = false;
  localStorage.clear();
  server = fakeSupabase({
    answerLost: () => answerLost,
    errorFor: ({ table, op, rows }) =>
      refused && table === "tasks" && op === "upsert" && rows[0]?.name === "a"
        ? { code: "42501", message: "geweigerd" }
        : null,
  });
  mocks.client = server.client;
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
  listId = ok(TODO.createTodoList("A"));
  await flushNow();
});

afterEach(() => {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
  vi.restoreAllMocks();
});

describe("offline gemaakt, herschikt en daarna verplaatst (LST-0099)", () => {
  let x = "";
  let y = "";

  it.each([
    ["de pijlen", (id: string) => TASKS.moveTaskToDate(id, OTHER_DAY)],
    ["slepen", (id: string) => TASKS.moveTask(id, OTHER_DAY, [x, y, id])],
  ])("met %s", async (_how, move) => {
    x = add("x", OTHER_DAY);
    y = add("y", OTHER_DAY);
    const b = add("b");
    await syncWithServer();
    const a = add("a");
    TASKS.reorderTasks([a, b]);
    move(a);
    const chosen = onDevice();
    await syncWithServer();
    await expectPlaces(chosen);
  });
});

describe("een volgorde die moest wachten (LST-0131)", () => {
  let a = "";
  let b = "";
  let c = "";

  /** `a` is geweigerd en geparkeerd; `b` en `c` staan op de server. */
  beforeEach(async () => {
    b = add("b");
    c = add("c");
    await syncWithServer();
    refused = true;
    a = add("a");
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(loadTaskQueue(USER).map(isParked)).toEqual([true]);
  });

  /** De taken die elke wachtende volgorde noemt. */
  const waitingOrders = (): string[][] =>
    loadTaskQueue(USER).flatMap((entry) =>
      entry.type === "task.reorder" ? [entry.taskIds] : [],
    );

  it.each(["geaccepteerd", "verwijderd"])(
    "de geweigerde taak wordt alsnog %s, na een herstart",
    async (end) => {
      TASKS.reorderTasks([a, b, c]);
      TASKS.moveTaskToDate(b, OTHER_DAY);
      await flushNow();
      expect(onServer()).toContainEqual(["b", OTHER_DAY, 3]);
      const waiting = onDevice();
      await restart();
      expect(onDevice()).toEqual(waiting);
      await syncWithServer(); // haalt op rond wat nog wacht
      expect(onDevice()).toEqual(waiting);

      if (end === "geaccepteerd") refused = false;
      else TASKS.deleteTask(a);
      const chosen = onDevice();
      await syncWithServer();
      await expectPlaces(chosen);
    },
  );

  it("alleen een oudere volgorde laat de plek los, een nieuwere niet", async () => {
    const x = add("x", OTHER_DAY);
    TASKS.reorderTasks([a, b, c]);
    TASKS.moveTask(b, OTHER_DAY, [b, x]);
    await flushNow();
    expect(waitingOrders()).toEqual([
      [a, SENT_PLACE, c],
      [b, x],
    ]);
    refused = false;
    const chosen = onDevice();
    await syncWithServer();
    await expectPlaces(chosen);
  });

  it("ook een nieuwe taak haalt de wachtende volgorde in", async () => {
    const d = add("d");
    TASKS.reorderTasks([d, a, b, c]);
    TASKS.moveTaskToDate(d, OTHER_DAY);
    await flushNow();
    expect(waitingOrders()).toEqual([[SENT_PLACE, a, b, c]]);
    refused = false;
    const chosen = onDevice();
    await syncWithServer();
    await expectPlaces(chosen);
  });

  it.each(["geaccepteerd", "verwijderd"])(
    "het antwoord op de nieuwe taak raakt kwijt en de geweigerde wordt %s (LST-0143)",
    async (end) => {
      const d = add("d");
      TASKS.reorderTasks([d, a, b, c]);
      TASKS.moveTaskToDate(d, OTHER_DAY);
      answerLost = true;
      await flushNow();
      answerLost = false;
      // Aangekomen, maar het apparaat weet dat niet: de create wacht nog.
      const sent = onDevice().find(([name]) => name === "d");
      expect(onServer()).toContainEqual(sent);
      expect(loadTaskQueue(USER).map((entry) => entry.type)).toEqual([
        "task.create",
        "task.reorder",
        "task.create",
      ]);

      if (end === "geaccepteerd") refused = false;
      else TASKS.deleteTask(a);
      const chosen = onDevice();
      await syncWithServer();
      await expectPlaces(chosen);
    },
  );

  it("kwijtgeraakt antwoord na een verhuizing naar een andere lijst (LST-0143)", async () => {
    const other = ok(TODO.createTodoList("B"));
    ok(TASKS.addTask({ todoListId: other, name: "e", plannedDate: DAY }));
    await syncWithServer();
    const d = add("d");
    TASKS.reorderTasks([d, a, b, c]);
    TASKS.updateTask(d, { todoListId: other });
    answerLost = true;
    await flushNow();
    answerLost = false;
    expect(waitingOrders()).toEqual([[SENT_PLACE, a, b, c]]);

    refused = false;
    const chosen = onDevice();
    expect(chosen).toContainEqual(["d", DAY, 1]); // achter `e`
    await syncWithServer();
    await expectPlaces(chosen);
    const row = server.rows("tasks").find(({ id }) => id === d);
    expect(row?.todo_list_id).toBe(other);
  });

  it("een nieuwere volgorde blijft de nieuwe taak noemen, ook na nog een poging (LST-0143)", async () => {
    const x = add("x", OTHER_DAY);
    await syncWithServer();
    const d = add("d");
    TASKS.reorderTasks([d, a, b, c]);
    TASKS.moveTask(d, OTHER_DAY, [x, d]);
    answerLost = true;
    for (const attempts of [1, 2]) {
      await flushNow(); // voegt de wachtrij elke keer opnieuw samen
      const created = loadTaskQueue(USER).find(
        (entry) => entry.type === "task.create" && entry.task.id === d,
      );
      expect(created?.attempts).toBe(attempts);
      expect(waitingOrders()).toEqual([
        [SENT_PLACE, a, b, c],
        [x, d],
      ]);
    }
    answerLost = false;
    refused = false;
    const chosen = onDevice();
    await syncWithServer();
    await expectPlaces(chosen);
  });

  it("een volle opslag: de plek gaat weg in dezelfde schrijfactie", async () => {
    TASKS.reorderTasks([a, b, c]);
    TASKS.moveTaskToDate(b, OTHER_DAY);
    const real = Storage.prototype.setItem;
    /** Per opgeslagen wachtrij: wacht `b` nog, en noemt de volgorde `b` nog? */
    const writes: [waits: boolean, named: boolean][] = [];
    const spy = vi.spyOn(Storage.prototype, "setItem");
    spy.mockImplementation(function (this: Storage, key, value) {
      if (/:(data|tasks|todo-lists):/.test(key))
        throw new DOMException("vol", "QuotaExceededError");
      real.call(this, key, value);
      if (key.includes(":task-queue:"))
        writes.push([
          loadTaskQueue(USER).some((e) => e.type === "task.update"),
          waitingOrders().flat().includes(b),
        ]);
    });
    // Zo staat de verplaatsing alleen in de wachtrij, niet in de kopie.
    TASKS.updateTask(b, { name: "b2" });
    await flushNow();
    spy.mockRestore();
    expect(writes.at(-1)).toEqual([false, false]);
    expect(writes.every(([waits, named]) => waits === named)).toBe(true);

    await restart();
    refused = false;
    await syncWithServer();
    expect(loadTaskQueue(USER)).toEqual([]);
    expect(onServer()).toContainEqual(["b2", OTHER_DAY, 3]);
    expect(onDevice()).toEqual(onServer());
  });
});
