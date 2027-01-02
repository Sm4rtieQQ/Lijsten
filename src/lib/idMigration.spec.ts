import { afterEach, describe, expect, it, vi } from "vitest";

import type { List, ListItem, Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import { migrateLocalIds } from "./idMigration";
import { createOutboxEntry } from "./outbox";
import {
  loadLists,
  loadQueue,
  loadTaskQueue,
  loadTasks,
  loadTodoLists,
  loadView,
  saveLists,
  saveQueue,
  saveTaskQueue,
  saveTasks,
  saveTodoLists,
  saveView,
  queueKey,
  taskQueueKey,
  tasksKey,
  todoListsKey,
  viewKey,
  type StorageBackend,
} from "./storage";
import { flushOutbox } from "./sync";
import { fakeSupabase } from "./testing/fakeSupabase";
import { createId, isUuid } from "./utils";

/**
 * LST-0054: lokale ids die geen UUID zijn (gemaakt op een http-adres, zonder
 * `crypto.randomUUID`) krijgen een UUID, met elke verwijzing mee, zodat het
 * apparaat weer synchroniseert. De nep-server weigert hier niet-UUID-ids
 * zoals Postgres (`22P02`).
 */

const USER = "5d1c0b8e-3f2a-4c6d-8e9f-0a1b2c3d4e5f";
const BAD_LIST = "1796726846955-qzucqr43";
const BAD_TASK = "1796726847001-abcdefgh";
const GOOD = "0b9c3f0e-6a51-4d0e-9a2f-5c1d2e3f4a5b";
const TASKS = { queue: "tasks" } as const;
const T0 = "2026-12-07T09:00:00.000Z";

function memoryStorage(): StorageBackend & { writes: string[] } {
  const store = new Map<string, string>();
  const writes: string[] = [];
  return {
    writes,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      writes.push(key);
      store.set(key, value);
    },
    removeItem: (key) => void store.delete(key),
  };
}

const todoList = (id: string): TodoList => ({
  id,
  title: "Klussen",
  createdAt: T0,
  updatedAt: T0,
});

const task = (id: string, todoListId: string): Task => ({
  id,
  todoListId,
  name: "Afwas",
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: T0,
  updatedAt: T0,
});

const entry = (op: OutboxOpPayload, patch: Partial<OutboxEntry> = {}) =>
  ({ ...createOutboxEntry(op), ...patch }) as OutboxEntry;

/** Zo stond de wachtrij van de eigenaar: drie keer `22P02` geweigerd, dus geparkeerd. */
const rejected = {
  attempts: 3,
  lastError: `invalid input syntax for type uuid: "${BAD_LIST}"`,
  lastCode: "22P02",
  rejections: 3,
  parkedAt: "2026-12-08T10:00:00.000Z",
};

function seedTaskDevice(mem: StorageBackend): void {
  saveTodoLists(USER, [todoList(BAD_LIST)], mem);
  saveTasks(USER, [task(BAD_TASK, BAD_LIST)], mem);
  saveTaskQueue(
    USER,
    [
      entry(
        { type: "todo_list.create", todoList: todoList(BAD_LIST) },
        rejected,
      ),
      entry({ type: "task.create", task: task(BAD_TASK, BAD_LIST) }, rejected),
      entry({
        type: "task.reorder",
        todoListId: BAD_LIST,
        taskIds: [BAD_TASK],
      }),
      entry({
        type: "task.update",
        task: task(BAD_TASK, BAD_LIST),
        fromTodoListId: BAD_LIST,
      }),
    ],
    mem,
  );
  saveView(USER, { section: "tasks", listId: null, todoListId: BAD_LIST }, mem);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("migrateLocalIds — takenlijsten en taken", () => {
  it("ook de takenlijst waar een taak vandaan komt (LST-0070)", () => {
    const mem = memoryStorage();
    seedTaskDevice(mem);
    saveTaskQueue(
      USER,
      [
        entry({
          type: "task.update",
          task: task(BAD_TASK, GOOD),
          fromTodoListId: BAD_LIST,
        }),
      ],
      mem,
    );
    migrateLocalIds(USER, mem);
    const from = loadTodoLists(USER, mem)![0]!.id;
    expect(isUuid(from)).toBe(true);
    expect(loadTaskQueue(USER, mem)).toMatchObject([
      { task: { todoListId: GOOD }, fromTodoListId: from },
    ]);
  });

  it("geeft elk niet-UUID-id een UUID, overal hetzelfde", () => {
    const mem = memoryStorage();
    seedTaskDevice(mem);

    expect(migrateLocalIds(USER, mem)).toBe(2);

    const [list] = loadTodoLists(USER, mem)!;
    const [cached] = loadTasks(USER, mem)!;
    expect(isUuid(list!.id)).toBe(true);
    expect(isUuid(cached!.id)).toBe(true);
    expect(cached!.todoListId).toBe(list!.id);
    expect(loadView(USER, mem).todoListId).toBe(list!.id);

    const [create, createTask, reorder, update] = loadTaskQueue(USER, mem);
    expect(create).toMatchObject({ todoList: { id: list!.id } });
    expect(createTask).toMatchObject({
      task: { id: cached!.id, todoListId: list!.id },
    });
    expect(reorder).toMatchObject({
      todoListId: list!.id,
      taskIds: [cached!.id],
    });
    expect(update).toMatchObject({ fromTodoListId: list!.id });
  });

  it("zet de pogingstatus van herschreven entries terug (niet meer geparkeerd)", () => {
    const mem = memoryStorage();
    seedTaskDevice(mem);
    const opIds = loadTaskQueue(USER, mem).map((e) => e.opId);

    migrateLocalIds(USER, mem);

    const queue = loadTaskQueue(USER, mem);
    expect(queue.map((e) => e.opId)).toEqual(opIds);
    for (const e of queue) {
      expect(e).toMatchObject({ attempts: 0, lastError: null });
      expect(e.parkedAt).toBeUndefined();
      expect(e.rejections).toBeUndefined();
      expect(e.lastCode).toBeUndefined();
    }
  });

  it("daarna synchroniseert het apparaat weer tegen een server die alleen UUIDs neemt", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    seedTaskDevice(mem);
    // Zonder reparatie: geparkeerd, en een nieuwe poging gaat mis op 22P02.
    await flushOutbox(USER, server.client, mem, TASKS);
    expect(server.rows("todo_lists")).toEqual([]);
    expect(loadTaskQueue(USER, mem)).toHaveLength(4);

    migrateLocalIds(USER, mem);
    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, queuedCount: 0 });
    const [list] = loadTodoLists(USER, mem)!;
    expect(server.rows("todo_lists").map((r) => r.id)).toEqual([list!.id]);
    expect(server.rows("tasks")[0]).toMatchObject({ todo_list_id: list!.id });
  });
});

describe("migrateLocalIds — lijsten en items", () => {
  it("herschrijft lijst, items, wachtrij en de open lijst; UUIDs blijven staan", () => {
    const mem = memoryStorage();
    const lists: List[] = [
      {
        id: BAD_LIST,
        title: "Boodschappen",
        createdAt: T0,
        items: [
          {
            id: BAD_TASK,
            listId: BAD_LIST,
            text: "Melk",
            done: false,
            position: 0,
            createdAt: T0,
          },
        ],
      },
      { id: GOOD, title: "Goed", createdAt: T0, items: [] },
    ];
    saveLists(USER, lists, mem);
    saveQueue(
      USER,
      [
        entry({ type: "list.create", listId: BAD_LIST, title: "Boodschappen" }),
        entry({ type: "item.create", item: lists[0]!.items[0]! }),
        entry({
          type: "item.reorder",
          listId: BAD_LIST,
          itemIds: [BAD_TASK],
        }),
        entry({ type: "list.reorder", listIds: [GOOD, BAD_LIST] }),
      ],
      mem,
    );
    saveView(
      USER,
      { section: "lists", listId: BAD_LIST, todoListId: null },
      mem,
    );

    migrateLocalIds(USER, mem);

    const [list, good] = loadLists(USER, mem)!;
    const item = list!.items[0]!;
    expect(isUuid(list!.id) && isUuid(item.id)).toBe(true);
    expect(item.listId).toBe(list!.id);
    expect(good!.id).toBe(GOOD);
    expect(loadView(USER, mem).listId).toBe(list!.id);
    expect(loadQueue(USER, mem)).toMatchObject([
      { listId: list!.id },
      { item: { id: item.id, listId: list!.id } },
      { listId: list!.id, itemIds: [item.id] },
      { listIds: [GOOD, list!.id] },
    ]);
  });
});

describe("migrateLocalIds — veilig", () => {
  it("is idempotent: een tweede keer schrijft niets", () => {
    const mem = memoryStorage();
    seedTaskDevice(mem);
    migrateLocalIds(USER, mem);
    mem.writes.length = 0;

    expect(migrateLocalIds(USER, mem)).toBe(0);
    expect(mem.writes).toEqual([]);
  });

  it("doet niets op een apparaat met alleen UUIDs", () => {
    const mem = memoryStorage();
    saveTodoLists(USER, [todoList(GOOD)], mem);
    mem.writes.length = 0;

    expect(migrateLocalIds(USER, mem)).toBe(0);
    expect(mem.writes).toEqual([]);
  });

  it("slaat een ontbrekende of kapotte key over en repareert de rest", () => {
    const mem = memoryStorage();
    saveTasks(USER, [task(BAD_TASK, GOOD)], mem);
    mem.setItem(queueKey(USER), "{kapot");

    expect(() => migrateLocalIds(USER, mem)).not.toThrow();
    expect(isUuid(loadTasks(USER, mem)![0]!.id)).toBe(true);
    expect(mem.getItem(queueKey(USER))).toBe("{kapot");
  });

  it("alles of niets: mislukt een write (vol), dan blijft alles zoals het was", () => {
    const mem = memoryStorage();
    seedTaskDevice(mem);
    // De caches worden vóór de taakwachtrij geschreven; die faalt.
    const keys = [todoListsKey, tasksKey, taskQueueKey, viewKey].map((k) =>
      k(USER),
    );
    const before = keys.map((k) => mem.getItem(k));
    const failing: StorageBackend = {
      getItem: mem.getItem,
      removeItem: mem.removeItem,
      setItem: (key, value) => {
        if (key === taskQueueKey(USER)) {
          throw new DOMException("vol", "QuotaExceededError");
        }
        mem.setItem(key, value);
      },
    };

    expect(() => migrateLocalIds(USER, failing)).toThrow("vol");
    expect(keys.map((k) => mem.getItem(k))).toEqual(before);
  });

  it("laat een geparkeerde entry met een andere oorzaak zoals hij is", () => {
    const mem = memoryStorage();
    const parked = entry(
      { type: "task.delete", taskId: GOOD },
      { ...rejected, lastCode: "42501", lastError: "rls" },
    );
    saveTaskQueue(
      USER,
      [parked, entry({ type: "task.create", task: task(BAD_TASK, GOOD) })],
      mem,
    );

    migrateLocalIds(USER, mem);

    expect(loadTaskQueue(USER, mem)[0]).toEqual(parked);
  });
});

const BAD_ITEM = "1796726847002-itemitem";
const BAD_B = "1796726847003-second00";

const item = (id: string, listId: string): ListItem => ({
  id,
  listId,
  text: "Melk",
  done: false,
  position: 0,
  createdAt: T0,
});

/** Elk op-type met een niet-UUID-id in elk id-veld, en de ids die erin horen. */
const OP_CASES: Array<[string, OutboxOpPayload, string[]]> = [
  [
    "list.create",
    { type: "list.create", listId: BAD_LIST, title: "x" },
    [BAD_LIST],
  ],
  [
    "list.update",
    { type: "list.update", listId: BAD_LIST, title: "x" },
    [BAD_LIST],
  ],
  ["list.delete", { type: "list.delete", listId: BAD_LIST }, [BAD_LIST]],
  [
    "item.create",
    { type: "item.create", item: item(BAD_ITEM, BAD_LIST) },
    [BAD_ITEM, BAD_LIST],
  ],
  [
    "item.update",
    { type: "item.update", item: item(BAD_ITEM, BAD_LIST) },
    [BAD_ITEM, BAD_LIST],
  ],
  [
    "item.delete",
    { type: "item.delete", itemId: BAD_ITEM, listId: BAD_LIST },
    [BAD_ITEM, BAD_LIST],
  ],
  [
    "list.reorder",
    { type: "list.reorder", listIds: [BAD_LIST, BAD_B] },
    [BAD_LIST, BAD_B],
  ],
  [
    "item.reorder",
    { type: "item.reorder", listId: BAD_LIST, itemIds: [BAD_ITEM, BAD_B] },
    [BAD_LIST, BAD_ITEM, BAD_B],
  ],
  [
    "task.create",
    { type: "task.create", task: task(BAD_TASK, BAD_LIST) },
    [BAD_TASK, BAD_LIST],
  ],
  [
    "task.update",
    { type: "task.update", task: task(BAD_TASK, BAD_LIST) },
    [BAD_TASK, BAD_LIST],
  ],
  ["task.delete", { type: "task.delete", taskId: BAD_TASK }, [BAD_TASK]],
  [
    "task.reorder",
    { type: "task.reorder", todoListId: BAD_LIST, taskIds: [BAD_TASK, BAD_B] },
    [BAD_LIST, BAD_TASK, BAD_B],
  ],
  [
    "todo_list.create",
    { type: "todo_list.create", todoList: todoList(BAD_LIST) },
    [BAD_LIST],
  ],
  [
    "todo_list.update",
    { type: "todo_list.update", todoList: todoList(BAD_LIST) },
    [BAD_LIST],
  ],
  [
    "todo_list.delete (met waitForTaskIds)",
    {
      type: "todo_list.delete",
      todoListId: BAD_LIST,
      waitForTaskIds: [BAD_TASK, BAD_B],
    },
    [BAD_LIST, BAD_TASK, BAD_B],
  ],
  [
    "todo_list.reorder",
    { type: "todo_list.reorder", todoListIds: [BAD_LIST, BAD_B] },
    [BAD_LIST, BAD_B],
  ],
];

describe("migrateLocalIds — elk op-type in de wachtrij", () => {
  it.each(OP_CASES)("%s", (_name, op, badIds) => {
    const mem = memoryStorage();
    // Dezelfde entry in beide wachtrijen: de reparatie loopt over allebei.
    const queued = entry(op, rejected);
    saveQueue(USER, [queued], mem);
    saveTaskQueue(USER, [queued], mem);

    expect(migrateLocalIds(USER, mem)).toBe(badIds.length);

    const [listEntry] = loadQueue(USER, mem);
    const [taskEntry] = loadTaskQueue(USER, mem);
    expect(listEntry).toEqual(taskEntry);
    const raw = JSON.stringify(listEntry);
    for (const id of badIds) expect(raw).not.toContain(id);
    // Elk id-veld is nu een UUID; opId bleef zoals hij was.
    const ids = [...raw.matchAll(/"([^"]*)"/g)]
      .map((m) => m[1]!)
      .filter((v) => /^\d{13}-/.test(v));
    expect(ids).toEqual([]);
    expect(listEntry).toMatchObject({ attempts: 0, lastError: null });
  });

  it("een delete met waitForTaskIds houdt zijn verwijzingen gelijk aan de cache", () => {
    const mem = memoryStorage();
    saveTasks(USER, [task(BAD_TASK, BAD_LIST)], mem);
    saveTaskQueue(
      USER,
      [
        entry({
          type: "todo_list.delete",
          todoListId: BAD_LIST,
          waitForTaskIds: [BAD_TASK],
        }),
      ],
      mem,
    );

    migrateLocalIds(USER, mem);

    const [cached] = loadTasks(USER, mem)!;
    expect(loadTaskQueue(USER, mem)[0]).toMatchObject({
      todoListId: cached!.todoListId,
      waitForTaskIds: [cached!.id],
    });
  });

  it("faalt ook het terugzetten, dan gaat de fout naar de aanroeper", () => {
    const mem = memoryStorage();
    seedTaskDevice(mem);
    let writes = 0;
    const failing: StorageBackend = {
      getItem: mem.getItem,
      removeItem: mem.removeItem,
      setItem: (key, value) => {
        writes += 1;
        // De derde write (taakwachtrij) faalt, en daarna ook het terugzetten.
        if (writes >= 3) throw new DOMException("vol", "QuotaExceededError");
        mem.setItem(key, value);
      },
    };

    expect(() => migrateLocalIds(USER, failing)).toThrow("vol");
  });
});

describe("nieuwe ids zonder randomUUID (insecure context)", () => {
  it("komen door een server die alleen UUIDs neemt", async () => {
    const { getRandomValues } = globalThis.crypto;
    vi.stubGlobal("crypto", {
      getRandomValues: getRandomValues.bind(globalThis.crypto),
    });
    const server = fakeSupabase();
    const mem = memoryStorage();
    const list = todoList(createId());
    saveTaskQueue(
      USER,
      [
        entry({ type: "todo_list.create", todoList: list }),
        entry({ type: "task.create", task: task(createId(), list.id) }),
      ],
      mem,
    );

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, syncedCount: 2 });
    expect(server.rows("tasks")).toHaveLength(1);
  });

  it("de nep-server weigert een niet-UUID-id zoals Postgres (22P02)", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    saveTaskQueue(
      USER,
      [entry({ type: "todo_list.create", todoList: todoList(BAD_LIST) })],
      mem,
    );

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.rows("todo_lists")).toEqual([]);
    expect(loadTaskQueue(USER, mem)[0]).toMatchObject({ lastCode: "22P02" });
  });
});
