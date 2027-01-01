import { describe, expect, it } from "vitest";

import type { ListItem, Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import { createOutboxEntry, UNKNOWN_OPERATION_CODE } from "./outbox";
import { loadQueue, saveQueue, type StorageBackend } from "./storage";
import { flushOutbox } from "./sync";
import { fakeSupabase, type FakeRequest } from "./testing/fakeSupabase";

/**
 * Het exacte request per operatietype (LST-0064): tabel, filters en kolommen,
 * ook van de terugval zonder `reorder_*`-functie, en wat er met een onbekend
 * type gebeurt.
 */

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const USER = uuid(900);
const LIST = uuid(1);
const A = uuid(11);
const B = uuid(12);
const AT = "2026-12-07T09:00:00.000Z";

const ITEM: ListItem = {
  id: A,
  listId: LIST,
  text: "Melk",
  done: true,
  position: 3,
  createdAt: AT,
};
const TASK: Task = {
  id: A,
  todoListId: LIST,
  name: "Bellen",
  description: "Om 9 uur",
  plannedDate: "2026-12-08",
  position: 2,
  completedAt: null,
  completedOn: null,
  createdAt: AT,
  updatedAt: AT,
};
const TODO_LIST: TodoList = {
  id: LIST,
  title: "Werk",
  createdAt: AT,
  updatedAt: AT,
};

function memoryStorage(): StorageBackend {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
}

/** Verstuurt één operatie en geeft de requests terug, zonder het `signal`. */
async function requestsFor(op: OutboxOpPayload, missingFunctions?: string[]) {
  const server = fakeSupabase(missingFunctions ? { missingFunctions } : {});
  const mem = memoryStorage();
  saveQueue(USER, [createOutboxEntry(op)], mem);
  const result = await flushOutbox(USER, server.client, mem);
  expect(result).toMatchObject({ ok: true, syncedCount: 1, queuedCount: 0 });
  return server.requests.map(({ signal, ...request }: FakeRequest) => {
    expect(signal).toBeInstanceOf(AbortSignal);
    return request;
  });
}

const owned = (id: string) => [
  ["id", "eq", id],
  ["owner_id", "eq", USER],
];

describe("het request per operatietype", () => {
  it.each<[OutboxOpPayload, object]>([
    [
      { type: "list.update", listId: LIST, title: "Nieuw" },
      {
        table: "lists",
        op: "update",
        patch: { title: "Nieuw" },
        filters: owned(LIST),
      },
    ],
    [
      { type: "list.delete", listId: LIST },
      { table: "lists", op: "delete", filters: owned(LIST) },
    ],
    [
      { type: "item.update", item: ITEM },
      {
        table: "list_items",
        op: "update",
        patch: { text: "Melk", done: true, position: 3 },
        filters: [
          ["id", "eq", A],
          ["list_id", "eq", LIST],
        ],
      },
    ],
    [
      { type: "item.delete", itemId: A, listId: LIST },
      {
        table: "list_items",
        op: "delete",
        // Ook op de lijst, net als de gebundelde delete (defense in depth).
        filters: [
          ["id", "eq", A],
          ["list_id", "eq", LIST],
        ],
      },
    ],
    [
      { type: "task.update", task: TASK },
      {
        table: "tasks",
        op: "update",
        patch: {
          todo_list_id: LIST,
          name: "Bellen",
          description: "Om 9 uur",
          planned_date: "2026-12-08",
          position: 2,
          completed_at: null,
          completed_on: null,
          updated_at: AT,
        },
        filters: owned(A),
      },
    ],
    [
      { type: "task.delete", taskId: A },
      { table: "tasks", op: "delete", filters: owned(A) },
    ],
    [
      { type: "todo_list.update", todoList: TODO_LIST },
      {
        table: "todo_lists",
        op: "update",
        patch: { title: "Werk", updated_at: AT },
        filters: owned(LIST),
      },
    ],
    [
      { type: "todo_list.delete", todoListId: LIST },
      { table: "todo_lists", op: "delete", filters: owned(LIST) },
    ],
  ])("$type", async (op, request) => {
    expect(await requestsFor(op)).toEqual([{ rows: [], ...request }]);
  });

  it.each<[OutboxOpPayload, string, object]>([
    [
      { type: "list.create", listId: LIST, title: "Boodschappen" },
      "lists",
      { id: LIST, owner_id: USER, title: "Boodschappen" },
    ],
    [
      { type: "todo_list.create", todoList: TODO_LIST },
      "todo_lists",
      {
        id: LIST,
        owner_id: USER,
        title: "Werk",
        created_at: AT,
        updated_at: AT,
      },
    ],
  ])("$type laat een bestaande rij staan", async (op, table, row) => {
    expect(await requestsFor(op)).toEqual([
      {
        table,
        op: "upsert",
        rows: [row],
        options: { onConflict: "id", ignoreDuplicates: true },
        filters: [],
      },
    ]);
  });
});

describe("een volgorde", () => {
  const cases: Array<[OutboxOpPayload, string, object, string, string[]]> = [
    [
      { type: "list.reorder", listIds: [B, A] },
      "reorder_lists",
      { p_list_ids: [B, A] },
      "lists",
      ["owner_id", USER],
    ],
    [
      { type: "item.reorder", listId: LIST, itemIds: [B, A] },
      "reorder_items",
      { p_list_id: LIST, p_item_ids: [B, A] },
      "list_items",
      ["list_id", LIST],
    ],
    [
      { type: "task.reorder", todoListId: LIST, taskIds: [B, A] },
      "reorder_tasks",
      { p_task_ids: [B, A] },
      "tasks",
      ["owner_id", USER],
    ],
    [
      { type: "todo_list.reorder", todoListIds: [B, A] },
      "reorder_todo_lists",
      { p_todo_list_ids: [B, A] },
      "todo_lists",
      ["owner_id", USER],
    ],
  ];

  it.each(cases)("$type gaat als één aanroep", async (op, fn, args) => {
    expect(await requestsFor(op)).toEqual([
      { table: fn, op: "rpc", rows: [], filters: [], args },
    ]);
  });

  it.each(cases)(
    "$type zonder functie: één update per rij",
    async (op, fn, _args, table, [column, value]) => {
      const [rpc, ...updates] = await requestsFor(op, [fn]);
      expect(rpc).toMatchObject({ table: fn, op: "rpc" });
      expect(updates).toEqual(
        [B, A].map((id, position) => ({
          table,
          op: "update",
          rows: [],
          patch: { position },
          filters: [
            ["id", "eq", id],
            [column, "eq", value],
          ],
        })),
      );
    },
  );
});

describe("een onbekend operatietype", () => {
  // Ook namen die elk object al heeft: die zijn geen operatie.
  it.each(["note.create", "toString", "constructor", "__proto__"])(
    "%s: geweigerd zonder request, en hij blijft staan",
    async (type) => {
      const server = fakeSupabase();
      const mem = memoryStorage();
      const known = createOutboxEntry({ type: "list.delete", listId: LIST });
      saveQueue(USER, [{ ...known, type } as unknown as OutboxEntry], mem);

      const result = await flushOutbox(USER, server.client, mem);

      expect(result).toMatchObject({ ok: false, syncedCount: 0 });
      expect(server.requests).toEqual([]);
      expect(loadQueue(USER, mem)).toMatchObject([
        { type, attempts: 1, lastCode: UNKNOWN_OPERATION_CODE },
      ]);
    },
  );
});
