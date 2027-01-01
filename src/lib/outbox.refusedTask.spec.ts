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
const refused = (entry: OutboxEntry, lastCode = "42501"): OutboxEntry => ({
  ...entry,
  attempts: 1,
  rejections: 1,
  lastError: "Geweigerd",
  lastCode,
  refusedOnly: entry.type === "task.create" || undefined,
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
  // Het andere apparaat verhuisde hem en verwijderde toen zijn eerste lijst.
  {
    name: "aangekomen, antwoord kwijt, daarna geweigerd",
    arrived: true,
    state: { attempts: 2, refusedOnly: undefined },
  },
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
  ["nieuwe", () => refused(create(B)), 1],
  ["verhuisde", () => refused(update(B, "T2", A)), 1],
  // In een bundel geweigerd, of zijn lijst komt terug (`reviveLists`).
  [
    "nieuwe, zonder telling",
    () => ({ ...refused(create(B)), rejections: 0 }),
    0,
  ],
])(
  "een geweigerde taak (%s): gemerkt zolang hij weer onderweg is",
  async (_, op, rejections) => {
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
        return { code: "42501", message: "rls" };
      },
    });
    saveTaskQueue(USER, [op()], backend);
    await flushOutbox(USER, server.client, backend, { queue: "tasks" });
    expect(during).toMatchObject([{ ...SENDING, rejections }]);
    const [after] = loadTaskQueue(USER, backend);
    expect(after).toMatchObject({
      lastCode: "42501",
      rejections: rejections + 1,
    });
    expect(after!.lastError).not.toBe(SENDING.lastError);
  },
);

it.each([
  ["nieuwe taak", () => create(B)],
  ["al eens geweigerde", () => refused(create(B))],
])(
  "%s: app dicht tijdens versturen, daarna geweigerd: een latere wijziging wacht",
  async (_, op) => {
    const store = new Map<string, string>();
    const backend: StorageBackend = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    };
    const { client } = fakeSupabase({
      errorFor: () => ({ code: "42501", message: "rls" }),
    });
    saveTaskQueue(USER, [{ ...op(), ...SENDING }], backend);
    await flushOutbox(USER, client, backend, { queue: "tasks" });
    const queue = [...loadTaskQueue(USER, backend), update(A, "T2", B)];
    expect(queue[0]).toMatchObject({ lastCode: "42501" });
    expect(compactOutbox(queue)).toEqual(queue);
  },
);

it("een poging met onbekende afloop telt mee, ook als de opslag vol is", async () => {
  const store = new Map<string, string>();
  let limit = Infinity;
  const backend: StorageBackend = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      if (key.includes("task-queue") && value.length > limit)
        throw new DOMException("", "QuotaExceededError");
      store.set(key, value);
    },
    removeItem: (key) => void store.delete(key),
  };
  const rls = { code: "42501", message: "rls" };
  let error = rls;
  const { client } = fakeSupabase({
    errorFor: () => error,
  });
  const send = async () => {
    await flushOutbox(USER, client, backend, { queue: "tasks" });
    return loadTaskQueue(USER, backend);
  };
  const other = createOutboxEntry({
    type: "task.create",
    task: { ...task(B, "U"), id: "u" },
  });
  saveTaskQueue(USER, [create(B), other], backend);
  // Samen geweigerd, daarna de eerste alleen: niets kwam aan.
  await send();
  const [alone] = await send();
  expect(alone).toMatchObject({ refusedOnly: true, rejections: 1 });
  const later = update(A, "T2", B);
  expect(compactOutbox([alone!, later])).toMatchObject([
    { type: "task.create", attempts: 0, task: { name: "T2", todoListId: A } },
  ]);

  saveTaskQueue(USER, [alone!], backend);
  limit = JSON.stringify([{ ...alone, ...SENDING }]).length;
  error = { code: "", message: "Geen verbinding ".repeat(9) };
  // Alleen de korte stand past.
  expect(await send()).toMatchObject([{ attempts: 3, lastCode: "42501" }]);
  limit = Infinity;
  error = rls;
  const [refusedAgain] = await send();
  expect(refusedAgain).toMatchObject({ lastCode: "42501", rejections: 1 });
  expect(compactOutbox([refusedAgain!, later])).toEqual([refusedAgain, later]);
});

it("een create met een andere weigering blijft ongewijzigd staan", () => {
  const queue = [refused(create(B), "23514"), update(A, "T2", B)];
  expect(compactOutbox(queue)).toEqual(queue);
});

it("een gemerkte geparkeerde zonder nieuwe poging: de fout is niet leeg", async () => {
  const store = new Map<string, string>();
  const backend: StorageBackend = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
  };
  const entry = { ...refused(create(B)), ...SENDING, parkedAt: T0 };
  saveTaskQueue(USER, [entry], backend);
  const { client } = fakeSupabase();
  const { error } = await flushOutbox(USER, client, backend, {
    queue: "tasks",
  });
  expect(error).toBe("Onbekende synchronisatiefout");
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

  it("de taak is verder verhuisd naar een lijst waarvan de create al wacht", () => {
    const waiting = { ...createOutboxEntry(createList(list(A))), parkedAt: T0 };
    const queue = [parked, waiting, update(A, "T", B)];
    const revived = reviveLists(queue, [], [list(A), list(B)], createList);
    expect([...revived.ids]).toEqual([]);
    expect(revived.queue).toEqual(queue);
  });

  it.each([
    ["staat nog op de server", [list(B)], [list(B)]],
    ["is hier niet meer bekend", [], []],
  ])("de lijst %s: er verandert niets", (_, server, local) => {
    const revived = reviveLists([parked], server, local, createList);
    expect(revived).toEqual({ ids: new Set(), queue: [parked] });
  });
});
