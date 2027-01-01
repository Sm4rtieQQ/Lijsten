import { describe, expect, it } from "vitest";

import type { Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import {
  compactOutbox,
  createOutboxEntry,
  nextBatch,
  pruneQueueForList,
  readyEntries,
  blockKeys,
  SENT_PLACE,
} from "./outbox";
import { loadTaskQueue, saveTaskQueue, type StorageBackend } from "./storage";
import { flushOutbox } from "./sync";
import { fakeSupabase, type FakeRequest } from "./testing/fakeSupabase";
import { createId } from "./utils";

/**
 * De taakoperaties gaan door dezelfde engine als lijsten (LST-0039):
 * samenvoegen, bundelen en wachten achter een geparkeerde operatie.
 */

const entry = (op: OutboxOpPayload): OutboxEntry => createOutboxEntry(op);
const types = (q: OutboxEntry[]): string[] => q.map((e) => e.type);
const failed = (e: OutboxEntry): OutboxEntry => ({
  ...e,
  attempts: 1,
  lastError: "Synchronisatie mislukt. Probeer het opnieuw.",
});

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  todoListId: "L1",
  name: id,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
  ...patch,
});

describe("compactOutbox — taken (LST-0039)", () => {
  const T = task("T1");

  it("create + updates → één task.create met de eindstand", () => {
    const out = compactOutbox([
      entry({ type: "task.create", task: T }),
      entry({ type: "task.update", task: { ...T, name: "a" } }),
      entry({ type: "task.update", task: { ...T, name: "b" } }),
    ]);
    expect(types(out)).toEqual(["task.create"]);
    expect(out[0]).toMatchObject({ task: { id: "T1", name: "b" } });
  });

  it("meerdere updates van een bestaande taak → alleen de laatste, op de plek van de laatste", () => {
    const out = compactOutbox([
      entry({ type: "task.update", task: { ...T, name: "a" } }),
      entry({ type: "task.create", task: task("T2") }),
      entry({ type: "task.update", task: { ...T, name: "b" } }),
    ]);
    expect(types(out)).toEqual(["task.create", "task.update"]);
    expect(out[1]).toMatchObject({ task: { name: "b" } });
  });

  it("create + delete (nooit verstuurd) → beide weg, met de updates ertussen", () => {
    const out = compactOutbox([
      entry({ type: "task.create", task: T }),
      entry({ type: "task.update", task: { ...T, name: "x" } }),
      entry({ type: "task.delete", taskId: "T1" }),
    ]);
    expect(out).toEqual([]);
  });

  it("delete van een bestaande taak blijft staan; een update ervoor vervalt", () => {
    const out = compactOutbox([
      entry({ type: "task.update", task: T }),
      entry({ type: "task.delete", taskId: "T1" }),
    ]);
    expect(types(out)).toEqual(["task.delete"]);
  });

  it("een gefaalde create blijft ongemoeid; de update erna wordt er niet in gevouwen", () => {
    const create = failed(entry({ type: "task.create", task: T }));
    const out = compactOutbox([
      create,
      entry({ type: "task.update", task: { ...T, name: "b" } }),
    ]);
    expect(types(out)).toEqual(["task.create", "task.update"]);
    expect(out[0]).toBe(create);
  });

  describe("task.reorder — alleen vervangen als de latere alle ids dekt", () => {
    it("een latere reorder met dezelfde of meer ids vervangt de eerdere", () => {
      const out = compactOutbox([
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
        entry({ type: "task.create", task: task("C") }),
        entry({
          type: "task.reorder",
          todoListId: "L1",
          taskIds: ["C", "B", "A"],
        }),
      ]);
      expect(types(out)).toEqual(["task.create", "task.reorder"]);
      expect(out[1]).toMatchObject({ taskIds: ["C", "B", "A"] });
    });

    it("twee reorders van verschillende groepen (een dag en Niet ingepland) blijven allebei", () => {
      const out = compactOutbox([
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["X", "Y"] }),
      ]);
      expect(types(out)).toEqual(["task.reorder", "task.reorder"]);
    });

    it("een overlappende reorder die niet alles dekt vervangt de eerdere niet", () => {
      // B ging van de dag naar Niet ingepland: de eerste reorder zet A nog,
      // de tweede niet. De eerste weggooien zou de volgorde van A kwijtraken.
      const out = compactOutbox([
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["B", "X"] }),
      ]);
      expect(
        out.map((e) => (e.type === "task.reorder" ? e.taskIds : [])),
      ).toEqual([
        ["A", "B"],
        ["B", "X"],
      ]);
    });

    it("een lege plek telt niet mee: niet bij het vervangen, niet bij het wachten (LST-0131)", () => {
      const [old, next] = [["T1", SENT_PLACE], ["T1"]].map((taskIds) =>
        entry({ type: "task.reorder", todoListId: "L1", taskIds }),
      ) as [OutboxEntry, OutboxEntry];
      expect(compactOutbox([old, next])).toEqual([next]);
      expect(readyEntries([old], new Set([`task:${SENT_PLACE}`]))).toEqual([
        old,
      ]);
    });

    it("een gefaalde reorder wordt nooit vervangen", () => {
      const first = failed(
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A"] }),
      );
      const out = compactOutbox([
        first,
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
      ]);
      expect(out).toHaveLength(2);
      expect(out[0]).toBe(first);
    });
  });
});

describe("nextBatch — taken bundelen (LST-0039)", () => {
  it("opeenvolgende task.create gaan samen; een andere operatie breekt de bundel", () => {
    const batch = nextBatch([
      entry({ type: "task.create", task: task("A") }),
      entry({ type: "task.create", task: task("B") }),
      entry({ type: "task.update", task: task("A") }),
      entry({ type: "task.create", task: task("C") }),
    ]);
    expect(types(batch)).toEqual(["task.create", "task.create"]);
  });

  it("opeenvolgende task.delete gaan samen", () => {
    const batch = nextBatch([
      entry({ type: "task.delete", taskId: "A" }),
      entry({ type: "task.delete", taskId: "B" }),
    ]);
    expect(batch).toHaveLength(2);
  });

  it("task.create en item.create gaan nooit samen in één bundel", () => {
    const batch = nextBatch([
      entry({ type: "task.create", task: task("A") }),
      entry({
        type: "item.create",
        item: {
          id: "I",
          listId: "L",
          text: "x",
          done: false,
          position: 0,
          createdAt: "2026-12-07T09:00:00.000Z",
        },
      }),
    ]);
    expect(batch).toHaveLength(1);
  });

  it("updates en reorders gaan alleen", () => {
    expect(
      nextBatch([
        entry({ type: "task.update", task: task("A") }),
        entry({ type: "task.update", task: task("B") }),
      ]),
    ).toHaveLength(1);
    expect(
      nextBatch([
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A"] }),
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["B"] }),
      ]),
    ).toHaveLength(1);
  });
});

describe("readyEntries — taken wachten achter een geparkeerde taakoperatie", () => {
  it("latere operaties op dezelfde taak en reorders die haar noemen wachten; andere taken niet", () => {
    const parked = entry({ type: "task.create", task: task("A") });
    const blocked = new Set(blockKeys(parked));
    const later = [
      entry({ type: "task.update", task: task("A", { name: "b" }) }),
      entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
      entry({ type: "task.reorder", todoListId: "L1", taskIds: ["C"] }),
      entry({ type: "task.update", task: task("B") }),
    ];
    const ready = readyEntries(later, blocked);
    // De reorder van C wacht ook: achter een wachtende reorder van taken.
    expect(ready.map((e) => e.opId)).toEqual([later[3]!.opId]);
  });

  it("een geparkeerde lijstoperatie houdt geen taken op", () => {
    const parked = entry({ type: "list.delete", listId: "L1" });
    const ready = readyEntries(
      [entry({ type: "task.create", task: task("A") })],
      new Set(blockKeys(parked)),
    );
    expect(ready).toHaveLength(1);
  });
});

describe("pruneQueueForList — raakt geen taken", () => {
  it("laat taakoperaties staan", () => {
    const queue = [entry({ type: "task.create", task: task("A") })];
    expect(pruneQueueForList(queue, "L1")).toHaveLength(1);
  });
});

/**
 * LST-0056: een taak verplaatsen naar een takenlijst die ná de taak is
 * aangemaakt. Zou de `task.update` op de plek van de `task.create` worden
 * opgevouwen, dan gaat de taak vóór zijn nieuwe lijst de deur uit en weigert
 * de server hem (foreign key `tasks.todo_list_id`, `23503`).
 */
describe("compactOutbox — taak naar een andere takenlijst (LST-0056)", () => {
  const USER = createId();
  const T0 = "2026-12-08T09:00:00.000Z";
  const todoList = (id: string): TodoList => ({
    id,
    title: "Klussen",
    createdAt: T0,
    updatedAt: T0,
  });

  const memoryStorage = (): StorageBackend => {
    const store = new Map<string, string>();
    return {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    };
  };

  /** Nep-server die ook de foreign key `tasks.todo_list_id` bewaakt, zoals Postgres. */
  const serverWithForeignKey = () => {
    const server = fakeSupabase({
      errorFor: (request: FakeRequest) => {
        const writes =
          request.op === "insert" || request.op === "upsert"
            ? request.rows.map((row) => row.todo_list_id)
            : request.op === "update"
              ? [request.patch?.todo_list_id]
              : [];
        const known = new Set(server.rows("todo_lists").map((r) => r.id));
        const missing = writes.find(
          (id) =>
            request.table === "tasks" &&
            id !== undefined &&
            !known.has(id as string),
        );
        return missing === undefined
          ? null
          : {
              code: "23503",
              message: `insert or update on table "tasks" violates foreign key constraint "tasks_todo_list_id_fkey"`,
            };
      },
    });
    return server;
  };

  const L1 = createId();
  const L2 = createId();
  const T = task(createId(), { todoListId: L1 });
  const moved = { ...T, todoListId: L2, position: 0 };

  /** Taak T in L1, dan L2 aanmaken, dan T naar L2: nog niets verstuurd. */
  const moveQueue = (): OutboxEntry[] => [
    entry({ type: "todo_list.create", todoList: todoList(L1) }),
    entry({ type: "task.create", task: T }),
    entry({ type: "todo_list.create", todoList: todoList(L2) }),
    entry({ type: "task.update", task: moved }),
  ];

  /** Elke taakoperatie die naar L2 wijst staat ná de `todo_list.create` van L2. */
  const listCreatedFirst = (queue: OutboxEntry[]): boolean => {
    const created = queue.findIndex(
      (e) => e.type === "todo_list.create" && e.todoList.id === L2,
    );
    return queue.every(
      (e, index) =>
        !(e.type === "task.create" || e.type === "task.update") ||
        e.task.todoListId !== L2 ||
        index > created,
    );
  };

  it("vouwt de verplaatsing niet vóór de nieuwe lijst; nog steeds één task.create", () => {
    const out = compactOutbox(moveQueue());
    expect(listCreatedFirst(out)).toBe(true);
    expect(types(out)).toEqual([
      "todo_list.create",
      "todo_list.create",
      "task.create",
    ]);
    expect(out[2]).toMatchObject({ task: { id: T.id, todoListId: L2 } });
  });

  it("binnen dezelfde takenlijst blijft het opvouwen op de plek van de create", () => {
    const out = compactOutbox([
      entry({ type: "task.create", task: T }),
      entry({ type: "todo_list.create", todoList: todoList(L2) }),
      entry({ type: "task.update", task: { ...T, name: "b" } }),
    ]);
    expect(types(out)).toEqual(["task.create", "todo_list.create"]);
    expect(out[0]).toMatchObject({ task: { todoListId: L1, name: "b" } });
  });

  it("synchroniseert in een geldige volgorde (FK en UUIDs zoals Postgres)", async () => {
    const server = serverWithForeignKey();
    const mem = memoryStorage();
    saveTaskQueue(USER, moveQueue(), mem);

    const result = await flushOutbox(USER, server.client, mem, {
      queue: "tasks",
    });

    expect(result).toMatchObject({ ok: true, queuedCount: 0, parkedCount: 0 });
    expect(loadTaskQueue(USER, mem)).toEqual([]);
    expect(server.rows("tasks")).toEqual([
      expect.objectContaining({ id: T.id, todo_list_id: L2 }),
    ]);
  });

  it("ook als de oude lijst daarna (nooit verstuurd) weer is verwijderd", async () => {
    const server = serverWithForeignKey();
    const mem = memoryStorage();
    saveTaskQueue(
      USER,
      [...moveQueue(), entry({ type: "todo_list.delete", todoListId: L1 })],
      mem,
    );

    const result = await flushOutbox(USER, server.client, mem, {
      queue: "tasks",
    });

    expect(result).toMatchObject({ ok: true, queuedCount: 0, parkedCount: 0 });
    expect(server.rows("todo_lists").map((r) => r.id)).toEqual([L2]);
    expect(server.rows("tasks")).toEqual([
      expect.objectContaining({ id: T.id, todo_list_id: L2 }),
    ]);
  });

  it("een task.reorder die T noemt, tussen create en verplaatsing: de eindvolgorde klopt", async () => {
    const server = serverWithForeignKey();
    const mem = memoryStorage();
    const U = task(createId(), { todoListId: L1, position: 0 });
    const first = { ...T, position: 1 };
    saveTaskQueue(
      USER,
      [
        entry({ type: "todo_list.create", todoList: todoList(L1) }),
        entry({ type: "task.create", task: U }),
        entry({ type: "task.create", task: first }),
        entry({ type: "task.reorder", todoListId: L1, taskIds: [T.id, U.id] }),
        entry({ type: "todo_list.create", todoList: todoList(L2) }),
        entry({ type: "task.update", task: moved }),
      ],
      mem,
    );

    const result = await flushOutbox(USER, server.client, mem, {
      queue: "tasks",
    });

    expect(result).toMatchObject({ ok: true, queuedCount: 0, parkedCount: 0 });
    const rows = new Map(server.rows("tasks").map((r) => [r.id, r]));
    expect(rows.get(U.id)).toMatchObject({ todo_list_id: L1, position: 1 });
    expect(rows.get(T.id)).toMatchObject({ todo_list_id: L2, position: 0 });
  });

  it("weer terug naar de oude lijst → één task.create in L1", () => {
    const out = compactOutbox([
      ...moveQueue(),
      entry({ type: "task.update", task: { ...moved, todoListId: L1 } }),
    ]);
    expect(types(out)).toEqual([
      "todo_list.create",
      "todo_list.create",
      "task.create",
    ]);
    expect(out[2]).toMatchObject({ task: { todoListId: L1 } });
  });
});
