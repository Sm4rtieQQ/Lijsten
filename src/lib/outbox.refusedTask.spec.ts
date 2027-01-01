import { describe, expect, it } from "vitest";

import type { Task } from "../types/app";
import { SENDING, type OutboxEntry } from "../types/sync";
import { compactOutbox, createOutboxEntry, reviveLists } from "./outbox";
import { loadTaskQueue, saveTaskQueue, type StorageBackend } from "./storage";
import { flushOutbox } from "./sync";
import { fakeSupabase } from "./testing/fakeSupabase";
import { createId } from "./utils";

/** Een taak die geweigerd is omdat zijn lijst niet meer bestaat (LST-0114). */
const USER = createId();
const [A, B, T] = [createId(), createId(), createId()];
const T0 = "2027-01-01T09:00:00.000Z";

const task = (todoListId: string, name: string): Task => ({
  id: T,
  todoListId,
  name,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: T0,
  updatedAt: T0,
});
const refused = (entry: OutboxEntry, lastCode = "23503"): OutboxEntry => ({
  ...entry,
  attempts: 1,
  rejections: 1,
  lastError: "Geweigerd",
  lastCode,
});
const create = (list: string, name = "T") =>
  createOutboxEntry({ type: "task.create", task: task(list, name) });
const update = (list: string, name: string, fromTodoListId?: string) =>
  createOutboxEntry({
    type: "task.update",
    task: task(list, name),
    fromTodoListId,
  });
const remove = () => createOutboxEntry({ type: "task.delete", taskId: T });

/** Verstuurt de wachtrij naar een server die de taak misschien al heeft. */
async function flush(queue: OutboxEntry[], arrived: boolean) {
  const store = new Map<string, string>();
  const backend: StorageBackend = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
  const row = { id: T, owner_id: USER, todo_list_id: B, name: "T" };
  const server = fakeSupabase();
  if (arrived) server.seed("tasks", row);
  saveTaskQueue(USER, queue, backend);
  await flushOutbox(USER, server.client, backend, {
    queue: "tasks",
    retryParked: true,
  });
  expect(loadTaskQueue(USER, backend)).toEqual([]);
  return server
    .rows("tasks")
    .map(({ todo_list_id, name }) => ({ todo_list_id, name }));
}

describe.each([
  { name: "niet aangekomen", arrived: false, state: {} },
  // De lijst was intussen terug, en een herhaling kwam toch aan.
  { name: "aangekomen, app ging dicht", arrived: true, state: SENDING },
  {
    name: "geparkeerd, aangekomen, antwoord kwijt",
    arrived: true,
    state: { parkedAt: T0, rejections: 0 },
  },
])("geweigerde create, $name", ({ arrived, state }) => {
  const tried = (): OutboxEntry => ({
    ...refused(create(B)),
    ...state,
  });

  it("een latere wijziging komt aan", async () => {
    expect(await flush([tried(), update(B, "T2")], arrived)).toEqual([
      { todo_list_id: B, name: "T2" },
    ]);
  });

  it("een verhuizing komt aan", async () => {
    const queue = [tried(), update(A, "T2", B)];
    expect(await flush(queue, arrived)).toEqual([
      { todo_list_id: A, name: "T2" },
    ]);
  });

  it("gewijzigd en verwijderd: hij is overal weg", async () => {
    const queue = [tried(), update(A, "T2", B), remove()];
    expect(await flush(queue, arrived)).toEqual([]);
  });
});

it.each([
  ["nieuwe", () => create(B)],
  ["verhuisde", () => update(B, "T2", A)],
])(
  "een geweigerde %s taak: gemerkt zolang hij weer onderweg is",
  async (_, op) => {
    const store = new Map<string, string>();
    const backend: StorageBackend = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    };
    const during: OutboxEntry[] = [];
    const server = fakeSupabase({
      errorFor: () => {
        during.push(...loadTaskQueue(USER, backend));
        return { code: "23503", message: "fk" };
      },
    });
    saveTaskQueue(USER, [refused(op())], backend);
    await flushOutbox(USER, server.client, backend, { queue: "tasks" });
    expect(during).toMatchObject([{ ...SENDING, rejections: 1 }]);
    const [after] = loadTaskQueue(USER, backend);
    expect(after).toMatchObject({ lastCode: "23503", rejections: 2 });
    expect(after!.lastError).not.toBe(SENDING.lastError);
  },
);

it("een create met een andere weigering blijft ongewijzigd staan", () => {
  const queue = [refused(create(B), "42501"), update(A, "T2", B)];
  expect(compactOutbox(queue)).toEqual(queue);
});

describe("reviveLists", () => {
  const list = (id: string) => ({ id });
  const createList = ({ id }: { id: string }) =>
    ({
      type: "todo_list.create",
      todoList: { id, title: "L", createdAt: T0, updatedAt: T0 },
    }) as const;
  const parked = { ...refused(create(B)), parkedAt: T0 };
  const other = { ...refused(create(A), "23514"), parkedAt: T0 };

  it("de create van de lijst voorop, en alleen zijn taak mag weer weg", () => {
    const queue = [other, parked];
    const revived = reviveLists(queue, [list(A)], [list(B)], createList);
    expect([...revived.ids]).toEqual([B]);
    expect(revived.queue).toMatchObject([
      { type: "todo_list.create", todoList: { id: B }, attempts: 0 },
      other,
      { opId: parked.opId },
    ]);
    expect(revived.queue[2]).not.toHaveProperty("parkedAt");
    expect(revived.queue[2]).not.toHaveProperty("rejections");
  });

  it.each([
    ["staat nog op de server", [list(B)], [list(B)]],
    ["is hier niet meer bekend", [], []],
  ])("de lijst %s: er verandert niets", (_, server, local) => {
    const revived = reviveLists([parked], server, local, createList);
    expect(revived).toEqual({ ids: new Set(), queue: [parked] });
  });
});
