import { describe, expect, it } from "vitest";

import type { Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import { createOutboxEntry } from "./outbox";
import {
  loadQueue,
  loadTaskQueue,
  saveQueue,
  saveTaskQueue,
  type StorageBackend,
} from "./storage";
import {
  flushOutbox,
  pullTasksFromServer,
  pullTodoListsFromServer,
} from "./sync";
import { fakeSupabase } from "./testing/fakeSupabase";

/**
 * Takenlijsten in de taakwachtrij (LST-0050): de operaties op `todo_lists`,
 * `todo_list_id` op de taakrijen, een ontbrekende `todo_lists` (deploy-gat)
 * en de pull.
 */

const USER = "00000000-0000-4000-8000-0000000000e1";
const TASKS = { queue: "tasks" } as const;

function memoryStorage(): StorageBackend {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
}

const list = (id: string, patch: Partial<TodoList> = {}): TodoList => ({
  id,
  title: `Lijst ${id}`,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
  ...patch,
});

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  todoListId: "00000000-0000-4000-8000-0000000000b1",
  name: `Taak ${id}`,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
  ...patch,
});

const entry = (op: OutboxOpPayload): OutboxEntry => createOutboxEntry(op);

function queued(mem: StorageBackend, ...ops: OutboxOpPayload[]): void {
  saveTaskQueue(USER, ops.map(entry), mem);
}

describe("flushOutbox — takenlijsten (LST-0050)", () => {
  it("todo_list.create: idempotente upsert met owner_id en de tijden van het apparaat", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    queued(mem, {
      type: "todo_list.create",
      todoList: list("00000000-0000-4000-8000-0000000000b1"),
    });

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, syncedCount: 1 });
    expect(server.requests[0]).toMatchObject({
      table: "todo_lists",
      op: "upsert",
      options: { onConflict: "id", ignoreDuplicates: true },
    });
    expect(server.rows("todo_lists")).toEqual([
      {
        id: "00000000-0000-4000-8000-0000000000b1",
        owner_id: USER,
        title: "Lijst 00000000-0000-4000-8000-0000000000b1",
        created_at: "2026-12-07T09:00:00.000Z",
        updated_at: "2026-12-07T09:00:00.000Z",
      },
    ]);
  });

  it("23505 op todo_lists_pkey telt als verstuurd", async () => {
    const server = fakeSupabase({
      errorFor: (r) =>
        r.op === "upsert"
          ? {
              code: "23505",
              message:
                'duplicate key value violates unique constraint "todo_lists_pkey"',
            }
          : null,
    });
    const mem = memoryStorage();
    queued(mem, {
      type: "todo_list.create",
      todoList: list("00000000-0000-4000-8000-0000000000b1"),
    });

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, syncedCount: 1, queuedCount: 0 });
  });

  it("todo_list.update schrijft titel en updated_at, op id én eigenaar", async () => {
    const server = fakeSupabase();
    server.seed("todo_lists", {
      id: "00000000-0000-4000-8000-0000000000b1",
      owner_id: USER,
      title: "oud",
    });
    server.seed("todo_lists", {
      id: "00000000-0000-4000-8000-0000000000b2",
      owner_id: "00000000-0000-4000-8000-0000000000e2",
      title: "00000000-0000-4000-8000-0000000000d2",
    });
    const mem = memoryStorage();
    queued(mem, {
      type: "todo_list.update",
      todoList: list("00000000-0000-4000-8000-0000000000b1", {
        title: "nieuw",
        updatedAt: "2026-12-07T10:00:00.000Z",
      }),
    });

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.requests[0]).toMatchObject({
      table: "todo_lists",
      op: "update",
      patch: { title: "nieuw", updated_at: "2026-12-07T10:00:00.000Z" },
      filters: [
        ["id", "eq", "00000000-0000-4000-8000-0000000000b1"],
        ["owner_id", "eq", USER],
      ],
    });
  });

  it("todo_list.delete verwijdert alleen die lijst van de eigenaar", async () => {
    const server = fakeSupabase();
    server.seed("todo_lists", {
      id: "00000000-0000-4000-8000-0000000000b1",
      owner_id: USER,
    });
    const mem = memoryStorage();
    queued(mem, {
      type: "todo_list.delete",
      todoListId: "00000000-0000-4000-8000-0000000000b1",
    });

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.requests[0]).toMatchObject({
      table: "todo_lists",
      op: "delete",
      filters: [
        ["id", "eq", "00000000-0000-4000-8000-0000000000b1"],
        ["owner_id", "eq", USER],
      ],
    });
    expect(server.rows("todo_lists")).toEqual([]);
  });

  it("todo_list.reorder gaat in één request via reorder_todo_lists", async () => {
    const server = fakeSupabase();
    for (const id of [
      "00000000-0000-4000-8000-0000000000d1",
      "00000000-0000-4000-8000-0000000000d2",
    ]) {
      server.seed("todo_lists", { id, owner_id: USER, position: 0 });
    }
    const mem = memoryStorage();
    queued(mem, {
      type: "todo_list.reorder",
      todoListIds: [
        "00000000-0000-4000-8000-0000000000d2",
        "00000000-0000-4000-8000-0000000000d1",
      ],
    });

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({
      op: "rpc",
      table: "reorder_todo_lists",
      args: {
        p_todo_list_ids: [
          "00000000-0000-4000-8000-0000000000d2",
          "00000000-0000-4000-8000-0000000000d1",
        ],
      },
    });
    expect(
      Object.fromEntries(
        server.rows("todo_lists").map((r) => [r.id, r.position]),
      ),
    ).toEqual({
      ["00000000-0000-4000-8000-0000000000d2"]: 0,
      ["00000000-0000-4000-8000-0000000000d1"]: 1,
    });
  });

  it("ontbreekt reorder_todo_lists, dan één update per lijst op id én eigenaar", async () => {
    const server = fakeSupabase({ missingFunctions: ["reorder_todo_lists"] });
    for (const id of [
      "00000000-0000-4000-8000-0000000000d1",
      "00000000-0000-4000-8000-0000000000d2",
    ]) {
      server.seed("todo_lists", { id, owner_id: USER });
    }
    const mem = memoryStorage();
    queued(mem, {
      type: "todo_list.reorder",
      todoListIds: [
        "00000000-0000-4000-8000-0000000000d2",
        "00000000-0000-4000-8000-0000000000d1",
      ],
    });

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result.ok).toBe(true);
    expect(server.requests.map((r) => `${r.op}:${r.table}`)).toEqual([
      "rpc:reorder_todo_lists",
      "update:todo_lists",
      "update:todo_lists",
    ]);
    expect(server.requests[1]!.filters).toContainEqual([
      "owner_id",
      "eq",
      USER,
    ]);
  });

  it("task.create en task.update schrijven todo_list_id (verhuizen = een update)", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    queued(
      mem,
      {
        type: "todo_list.create",
        todoList: list("00000000-0000-4000-8000-0000000000b1"),
      },
      {
        type: "task.create",
        task: task("00000000-0000-4000-8000-0000000000a1"),
      },
    );
    await flushOutbox(USER, server.client, mem, TASKS);
    expect(server.rows("tasks")[0]).toMatchObject({
      id: "00000000-0000-4000-8000-0000000000a1",
      todo_list_id: "00000000-0000-4000-8000-0000000000b1",
    });

    queued(mem, {
      type: "task.update",
      task: task("00000000-0000-4000-8000-0000000000a1", {
        todoListId: "00000000-0000-4000-8000-0000000000b2",
      }),
    });
    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.requests.at(-1)).toMatchObject({
      table: "tasks",
      op: "update",
      patch: expect.objectContaining({
        todo_list_id: "00000000-0000-4000-8000-0000000000b2",
      }),
    });
  });

  it("FIFO: de lijst gaat vóór de taken die erin staan", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    queued(
      mem,
      {
        type: "todo_list.create",
        todoList: list("00000000-0000-4000-8000-0000000000b1"),
      },
      {
        type: "task.create",
        task: task("00000000-0000-4000-8000-0000000000a1"),
      },
      {
        type: "task.create",
        task: task("00000000-0000-4000-8000-0000000000a2"),
      },
    );

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.requests.map((r) => `${r.op}:${r.table}`)).toEqual([
      "upsert:todo_lists",
      "upsert:tasks",
    ]);
  });
});

describe("zonder todo_lists-tabel (deploy-gat, LST-0050)", () => {
  it("de takenlijst-operaties wachten ongemarkeerd; de lijstenwachtrij synchroniseert gewoon", async () => {
    const server = fakeSupabase({ missingTables: ["todo_lists"] });
    const mem = memoryStorage();
    queued(
      mem,
      {
        type: "todo_list.create",
        todoList: list("00000000-0000-4000-8000-0000000000b1"),
      },
      {
        type: "task.create",
        task: task("00000000-0000-4000-8000-0000000000a1"),
      },
    );
    saveQueue(
      USER,
      [
        entry({
          type: "list.create",
          listId: "00000000-0000-4000-8000-0000000000d4",
          title: "Boodschappen",
        }),
      ],
      mem,
    );

    const lists = await flushOutbox(USER, server.client, mem);
    const tasks = await flushOutbox(USER, server.client, mem, TASKS);

    expect(lists).toMatchObject({ ok: true, queuedCount: 0 });
    expect(loadQueue(USER, mem)).toEqual([]);
    expect(tasks).toMatchObject({
      ok: true,
      error: null,
      missingTable: true,
      parkedCount: 0,
    });
    const waiting = loadTaskQueue(USER, mem);
    expect(waiting.map((e) => e.type)).toEqual([
      "todo_list.create",
      "task.create",
    ]);
    expect(waiting.every((e) => e.attempts === 0 && !e.parkedAt)).toBe(true);
  });
});

describe("pullTodoListsFromServer", () => {
  it("haalt de lijsten van de eigenaar op volgorde (position, nieuwste eerst)", async () => {
    const server = fakeSupabase();
    server.seed("todo_lists", {
      id: "00000000-0000-4000-8000-0000000000d1",
      owner_id: USER,
      title: "00000000-0000-4000-8000-0000000000d1",
      position: 1,
      created_at: "2026-12-01T00:00:00.000Z",
      updated_at: "2026-12-02T00:00:00.000Z",
    });
    server.seed("todo_lists", {
      id: "00000000-0000-4000-8000-0000000000d2",
      owner_id: USER,
      title: "00000000-0000-4000-8000-0000000000d2",
      position: 0,
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    });
    server.seed("todo_lists", {
      id: "00000000-0000-4000-8000-0000000000d3",
      owner_id: "00000000-0000-4000-8000-0000000000e2",
      title: "00000000-0000-4000-8000-0000000000d3",
      position: 0,
      created_at: "2026-12-03T00:00:00.000Z",
      updated_at: "2026-12-03T00:00:00.000Z",
    });

    const result = await pullTodoListsFromServer(USER, server.client);

    expect(result.error).toBeNull();
    expect(result.missingTable).toBe(false);
    expect(server.requests[0]).toMatchObject({
      table: "todo_lists",
      op: "select",
      filters: [["owner_id", "eq", USER]],
    });
    expect(result.data).toEqual([
      {
        id: "00000000-0000-4000-8000-0000000000d2",
        title: "00000000-0000-4000-8000-0000000000d2",
        createdAt: "2026-12-03T00:00:00.000Z",
        updatedAt: "2026-12-03T00:00:00.000Z",
      },
      {
        id: "00000000-0000-4000-8000-0000000000d1",
        title: "00000000-0000-4000-8000-0000000000d1",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      },
    ]);
  });

  it("zonder todo_lists-tabel: stil overslaan, geen fout", async () => {
    const server = fakeSupabase({ missingTables: ["todo_lists"] });
    const result = await pullTodoListsFromServer(USER, server.client);
    expect(result).toEqual({ data: [], error: null, missingTable: true });
  });

  it("geen verbinding: een leesbare fout, nooit een rejection", async () => {
    const server = fakeSupabase({ offline: () => true });
    const result = await pullTodoListsFromServer(USER, server.client);
    expect(result.data).toEqual([]);
    expect(result.error).toEqual(expect.any(String));
    expect(result.missingTable).toBe(false);
  });

  it("de taak-pull neemt todo_list_id mee", async () => {
    const server = fakeSupabase();
    server.seed("tasks", {
      id: "00000000-0000-4000-8000-0000000000a1",
      owner_id: USER,
      todo_list_id: "00000000-0000-4000-8000-0000000000b1",
      name: "t",
      description: null,
      planned_date: null,
      position: 0,
      completed_at: null,
      completed_on: null,
      created_at: "2026-12-07T09:00:00.000Z",
      updated_at: "2026-12-07T09:00:00.000Z",
    });
    const result = await pullTasksFromServer(USER, server.client, "2026-12-07");
    expect(result.data[0]).toMatchObject({
      id: "00000000-0000-4000-8000-0000000000a1",
      todoListId: "00000000-0000-4000-8000-0000000000b1",
    });
  });
});
