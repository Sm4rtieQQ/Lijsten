import { describe, expect, it } from "vitest";

import type { Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import { compactOutbox, createOutboxEntry } from "./outbox";
import { loadTaskQueue, saveTaskQueue, type StorageBackend } from "./storage";
import { flushOutbox } from "./sync";
import { fakeSupabase } from "./testing/fakeSupabase";
import { createId } from "./utils";

/**
 * Een taak verhuist van A naar B, A wordt verwijderd en de taak wijzigt nog
 * eens (LST-0092). Gaat de delete van A vóór de verhuizing de deur uit, dan
 * verwijdert de server de taak mee (`on delete cascade`).
 */

const T0 = "2026-12-30T09:00:00.000Z";
const USER = createId();
const [A, B, C, TASK, OTHER] = Array.from({ length: 5 }, createId) as [
  string,
  string,
  string,
  string,
  string,
];

const entry = (op: OutboxOpPayload): OutboxEntry => createOutboxEntry(op);
const failed = (e: OutboxEntry): OutboxEntry => ({
  ...e,
  attempts: 1,
  lastError: "Synchronisatie mislukt. Probeer het opnieuw.",
});
const parked = (e: OutboxEntry): OutboxEntry => ({
  ...failed(e),
  lastCode: "23503",
  rejections: 3,
  parkedAt: T0,
});

const list = (id: string): TodoList => ({
  id,
  title: "Klussen",
  createdAt: T0,
  updatedAt: T0,
});
const task = (todoListId: string, patch: Partial<Task> = {}): Task => ({
  id: TASK,
  todoListId,
  name: "Verven",
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: T0,
  updatedAt: T0,
  ...patch,
});

const update = (todoListId: string, patch: Partial<Task> = {}): OutboxEntry =>
  entry({ type: "task.update", task: task(todoListId, patch) });
const createList = (id: string): OutboxEntry =>
  entry({ type: "todo_list.create", todoList: list(id) });
const deleteList = (id: string, waitForTaskIds = [TASK]): OutboxEntry =>
  entry({ type: "todo_list.delete", todoListId: id, waitForTaskIds });

/** Verstuurt `queue`; de server bewaakt de foreign key en de cascade zoals Postgres. */
async function flush(queue: OutboxEntry[], lists: string[]) {
  const store = new Map<string, string>();
  const backend: StorageBackend = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
  const server = fakeSupabase({
    errorFor: ({ table, op, patch, filters }) => {
      if (table === "todo_lists" && op === "delete") {
        const id = filters.find(([column]) => column === "id")?.[2];
        for (const row of server.rows("tasks")) {
          if (row.todo_list_id === id)
            server.tables.get("tasks")!.delete(row.id);
        }
      }
      const target = table === "tasks" ? patch?.todo_list_id : undefined;
      return target === undefined ||
        server.rows("todo_lists").some((row) => row.id === target)
        ? null
        : { code: "23503", message: "tasks_todo_list_id_fkey" };
    },
  });
  for (const id of lists) server.seed("todo_lists", { id, owner_id: USER });
  server.seed("tasks", { id: TASK, owner_id: USER, todo_list_id: A });
  saveTaskQueue(USER, queue, backend);
  const result = await flushOutbox(USER, server.client, backend, {
    queue: "tasks",
  });
  return {
    result,
    left: loadTaskQueue(USER, backend),
    lists: server.rows("todo_lists").map((row) => row.id),
    tasks: server.rows("tasks"),
  };
}

describe("compactOutbox — verhuisde taak en de delete van zijn oude lijst (LST-0092)", () => {
  it.each([
    ["hernoemen", { name: "Verven, 2e laag" }],
    ["datum", { plannedDate: "2026-12-31" }],
    ["afvinken", { completedAt: T0, completedOn: "2026-12-30" }],
  ])(
    "verhuisd, A verwijderd, dan %s: de taak blijft in B",
    async (_, patch) => {
      const queue = [update(B), deleteList(A), update(B, patch)];
      const out = compactOutbox(queue);
      expect(out.map((e) => e.type)).toEqual([
        "task.update",
        "todo_list.delete",
      ]);
      expect(out[0]).toMatchObject({ task: { todoListId: B, ...patch } });

      const after = await flush(queue, [A, B]);
      expect(after.left).toEqual([]);
      expect(after.lists).toEqual([B]);
      expect(after.tasks).toEqual([
        expect.objectContaining({ id: TASK, todo_list_id: B }),
      ]);
    },
  );

  it("door naar C, die pas na de delete is aangemaakt", async () => {
    const after = await flush(
      [update(B), deleteList(A), createList(C), update(C)],
      [A, B],
    );
    expect(after.left).toEqual([]);
    expect(after.lists).toEqual([B, C]);
    expect(after.tasks).toMatchObject([{ id: TASK, todo_list_id: C }]);
  });

  it("door naar C en B (nooit verstuurd) ook verwijderd: niets blijft hangen", async () => {
    // `deleteTodoList(B)` haalde de create van B al uit de wachtrij.
    const after = await flush(
      [update(B), deleteList(A), createList(C), update(C), deleteList(B)],
      [A],
    );
    expect(after.left).toEqual([]);
    expect(after.lists).toEqual([C]);
    expect(after.tasks).toMatchObject([{ id: TASK, todo_list_id: C }]);
  });

  it("een eerder geprobeerde verhuizing blijft staan, vóór de delete", async () => {
    const queue = [failed(update(B)), deleteList(A), update(B, { name: "x" })];
    expect(compactOutbox(queue)).toEqual(queue);
    const after = await flush(queue, [A, B]);
    expect(after.left).toEqual([]);
    expect(after.tasks).toMatchObject([{ todo_list_id: B, name: "x" }]);
  });

  it("een geparkeerde verhuizing: de wijziging vervangt hem, de delete wacht (LST-0114)", async () => {
    const [del, last] = [deleteList(A), update(B, { name: "x" })];
    const after = await flush([parked(update(B)), del, last], [A]);
    expect(after.left).toMatchObject([
      { opId: last.opId, rejections: 1, lastCode: "23503" },
      del,
    ]);
    expect(after.lists).toEqual([A]);
    expect(after.tasks).toMatchObject([{ id: TASK, todo_list_id: A }]);
  });

  it("de taak zelf verwijderd: alleen de deletes blijven over", async () => {
    const queue = [
      update(B),
      deleteList(A),
      update(B, { name: "x" }),
      entry({ type: "task.delete", taskId: TASK }),
    ];
    const out = compactOutbox(queue);
    expect(out.map((e) => e.type)).toEqual(["todo_list.delete", "task.delete"]);
    const after = await flush(queue, [A, B]);
    expect(after.left).toEqual([]);
    expect(after.tasks).toEqual([]);
  });

  it("een delete die de taak niet noemt, blijft op zijn plek", () => {
    const [first, del, second] = [update(B), deleteList(A, [OTHER]), update(B)];
    expect(compactOutbox([first, del, second])).toEqual([del, second]);
  });

  it("twee gepasseerde deletes schuiven allebei mee, in dezelfde volgorde", () => {
    const [delA, delB] = [deleteList(A), deleteList(B)];
    const last = update(C, { name: "x" });
    expect(compactOutbox([update(B), delA, update(C), delB, last])).toEqual([
      last,
      delA,
      delB,
    ]);
  });

  it("een delete die twee taken noemt, komt na de laatste van beide updates", () => {
    const other = (name: string): OutboxEntry =>
      entry({ type: "task.update", task: task(B, { id: OTHER, name }) });
    const del = deleteList(A, [TASK, OTHER]);
    const [mine, theirs] = [update(B, { name: "x" }), other("y")];
    const queue = [update(B), other("a"), del, mine, theirs];
    expect(compactOutbox(queue)).toEqual([mine, theirs, del]);
  });

  it.each([
    ["geprobeerde", failed],
    ["geparkeerde", parked],
  ])("een al %s delete schuift ongewijzigd mee", (_, tried) => {
    const del = tried(deleteList(A));
    const last = update(B, { name: "x" });
    expect(compactOutbox([update(B), del, last])).toEqual([last, del]);
  });

  it("een nooit verstuurde taak gaat nog steeds als één task.create (LST-0056)", () => {
    const out = compactOutbox([
      entry({ type: "task.create", task: task(A) }),
      update(B),
      deleteList(A),
      update(B, { name: "x" }),
    ]);
    expect(out.map((e) => e.type)).toEqual(["task.create", "todo_list.delete"]);
    expect(out[0]).toMatchObject({ task: { todoListId: B, name: "x" } });
  });

  it("nog eens samenvoegen verandert niets", () => {
    const steps = [
      update(B),
      deleteList(A),
      createList(C),
      update(C),
      deleteList(B, [TASK, OTHER]),
      update(C, { name: "x" }),
      entry({ type: "task.delete", taskId: TASK }),
    ];
    for (let n = 1; n <= steps.length; n += 1) {
      const once = compactOutbox(steps.slice(0, n));
      expect(compactOutbox(once)).toEqual(once);
    }
  });
});
