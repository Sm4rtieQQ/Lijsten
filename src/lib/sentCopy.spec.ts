import { describe, expect, it } from "vitest";

import type { List, ListItem, Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import { createOutboxEntry } from "./outbox";
import {
  clearUserData,
  loadLists,
  loadQueue,
  loadTaskQueue,
  loadTasks,
  loadTodoLists,
  saveLists,
  saveQueue,
  saveSyncMeta,
  saveTaskQueue,
  saveTaskSyncMeta,
  saveTasks,
  saveTodoLists,
  type StorageBackend,
} from "./storage";
import { flushOutbox } from "./sync";
import { fakeSupabase, type PgError } from "./testing/fakeSupabase";

/**
 * Wat de wachtrij verlaat, komt in de lokale kopie (LST-0096). De echte
 * `flushOutbox` met een opslag die een harde grens in tekens heeft.
 */
const USER = "00000000-0000-4000-8000-0000000000f1";
const T0 = "2026-12-07T09:00:00.000Z";
const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const L1 = uuid(1);
const L2 = uuid(2);

const item = (n: number, text: string, position = 0): ListItem => ({
  id: uuid(n),
  listId: L1,
  text,
  done: false,
  position,
  createdAt: T0,
});
const list = (id: string, title: string, items: ListItem[] = []): List => ({
  id,
  title,
  createdAt: T0,
  items,
});
const todoList = (id: string, title: string): TodoList => ({
  id,
  title,
  createdAt: T0,
  updatedAt: T0,
});
const task = (n: number, name: string, position = 0): Task => ({
  id: uuid(n),
  todoListId: L1,
  name,
  description: null,
  plannedDate: null,
  position,
  completedAt: null,
  completedOn: null,
  createdAt: T0,
  updatedAt: T0,
});

const COPY_KEY = /:(data|tasks|todo-lists):/;

/** Opslag met een grens; `writes` = de keys van elke gelukte schrijfactie. */
function limitedStorage() {
  const store = new Map<string, string>();
  const used = (): number =>
    [...store].reduce((sum, [k, v]) => sum + k.length + v.length, 0);
  let limit = Infinity;
  let copiesFit = true;
  const writes: string[] = [];
  const backend: StorageBackend = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      const old = store.get(key);
      const now = used() - (old === undefined ? 0 : key.length + old.length);
      const fits = copiesFit || !COPY_KEY.test(key);
      if (!fits || now + key.length + value.length > limit) {
        throw new DOMException("vol", "QuotaExceededError");
      }
      store.set(key, value);
      writes.push(key);
    },
    removeItem: (key) => void store.delete(key),
  };
  return {
    backend,
    writes,
    keys: () => [...store.keys()],
    /** Geen teken meer vrij. */
    fill: () => {
      limit = used();
      writes.length = 0;
    },
    /** Voor de kopieën is er geen plek, voor de wachtrij en de meta wel. */
    refuseCopies: () => {
      copiesFit = false;
    },
    clearWrites: () => {
      writes.length = 0;
    },
  };
}

const copies = (writes: readonly string[]): string[] =>
  writes.filter((key) => COPY_KEY.test(key));

type Storage = ReturnType<typeof limitedStorage>;

function setup(
  ops: { lists?: OutboxOpPayload[]; tasks?: OutboxOpPayload[] },
  stored: { lists?: List[]; todoLists?: TodoList[]; tasks?: Task[] },
): Storage {
  const mem = limitedStorage();
  const meta = { lastSyncedAt: T0, lastError: null };
  saveSyncMeta(USER, meta, mem.backend);
  saveTaskSyncMeta(USER, meta, mem.backend);
  if (stored.lists) saveLists(USER, stored.lists, mem.backend);
  if (stored.todoLists) saveTodoLists(USER, stored.todoLists, mem.backend);
  if (stored.tasks) saveTasks(USER, stored.tasks, mem.backend);
  const entries = (from: OutboxOpPayload[] = []): OutboxEntry[] =>
    from.map((op) => createOutboxEntry(op, new Date(T0)));
  saveQueue(USER, entries(ops.lists), mem.backend);
  saveTaskQueue(USER, entries(ops.tasks), mem.backend);
  mem.clearWrites();
  return mem;
}

/** Een server die alles aanneemt; `during` draait tijdens het eerste request. */
function serverWith(during?: () => PgError | null | void) {
  let run = during;
  return fakeSupabase({
    errorFor: () => {
      const now = run;
      run = undefined;
      return now?.() ?? null;
    },
  }).client;
}

describe("met genoeg plek verandert er niets", () => {
  it("lijsten: nog eens gewijzigd tijdens het versturen, de nieuwste blijft en de kopie wordt niet geschreven", async () => {
    const v1 = item(11, "v1");
    const v2 = item(11, "v2");
    const mem = setup(
      { lists: [{ type: "item.update", item: v1 }] },
      { lists: [list(L1, "Boodschappen", [v1])] },
    );
    const client = serverWith(() => {
      saveQueue(
        USER,
        [
          ...loadQueue(USER, mem.backend),
          createOutboxEntry({ type: "item.update", item: v2 }),
        ],
        mem.backend,
      );
      saveLists(USER, [list(L1, "Boodschappen", [v2])], mem.backend);
      mem.clearWrites();
    });

    await flushOutbox(USER, client, mem.backend);

    expect(loadQueue(USER, mem.backend)).toMatchObject([{ item: v2 }]);
    expect(loadLists(USER, mem.backend)?.[0]?.items).toEqual([v2]);
    expect(copies(mem.writes)).toEqual([]);
  });

  it("taken: nog eens gewijzigd tijdens het versturen, de nieuwste blijft en de kopie wordt niet geschreven", async () => {
    const v1 = task(21, "v1");
    const v2 = task(21, "v2");
    const mem = setup(
      { tasks: [{ type: "task.update", task: v1 }] },
      { todoLists: [todoList(L1, "Huis")], tasks: [v1] },
    );
    const client = serverWith(() => {
      saveTaskQueue(
        USER,
        [
          ...loadTaskQueue(USER, mem.backend),
          createOutboxEntry({ type: "task.update", task: v2 }),
        ],
        mem.backend,
      );
      saveTasks(USER, [v2], mem.backend);
      mem.clearWrites();
    });

    await flushOutbox(USER, client, mem.backend, { queue: "tasks" });

    expect(loadTaskQueue(USER, mem.backend)).toMatchObject([{ task: v2 }]);
    expect(loadTasks(USER, mem.backend)).toEqual([v2]);
    expect(copies(mem.writes)).toEqual([]);
  });
});

describe("alleen wat echt verstuurd is, komt in de kopie", () => {
  it("een geweigerde wijziging niet", async () => {
    const old = item(11, "oud");
    const mem = setup(
      { lists: [{ type: "item.update", item: item(11, "geweigerd") }] },
      { lists: [list(L1, "Boodschappen", [old])] },
    );
    const client = serverWith(() => ({ code: "42501", message: "denied" }));

    const result = await flushOutbox(USER, client, mem.backend);

    expect(result.ok).toBe(false);
    expect(loadQueue(USER, mem.backend)).toHaveLength(1);
    expect(loadLists(USER, mem.backend)?.[0]?.items).toEqual([old]);
    expect(copies(mem.writes)).toEqual([]);
  });

  it("een wijziging die tijdens het versturen uit de wachtrij is gehaald niet", async () => {
    const old = item(11, "oud");
    const mem = setup(
      {
        lists: [
          { type: "item.update", item: item(11, "weggegooid") },
          { type: "list.update", listId: L1, title: "Winkel" },
        ],
      },
      { lists: [list(L1, "Boodschappen", [old])] },
    );
    const client = serverWith(() => {
      const [, ...rest] = loadQueue(USER, mem.backend);
      saveQueue(USER, rest, mem.backend);
    });

    await flushOutbox(USER, client, mem.backend);

    expect(loadLists(USER, mem.backend)).toEqual([list(L1, "Winkel", [old])]);
  });

  it("ook niet als alleen het verstuurde past", async () => {
    const old = item(11, "oud");
    const mem = setup(
      {
        lists: [
          { type: "item.update", item: item(11, "weggegooid") },
          { type: "list.update", listId: L1, title: "Winkel" },
        ],
      },
      { lists: [list(L1, "Boodschappen", [old])] },
    );
    const client = serverWith(() => {
      const [, ...rest] = loadQueue(USER, mem.backend);
      const waiting = item(12, "wacht ".repeat(200), 1);
      saveQueue(
        USER,
        [...rest, createOutboxEntry({ type: "item.create", item: waiting })],
        mem.backend,
      );
      mem.fill();
    });

    await flushOutbox(USER, client, mem.backend);

    expect(loadQueue(USER, mem.backend)).toHaveLength(1);
    expect(loadLists(USER, mem.backend)).toEqual([list(L1, "Winkel", [old])]);
  });
});

describe("een geparkeerde wijziging die alsnog lukt", () => {
  it("staat in de kopie zodra ze uit de wachtrij is, ook als de app dan stopt", async () => {
    const mem = setup(
      {
        lists: [
          { type: "item.update", item: item(11, "nieuw") },
          { type: "list.update", listId: L1, title: "Winkel" },
        ],
      },
      { lists: [list(L1, "Boodschappen", [item(11, "oud")])] },
    );
    const [first, ...rest] = loadQueue(USER, mem.backend);
    saveQueue(USER, [{ ...first!, parkedAt: T0 }, ...rest], mem.backend);
    let requests = 0;
    let during: { queued: number; text: string | undefined } | undefined;
    const { client } = fakeSupabase({
      errorFor: () => {
        requests += 1;
        if (requests === 2) {
          during = {
            queued: loadQueue(USER, mem.backend).length,
            text: loadLists(USER, mem.backend)?.[0]?.items[0]?.text,
          };
        }
        return null;
      },
    });

    await flushOutbox(USER, client, mem.backend, { retryParked: true });

    expect(during).toEqual({ queued: 1, text: "nieuw" });
    expect(loadLists(USER, mem.backend)).toEqual([
      list(L1, "Winkel", [item(11, "nieuw")]),
    ]);
  });
});

describe("geen kopie, dan ook geen maken", () => {
  it("er was nog nooit een kopie", async () => {
    const mem = setup(
      {
        lists: [
          { type: "list.create", listId: L1, title: "Boodschappen" },
          { type: "item.create", item: item(11, "Melk") },
          { type: "item.delete", itemId: uuid(11), listId: L1 },
        ],
        tasks: [
          { type: "todo_list.create", todoList: todoList(L1, "Huis") },
          { type: "task.create", task: task(21, "Ramen") },
        ],
      },
      {},
    );

    await flushOutbox(USER, serverWith(), mem.backend);
    await flushOutbox(USER, serverWith(), mem.backend, { queue: "tasks" });

    expect(loadQueue(USER, mem.backend)).toEqual([]);
    expect(loadTaskQueue(USER, mem.backend)).toEqual([]);
    expect(copies(mem.keys())).toEqual([]);
  });

  it.each(["lists", "tasks"] as const)(
    "%s: gewist tijdens het versturen (uitloggen, ander tabblad)",
    async (queue) => {
      const mem = setup(
        {
          lists: [{ type: "item.update", item: item(11, "nieuw") }],
          tasks: [{ type: "task.update", task: task(21, "nieuw") }],
        },
        {
          lists: [list(L1, "Boodschappen", [item(11, "oud")])],
          todoLists: [todoList(L1, "Huis")],
          tasks: [task(21, "oud")],
        },
      );
      const client = serverWith(() => clearUserData(USER, mem.backend));

      const result = await flushOutbox(USER, client, mem.backend, { queue });

      expect(result.cleared).toBe(true);
      expect(mem.keys()).toEqual([]);
    },
  );
});

describe("geen teken meer vrij", () => {
  it("lijsten: een nieuwe volgorde en meer wijzigingen tegelijk komen in de kopie", async () => {
    const [a, b] = [item(11, "a", 0), item(12, "b", 1)];
    const mem = setup(
      {
        lists: [
          { type: "item.create", item: item(13, "c", -1) },
          { type: "item.create", item: item(14, "d", -2) },
          { type: "item.update", item: { ...a, text: "een lange tekst" } },
          {
            type: "item.reorder",
            listId: L1,
            itemIds: [uuid(12), uuid(11), uuid(13), uuid(14)],
          },
          { type: "list.create", listId: uuid(3), title: "Nieuw" },
          { type: "list.reorder", listIds: [L2, uuid(3), L1] },
        ],
      },
      { lists: [list(L1, "Een", [a, b]), list(L2, "Twee")] },
    );
    mem.fill();

    await flushOutbox(USER, serverWith(), mem.backend);

    expect(loadQueue(USER, mem.backend)).toEqual([]);
    const stored = loadLists(USER, mem.backend)!;
    expect(stored.map((l) => l.title)).toEqual(["Twee", "Nieuw", "Een"]);
    expect(stored[2]!.items.map((i) => [i.text, i.position])).toEqual([
      ["b", 0],
      ["een lange tekst", 1],
      ["c", 2],
      ["d", 3],
    ]);
  });

  it("taken: een nieuwe volgorde en meer wijzigingen tegelijk komen in beide kopieën", async () => {
    const mem = setup(
      {
        tasks: [
          { type: "todo_list.create", todoList: todoList(L2, "Tuin") },
          { type: "task.create", task: task(23, "c", 2) },
          { type: "task.update", task: { ...task(21, "a"), todoListId: L2 } },
          {
            type: "task.reorder",
            todoListId: L1,
            taskIds: [uuid(23), uuid(22)],
          },
        ],
      },
      {
        todoLists: [todoList(L1, "Huis")],
        tasks: [task(21, "a", 0), task(22, "b", 1)],
      },
    );
    mem.fill();

    await flushOutbox(USER, serverWith(), mem.backend, { queue: "tasks" });

    expect(loadTaskQueue(USER, mem.backend)).toEqual([]);
    expect(loadTodoLists(USER, mem.backend)?.map((l) => l.title)).toEqual([
      "Tuin",
      "Huis",
    ]);
    expect(
      loadTasks(USER, mem.backend)?.map((t) => [
        t.name,
        t.todoListId,
        t.position,
      ]),
    ).toEqual([
      ["a", L2, 0],
      ["b", L1, 1],
      ["c", L1, 0],
    ]);
  });

  it("wat nog wacht, neemt de plek van het verstuurde niet in", async () => {
    const waiting = todoList(L1, "Een heel lange titel ".repeat(20));
    const mem = setup(
      { tasks: [{ type: "task.update", task: task(21, "verstuurd") }] },
      { todoLists: [todoList(L1, "Huis")], tasks: [task(21, "oud")] },
    );
    const client = serverWith(() => {
      saveTaskQueue(
        USER,
        [
          ...loadTaskQueue(USER, mem.backend),
          createOutboxEntry({ type: "todo_list.update", todoList: waiting }),
          createOutboxEntry({
            type: "task.create",
            task: task(22, "wacht ".repeat(80)),
          }),
        ],
        mem.backend,
      );
      mem.fill();
    });

    await flushOutbox(USER, client, mem.backend, { queue: "tasks" });

    expect(loadTaskQueue(USER, mem.backend)).toHaveLength(2);
    expect(loadTasks(USER, mem.backend)).toEqual([task(21, "verstuurd")]);
    expect(loadTodoLists(USER, mem.backend)).toEqual([todoList(L1, "Huis")]);
  });

  it("wat door samenvoegen vrijkomt, blijft vrij voor een geweigerde wijziging", async () => {
    // Bij elke lengte: ook als de wachtende tekst de vrije plek net zou vullen.
    for (let size = 0; size <= 1200; size += 50) {
      const mem = setup(
        {
          lists: [
            { type: "item.create", item: item(12, "Kaas", 1) },
            { type: "item.delete", itemId: uuid(12), listId: L1 },
            { type: "item.update", item: item(11, "x".repeat(size)) },
          ],
        },
        { lists: [list(L1, "Een", [item(11, "oud"), item(12, "Kaas", 1)])] },
      );
      mem.fill();
      const client = serverWith(() => ({ code: "42501", message: "denied" }));

      const result = await flushOutbox(USER, client, mem.backend);

      expect(result.ok, `lengte ${size}`).toBe(false);
      expect(loadLists(USER, mem.backend)).toEqual([
        list(L1, "Een", [item(11, "oud")]),
      ]);
    }
  });

  it("past alleen de sync-meta niet, dan komt het verstuurde toch in de kopie", async () => {
    // Afvinken lukt en maakt plek; daarna valt de verbinding weg en nemen de
    // foutmeldingen bij de nieuwe items die plek weer in. Bij een deel van de
    // lengtes past de wachtrij dan nog wel, maar de meta niet meer.
    let metaRefused = 0;
    for (let length = 1; length <= 80; length += 1) {
      const bread = item(11, "x".repeat(length));
      const mem = setup(
        {
          lists: [
            { type: "item.update", item: { ...bread, done: true } },
            ...[12, 13, 14, 15].map((n): OutboxOpPayload => ({
              type: "item.create",
              item: item(n, "Kaas", n),
            })),
          ],
        },
        { lists: [list(L1, "Een", [bread])] },
      );
      const meta = mem.backend.getItem(`lijstjes:sync:${USER}`);
      mem.fill();
      const { client } = fakeSupabase({
        errorFor: ({ op }) =>
          op === "update" ? null : { code: "", message: "Failed to fetch" },
      });

      const result = await flushOutbox(USER, client, mem.backend).catch(
        (error: unknown) => error,
      );

      // Paste de wachtrij zelf al niet, dan is er niets uit en niets kwijt.
      if (loadQueue(USER, mem.backend).length === 5) continue;
      if (mem.backend.getItem(`lijstjes:sync:${USER}`) !== meta) continue;
      metaRefused += 1;
      expect(loadLists(USER, mem.backend)![0]!.items[0]).toEqual({
        ...bread,
        done: true,
      });
      expect(result).toMatchObject({ ok: false, queuedCount: 4 });
    }
    expect(metaRefused).toBeGreaterThan(0);
  });

  it("past de kopie echt niet, dan blijft de oude heel en gaat het versturen door", async () => {
    const old = [list(L1, "Boodschappen", [item(11, "oud")])];
    const mem = setup(
      { lists: [{ type: "item.update", item: item(11, "langere tekst") }] },
      { lists: old },
    );
    mem.refuseCopies();

    const result = await flushOutbox(USER, serverWith(), mem.backend);

    expect(result).toMatchObject({ ok: true, queuedCount: 0 });
    expect(loadQueue(USER, mem.backend)).toEqual([]);
    expect(loadLists(USER, mem.backend)).toEqual(old);
    expect(copies(mem.writes)).toEqual([]);
  });
});
