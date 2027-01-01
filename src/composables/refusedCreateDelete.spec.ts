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

import {
  loadQueue,
  loadTaskQueue,
  queueKey,
  taskQueueKey,
} from "../lib/storage";
import { fakeSupabase } from "../lib/testing/fakeSupabase";
import { isParked } from "../types/sync";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, syncWithServer, useSync } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * De server weigert een nieuwe taak of een nieuw item blijvend, en op het
 * apparaat is het al weg (LST-0106, LST-0129). Dan hoort er niets in de
 * wachtrij achter te blijven. Echte sync en opslag, tegen een nep-Supabase.
 */
const USER = "00000000-0000-4000-8000-0000000000f6";

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

let refused = false;
let answerLost = false;
/** Wordt één keer aangeroepen terwijl een create onderweg is. */
let duringCreate: (() => void) | null = null;
let server: ReturnType<typeof fakeSupabase>;
let copiesFull = false;
/** Zoveel tekens passen er in de opslag (keys en waarden samen). */
let limit = Infinity;

const used = (): number =>
  Object.entries({ ...localStorage }).reduce(
    (sum, [key, value]) => sum + key.length + String(value).length,
    0,
  );

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}

beforeEach(async () => {
  refused = answerLost = copiesFull = false;
  limit = Infinity;
  duringCreate = null;
  localStorage.clear();
  const realSetItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    const old = this.getItem(key);
    const others = used() - (old === null ? 0 : key.length + old.length);
    if (
      (copiesFull && /:(data|tasks|todo-lists):/.test(key)) ||
      others + key.length + value.length > limit
    )
      throw new DOMException("vol", "QuotaExceededError");
    realSetItem.call(this, key, value);
  });
  server = fakeSupabase({
    answerLost: () => answerLost,
    errorFor: ({ table, op }) => {
      if (op !== "upsert" || !["tasks", "list_items"].includes(table))
        return null;
      const run = duringCreate;
      duringCreate = null;
      run?.();
      return refused ? { code: "42501", message: "geweigerd" } : null;
    },
  });
  mocks.client = server.client;
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
  await syncWithServer();
});

afterEach(() => {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
  vi.restoreAllMocks();
});

const WAYS = ["zelf verwijderd", "verhuisd, die lijst verwijderd"] as const;

/** Lijsten A en B op de server, en een nieuwe taak in A die nog weg moet. */
async function setUp(way: (typeof WAYS)[number]) {
  const a = ok(TODO.createTodoList("A"));
  const b = ok(TODO.createTodoList("B"));
  await flushNow();
  const id = ok(TASKS.addTask({ todoListId: a, name: "T" }));
  const remove = (): void => {
    if (way === "zelf verwijderd") return TASKS.deleteTask(id);
    TASKS.updateTask(id, { todoListId: b });
    TODO.deleteTodoList(b);
  };
  return { id, remove };
}

describe.each(WAYS)("een geweigerde nieuwe taak, %s (LST-0106)", (way) => {
  it.each([1, 2, 3])("tijdens poging %i", async (attempt) => {
    const { remove } = await setUp(way);
    refused = true;
    for (let i = 1; i < attempt; i += 1) await syncWithServer();
    duringCreate = remove;
    for (let i = 0; i < 4; i += 1) await syncWithServer();
    expect(loadTaskQueue(USER)).toEqual([]);
    expect(useSync().status.value).toBe("synced");
    expect(TASKS.tasks.value).toEqual([]);
  });

  it("al geparkeerd", async () => {
    const { remove } = await setUp(way);
    refused = true;
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(loadTaskQueue(USER)).toMatchObject([
      { parkedAt: expect.any(String) },
    ]);
    remove();
    await syncWithServer();
    expect(loadTaskQueue(USER)).toEqual([]);
    expect(useSync().status.value).toBe("synced");
  });

  it("een eerdere poging kwam wel aan: de taak gaat ook van de server", async () => {
    const { remove } = await setUp(way);
    answerLost = true;
    await flushNow();
    answerLost = false;
    expect(server.rows("tasks")).toHaveLength(1);
    refused = true;
    duringCreate = remove;
    for (let i = 0; i < 4; i += 1) await syncWithServer();
    expect(loadTaskQueue(USER)).toEqual([]);
    expect(server.rows("tasks")).toEqual([]);
    expect(TASKS.tasks.value).toEqual([]);
  });
});

describe("een geweigerd nieuw item, verwijderd (LST-0129)", () => {
  it.each([0, 1, 2, 3])("na %i weigeringen", async (before) => {
    LISTS.createNewList("L");
    await flushNow();
    LISTS.addItem(LISTS.lists.value[0]!.id, "x");
    const item = LISTS.lists.value[0]!.items[0]!;
    refused = true;
    for (let i = 0; i < before; i += 1) await syncWithServer();
    if (before === 3) LISTS.deleteItem(item.id);
    else duringCreate = () => LISTS.deleteItem(item.id);
    for (let i = 0; i < 2; i += 1) await syncWithServer();
    expect(loadQueue(USER)).toEqual([]);
    expect(useSync().status.value).toBe("synced");
    expect(LISTS.lists.value[0]!.items).toEqual([]);
  });
});

/** Twee nieuwe rijen die de server niet kent, en hoe je ze verwijdert. */
const KINDS = {
  items: {
    table: "list_items",
    key: queueKey(USER),
    load: () => loadQueue(USER),
    shown: () => LISTS.lists.value[0]!.items,
    parent: () => LISTS.createNewList("L"),
    add: () => {
      const listId = LISTS.lists.value[0]!.id;
      LISTS.addItem(listId, "x");
      LISTS.addItem(listId, "y");
    },
    remove: (id: string) => LISTS.deleteItem(id),
  },
  taken: {
    table: "tasks",
    key: taskQueueKey(USER),
    load: () => loadTaskQueue(USER),
    shown: () => TASKS.tasks.value,
    parent: () => ok(TODO.createTodoList("A")),
    add: () => {
      const todoListId = TODO.todoLists.value[0]!.id;
      ok(TASKS.addTask({ todoListId, name: "x" }));
      ok(TASKS.addTask({ todoListId, name: "y" }));
    },
    remove: (id: string) => TASKS.deleteTask(id),
  },
};

describe.each(Object.entries(KINDS))("geweigerde nieuwe %s", (_kind, ops) => {
  const restart = async (): Promise<void> => {
    LISTS.reset({ keepStoredData: true });
    bindSyncUser(null);
    bindSyncUser(USER);
    await LISTS.hydrate(USER);
  };
  const ids = () => ops.shown().map(({ id }) => id);
  const deletes = () =>
    server.requests.filter(
      ({ table, op }) => table === ops.table && op === "delete",
    );
  const expectClean = (): void => {
    expect(ops.load()).toEqual([]);
    expect(ops.shown()).toEqual([]);
    expect(useSync().status.value).toBe("synced");
  };

  beforeEach(async () => {
    ops.parent();
    await flushNow();
    refused = true;
  });

  it.each([1, 2])("%i verwijderd: één delete zonder rijen", async (count) => {
    ops.add();
    // Samen één poging, daarna een voor een tot ze allebei geparkeerd zijn.
    for (let i = 0; i < 8; i += 1) await syncWithServer();
    expect(ops.load().every(isParked)).toBe(true);
    const gone = ids().slice(0, count);
    gone.forEach(ops.remove);
    await syncWithServer();
    expect(deletes()).toHaveLength(1);
    expect(deletes()[0]!.filters[0]).toEqual(
      count === 1 ? ["id", "eq", gone[0]] : ["id", "in", gone],
    );
    expect(ops.load()).toHaveLength(2 - count);
    if (count === 2) expectClean();
  });

  it("de app ging dicht tijdens de create", async () => {
    ops.add();
    let stored = "";
    duringCreate = () => (stored = localStorage.getItem(ops.key)!);
    await flushNow();
    localStorage.setItem(ops.key, stored);
    await restart();
    ids().forEach(ops.remove);
    await restart();
    await syncWithServer();
    expectClean();
  });

  it("een oude wachtrij zonder de nieuwere velden", async () => {
    ops.add();
    await syncWithServer();
    ids().forEach(ops.remove);
    const old = ops.load().map((entry) => ({
      ...entry,
      rejections: undefined,
      lastCode: undefined,
      parkedAt: undefined,
    }));
    localStorage.setItem(ops.key, JSON.stringify(old));
    await restart();
    await syncWithServer();
    expectClean();
  });

  it.each([1, 3])("met een volle opslag, na %i weigeringen", async (tries) => {
    copiesFull = true;
    ops.add();
    limit = used();
    for (let i = 0; i < tries; i += 1) await syncWithServer();
    limit = Infinity; // net genoeg voor de verwijderingen in de wachtrij
    ids().forEach(ops.remove);
    limit = used();
    copiesFull = false;
    await syncWithServer();
    expectClean();
    await restart();
    expect(ops.shown()).toEqual([]);
  });
});
