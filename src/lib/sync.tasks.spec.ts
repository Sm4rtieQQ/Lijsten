import { describe, expect, it } from "vitest";

import type { Task } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import { createOutboxEntry, PARK_AFTER_ATTEMPTS } from "./outbox";
import {
  loadQueue,
  loadTaskQueue,
  loadTaskSyncMeta,
  loadSyncMeta,
  saveQueue,
  saveTaskQueue,
  type StorageBackend,
} from "./storage";
import {
  TASK_WINDOW_DAYS,
  flushOutbox,
  pullTasksForDay,
  pullTasksFromServer,
} from "./sync";
import { fakeSupabase, type FakeRequest } from "./testing/fakeSupabase";

/**
 * De taakwachtrij door de gedeelde flush-engine (LST-0039): idempotente
 * creates, bundelen, samenvoegen, reorder met terugval, een ontbrekende
 * `tasks`-tabel (deploy-gat) en de begrensde pull.
 */

const USER = "user-a";
const TASKS = { queue: "tasks" } as const;

function memoryStorage(): StorageBackend {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
}

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  todoListId: "L1",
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

const writes = (requests: FakeRequest[]) =>
  requests.filter((r) => r.op !== "select");

describe("flushOutbox — taakoperaties (LST-0039)", () => {
  it("task.create: idempotente upsert met owner_id en alle kolommen", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    const T = task("T1", {
      description: "Om 9 uur",
      plannedDate: "2026-12-08",
      position: -1,
    });
    queued(mem, { type: "task.create", task: T });

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, syncedCount: 1, queuedCount: 0 });
    expect(server.requests[0]).toMatchObject({
      table: "tasks",
      op: "upsert",
      options: { onConflict: "id", ignoreDuplicates: true },
    });
    expect(server.rows("tasks")).toEqual([
      {
        id: "T1",
        owner_id: USER,
        todo_list_id: "L1",
        name: "Taak T1",
        description: "Om 9 uur",
        planned_date: "2026-12-08",
        position: -1,
        completed_at: null,
        completed_on: null,
        created_at: "2026-12-07T09:00:00.000Z",
        updated_at: "2026-12-07T09:00:00.000Z",
      },
    ]);
    expect(loadTaskQueue(USER, mem)).toEqual([]);
  });

  it("een task.create die al op de server staat slaagt zonder hem te overschrijven", async () => {
    const server = fakeSupabase();
    server.seed("tasks", { id: "T1", owner_id: USER, name: "al daar" });
    const mem = memoryStorage();
    queued(mem, { type: "task.create", task: task("T1") });

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result.ok).toBe(true);
    expect(server.rows("tasks")[0]).toMatchObject({ name: "al daar" });
  });

  it("23505 op tasks_pkey telt als verstuurd (een eerdere poging kwam aan)", async () => {
    const server = fakeSupabase({
      errorFor: (r) =>
        r.op === "upsert"
          ? {
              code: "23505",
              message:
                'duplicate key value violates unique constraint "tasks_pkey"',
            }
          : null,
    });
    const mem = memoryStorage();
    queued(mem, { type: "task.create", task: task("T1") });

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, queuedCount: 0 });
  });

  it("opeenvolgende creates gaan als één insert, opeenvolgende deletes als één delete met id- en eigenaarfilter", async () => {
    const server = fakeSupabase();
    server.seed("tasks", { id: "D1", owner_id: USER });
    server.seed("tasks", { id: "D2", owner_id: USER });
    server.seed("tasks", { id: "X", owner_id: "someone-else" });
    const mem = memoryStorage();
    queued(
      mem,
      { type: "task.create", task: task("A") },
      { type: "task.create", task: task("B") },
      { type: "task.delete", taskId: "D1" },
      { type: "task.delete", taskId: "D2" },
    );

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, syncedCount: 4 });
    expect(writes(server.requests).map((r) => r.op)).toEqual([
      "upsert",
      "delete",
    ]);
    expect(server.requests[1]!.filters).toEqual([
      ["id", "in", ["D1", "D2"]],
      ["owner_id", "eq", USER],
    ]);
    expect(
      server
        .rows("tasks")
        .map((r) => r.id)
        .sort(),
    ).toEqual(["A", "B", "X"]);
  });

  it("task.update schrijft alle bewerkbare kolommen, op id én eigenaar", async () => {
    const server = fakeSupabase();
    server.seed("tasks", { id: "T1", owner_id: USER, name: "oud" });
    const mem = memoryStorage();
    queued(mem, {
      type: "task.update",
      task: task("T1", {
        name: "nieuw",
        description: "d",
        plannedDate: "2026-12-09",
        position: 3,
        completedAt: "2026-12-07T21:15:00.000Z",
        completedOn: "2026-12-07",
        updatedAt: "2026-12-07T21:15:00.000Z",
      }),
    });

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.requests[0]!.filters).toEqual([
      ["id", "eq", "T1"],
      ["owner_id", "eq", USER],
    ]);
    expect(server.requests[0]!.patch).toEqual({
      todo_list_id: "L1",
      name: "nieuw",
      description: "d",
      planned_date: "2026-12-09",
      position: 3,
      completed_at: "2026-12-07T21:15:00.000Z",
      completed_on: "2026-12-07",
      updated_at: "2026-12-07T21:15:00.000Z",
    });
  });

  it("task.delete verwijdert alleen die taak van de eigenaar", async () => {
    const server = fakeSupabase();
    server.seed("tasks", { id: "T1", owner_id: USER });
    server.seed("tasks", { id: "T2", owner_id: USER });
    const mem = memoryStorage();
    queued(mem, { type: "task.delete", taskId: "T1" });

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.requests[0]!.filters).toEqual([
      ["id", "eq", "T1"],
      ["owner_id", "eq", USER],
    ]);
    expect(server.rows("tasks").map((r) => r.id)).toEqual(["T2"]);
  });

  it("task.reorder gaat in één request via reorder_tasks", async () => {
    const server = fakeSupabase();
    for (const id of ["A", "B", "C"]) {
      server.seed("tasks", { id, owner_id: USER, position: 0 });
    }
    const mem = memoryStorage();
    queued(mem, {
      type: "task.reorder",
      todoListId: "L1",
      taskIds: ["C", "A", "B"],
    });

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({
      op: "rpc",
      table: "reorder_tasks",
      args: { p_task_ids: ["C", "A", "B"] },
    });
    expect(
      Object.fromEntries(server.rows("tasks").map((r) => [r.id, r.position])),
    ).toEqual({ C: 0, A: 1, B: 2 });
  });

  it("ontbreekt reorder_tasks, dan één update per taak; reorder_lists blijft de functie gebruiken", async () => {
    const server = fakeSupabase({ missingFunctions: ["reorder_tasks"] });
    for (const id of ["A", "B"]) server.seed("tasks", { id, owner_id: USER });
    const mem = memoryStorage();
    queued(mem, {
      type: "task.reorder",
      todoListId: "L1",
      taskIds: ["B", "A"],
    });
    saveQueue(
      USER,
      [entry({ type: "list.reorder", listIds: ["L2", "L1"] })],
      mem,
    );

    const tasks = await flushOutbox(USER, server.client, mem, TASKS);
    const lists = await flushOutbox(USER, server.client, mem);

    expect(tasks.ok && lists.ok).toBe(true);
    expect(server.requests.map((r) => `${r.op}:${r.table}`)).toEqual([
      "rpc:reorder_tasks",
      "update:tasks",
      "update:tasks",
      "rpc:reorder_lists",
    ]);
    expect(
      Object.fromEntries(server.rows("tasks").map((r) => [r.id, r.position])),
    ).toEqual({ B: 0, A: 1 });
  });

  it("samenvoegen vóór het versturen: create + update → één upsert met de eindstand", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    queued(
      mem,
      { type: "task.create", task: task("T1") },
      { type: "task.update", task: task("T1", { name: "eind" }) },
    );

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result.syncedCount).toBe(1);
    expect(server.requests).toHaveLength(1);
    expect(server.rows("tasks")[0]).toMatchObject({ name: "eind" });
  });

  it("een blijvend geweigerde taakoperatie wordt na drie keer geparkeerd; de rest gaat door", async () => {
    const server = fakeSupabase({
      errorFor: (r) =>
        r.op === "update"
          ? { code: "23514", message: "violates check constraint" }
          : null,
    });
    const mem = memoryStorage();
    queued(
      mem,
      { type: "task.update", task: task("BAD") },
      { type: "task.create", task: task("OK") },
    );

    for (let i = 0; i < PARK_AFTER_ATTEMPTS; i += 1) {
      await flushOutbox(USER, server.client, mem, TASKS);
    }

    const [parked, ...rest] = loadTaskQueue(USER, mem);
    expect(parked).toMatchObject({ type: "task.update", lastCode: "23514" });
    expect(parked!.parkedAt).toBeTypeOf("string");
    expect(rest).toEqual([]);
    expect(server.rows("tasks").map((r) => r.id)).toEqual(["OK"]);
  });

  it("de taakwachtrij raakt de lijstenwachtrij en de lijsten-sync-meta niet", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    const listOp = entry({ type: "list.delete", listId: "L1" });
    saveQueue(USER, [listOp], mem);
    queued(mem, { type: "task.create", task: task("T1") });

    await flushOutbox(USER, server.client, mem, TASKS);

    expect(loadQueue(USER, mem)).toEqual([listOp]);
    expect(loadSyncMeta(USER, mem).lastSyncedAt).toBeNull();
    expect(loadTaskSyncMeta(USER, mem).lastSyncedAt).toBeTypeOf("string");
  });
});

describe("flushOutbox — zonder tasks-tabel (deploy-gat, LST-0039)", () => {
  it("taakoperaties blijven ongemarkeerd in de wachtrij: geen fout, geen weigering, nooit geparkeerd", async () => {
    const server = fakeSupabase({ missingTables: ["tasks"] });
    const mem = memoryStorage();
    queued(
      mem,
      { type: "task.create", task: task("A") },
      { type: "task.update", task: task("B") },
    );
    const before = loadTaskQueue(USER, mem);

    for (let i = 0; i < PARK_AFTER_ATTEMPTS + 2; i += 1) {
      const result = await flushOutbox(USER, server.client, mem, TASKS);
      expect(result).toMatchObject({
        ok: true,
        error: null,
        missingTable: true,
        syncedCount: 0,
        parkedCount: 0,
        queuedCount: 2,
      });
    }

    // Eén request per flush: alleen de kop wordt geprobeerd.
    expect(server.requests).toHaveLength(PARK_AFTER_ATTEMPTS + 2);
    expect(loadTaskQueue(USER, mem)).toEqual(before);
    expect(loadTaskSyncMeta(USER, mem)).toEqual({
      lastSyncedAt: null,
      lastError: null,
    });
  });

  it("ook 42P01 (undefined_table) telt als ontbrekende tabel", async () => {
    const server = fakeSupabase({
      errorFor: () => ({
        code: "42P01",
        message: 'relation "tasks" does not exist',
      }),
    });
    const mem = memoryStorage();
    queued(mem, { type: "task.delete", taskId: "A" });

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, missingTable: true });
    expect(loadTaskQueue(USER, mem)[0]).toMatchObject({
      attempts: 0,
      lastError: null,
    });
  });

  it("een reorder zonder tabel én zonder functie wacht ook (terugval stuit op PGRST205)", async () => {
    const server = fakeSupabase({
      missingTables: ["tasks"],
      missingFunctions: ["reorder_tasks"],
    });
    const mem = memoryStorage();
    queued(mem, { type: "task.reorder", todoListId: "L1", taskIds: ["A"] });

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({ ok: true, missingTable: true });
    expect(loadTaskQueue(USER, mem)[0]).toMatchObject({ attempts: 0 });
  });

  it("zodra de tabel er is, gaan de wachtende operaties gewoon weg", async () => {
    let missing = true;
    const server = fakeSupabase({
      errorFor: (r) =>
        missing && r.table === "tasks"
          ? { code: "PGRST205", message: "Could not find the table" }
          : null,
    });
    const mem = memoryStorage();
    queued(mem, { type: "task.create", task: task("A") });

    await flushOutbox(USER, server.client, mem, TASKS);
    missing = false;
    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result).toMatchObject({
      ok: true,
      missingTable: false,
      queuedCount: 0,
    });
  });

  it("de lijstenwachtrij behandelt een ontbrekende tabel gewoon als fout", async () => {
    const server = fakeSupabase({ missingTables: ["lists"] });
    const mem = memoryStorage();
    saveQueue(USER, [entry({ type: "list.delete", listId: "L1" })], mem);

    const result = await flushOutbox(USER, server.client, mem);

    expect(result.ok).toBe(false);
    expect(loadQueue(USER, mem)[0]).toMatchObject({ attempts: 1 });
  });
});

describe("flushOutbox — onbekend operatietype telt niet als verstuurd (LST-0039)", () => {
  /** Zoals een nieuwere app-versie hem in een gedeelde wachtrij kan zetten. */
  const unknown = (): OutboxEntry =>
    ({
      ...entry({ type: "list.delete", listId: "L1" }),
      type: "list.archive",
    }) as unknown as OutboxEntry;

  it("blijft in de wachtrij, gemarkeerd als gefaald, en wordt na drie weigeringen geparkeerd", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    const odd = unknown();
    saveQueue(USER, [odd], mem);

    const first = await flushOutbox(USER, server.client, mem);
    expect(first.ok).toBe(false);
    expect(loadQueue(USER, mem)).toHaveLength(1);
    expect(loadQueue(USER, mem)[0]).toMatchObject({
      opId: odd.opId,
      attempts: 1,
      rejections: 1,
    });

    for (let i = 1; i < PARK_AFTER_ATTEMPTS; i += 1) {
      await flushOutbox(USER, server.client, mem);
    }
    expect(loadQueue(USER, mem)[0]!.parkedAt).toBeTypeOf("string");
    expect(server.requests).toEqual([]); // nooit iets naar de server gestuurd
  });

  it("ook in de taakwachtrij", async () => {
    const server = fakeSupabase();
    const mem = memoryStorage();
    saveTaskQueue(USER, [unknown()], mem);

    const result = await flushOutbox(USER, server.client, mem, TASKS);

    expect(result.ok).toBe(false);
    expect(loadTaskQueue(USER, mem)).toHaveLength(1);
  });
});

describe("pullTasksFromServer — begrensde pull (LST-0039)", () => {
  const TODAY = "2026-12-07";
  const cutoff = "2026-09-08"; // vandaag − 90

  function seeded() {
    const server = fakeSupabase();
    const row = (id: string, completedOn: string | null, owner = USER) => ({
      id,
      owner_id: owner,
      name: id,
      description: null,
      planned_date: null,
      position: 0,
      completed_at: completedOn ? `${completedOn}T12:00:00.000Z` : null,
      completed_on: completedOn,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-02T00:00:00.000Z",
    });
    server.seed("tasks", row("open", null));
    server.seed("tasks", row("recent", "2026-12-01"));
    server.seed("tasks", row("edge", cutoff));
    server.seed("tasks", row("old", "2026-09-07"));
    server.seed("tasks", row("other", null, "someone-else"));
    return server;
  }

  it("haalt alle open taken plus de afgeronde van de laatste 90 dagen, alleen van de eigenaar", async () => {
    expect(TASK_WINDOW_DAYS).toBe(90);
    const server = seeded();

    const result = await pullTasksFromServer(USER, server.client, TODAY);

    expect(result.error).toBeNull();
    expect(result.missingTable).toBe(false);
    expect(result.data.map((t) => t.id).sort()).toEqual([
      "edge",
      "open",
      "recent",
    ]);
    expect(server.requests[0]).toMatchObject({
      filters: [["owner_id", "eq", USER]],
      or: `completed_on.is.null,completed_on.gte.${cutoff}`,
    });
    expect(result.data.find((t) => t.id === "recent")).toEqual({
      id: "recent",
      name: "recent",
      description: null,
      plannedDate: null,
      position: 0,
      completedAt: "2026-12-01T12:00:00.000Z",
      completedOn: "2026-12-01",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    });
  });

  it("zonder tasks-tabel: stil overslaan, geen fout", async () => {
    const server = fakeSupabase({ missingTables: ["tasks"] });

    const result = await pullTasksFromServer(USER, server.client, TODAY);

    expect(result).toEqual({ data: [], error: null, missingTable: true });
  });

  it("geen verbinding: een leesbare fout, nooit een rejection", async () => {
    const server = fakeSupabase({ offline: () => true });

    const result = await pullTasksFromServer(USER, server.client, TODAY);

    expect(result.error).toBeTypeOf("string");
    expect(result.missingTable).toBe(false);
  });

  it("pullTasksForDay haalt de afgeronde taken van één oudere dag", async () => {
    const server = seeded();

    const result = await pullTasksForDay(USER, server.client, "2026-09-07");

    expect(result.data.map((t) => t.id)).toEqual(["old"]);
    expect(server.requests[0]!.filters).toEqual([
      ["owner_id", "eq", USER],
      ["completed_on", "eq", "2026-09-07"],
    ]);
  });
});
