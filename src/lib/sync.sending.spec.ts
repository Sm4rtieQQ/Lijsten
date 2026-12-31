import { describe, expect, it } from "vitest";

import {
  NOT_SENT,
  SENDING,
  hasFailed,
  isParked,
  mayHaveArrived,
  type OutboxEntry,
  type OutboxOpPayload,
} from "../types/sync";
import {
  PARK_AFTER_ATTEMPTS,
  compactOutbox,
  createOutboxEntry,
  pruneQueueForTodoList,
} from "./outbox";
import {
  loadLists,
  loadQueue,
  loadTaskQueue,
  queueKey,
  saveLists,
  saveQueue,
  saveTaskQueue,
  type StorageBackend,
} from "./storage";
import { flushOutbox } from "./sync";
import {
  fakeSupabase,
  missingTableError,
  type FakeSupabaseOptions,
} from "./testing/fakeSupabase";

/**
 * Wat er vlak vóór elk request in de opslag staat (LST-0109): het verstuurde is
 * eruit en de creates van dit request zijn `SENDING`. Zo is de wachtrij goed,
 * op welk moment de app ook dichtgaat.
 */
const USER = "00000000-0000-4000-8000-0000000000d1";
const LIST = "00000000-0000-4000-8000-0000000000d2";
const T0 = "2026-12-07T09:00:00.000Z";
const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const item = (n: number, text = `item ${n}`) => ({
  id: uuid(n),
  listId: LIST,
  text,
  done: false,
  position: n,
  createdAt: T0,
});
const task = (n: number, name = `taak ${n}`) => ({
  id: uuid(n),
  todoListId: LIST,
  name,
  description: null,
  plannedDate: null,
  position: n,
  completedAt: null,
  completedOn: null,
  createdAt: T0,
  updatedAt: T0,
});
const todoList = { id: LIST, title: "Huis", createdAt: T0, updatedAt: T0 };

const entries = (...ops: OutboxOpPayload[]): OutboxEntry[] =>
  ops.map((op) => createOutboxEntry(op));

function memory() {
  const store = new Map<string, string>();
  const used = () =>
    [...store].reduce(
      (sum, [key, value]) => sum + key.length + value.length,
      0,
    );
  const mem = {
    /** Zoveel tekens passen er (keys en waarden samen). */
    limit: Infinity,
    /** Mislukt elke schrijfactie als "vol"? */
    full: false,
    /** De keys waarnaar geschreven is. */
    writes: [] as string[],
    used,
    backend: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        const old = store.get(key);
        const free = used() - (old === undefined ? 0 : key.length + old.length);
        if (mem.full || free + key.length + value.length > mem.limit)
          throw new DOMException("vol", "QuotaExceededError");
        store.set(key, value);
        mem.writes.push(key);
      },
      removeItem: (key) => void store.delete(key),
    } satisfies StorageBackend as StorageBackend,
  };
  return mem;
}

/** Een server die bij elk request de opgeslagen wachtrij bewaart. */
function watch(
  load: () => OutboxEntry[],
  errorFor: FakeSupabaseOptions["errorFor"] = () => null,
) {
  const seen: OutboxEntry[][] = [];
  const server = fakeSupabase({
    errorFor: (request) => {
      seen.push(load());
      return errorFor(request);
    },
  });
  return { seen, server };
}

const states = (queue: readonly OutboxEntry[]) =>
  queue.map((entry) => `${entry.type}${mayHaveArrived(entry) ? " *" : ""}`);

describe("de opslag vlak vóór een request (LST-0109)", () => {
  it("lijsten: het verstuurde is weg, alleen de creates van dit request zijn gemerkt", async () => {
    const mem = memory();
    saveQueue(
      USER,
      entries(
        { type: "list.create", listId: LIST, title: "Boodschappen" },
        { type: "item.create", item: item(1) },
        { type: "item.create", item: item(2) },
        { type: "item.update", item: item(9) },
        { type: "list.create", listId: uuid(3), title: "Markt" },
      ),
      mem.backend,
    );
    const { seen, server } = watch(() => loadQueue(USER, mem.backend));

    await flushOutbox(USER, server.client, mem.backend);

    expect(seen.map(states)).toEqual([
      [
        "list.create *",
        "item.create",
        "item.create",
        "item.update",
        "list.create",
      ],
      ["item.create *", "item.create *", "item.update", "list.create"],
      ["item.update", "list.create"],
      ["list.create *"],
    ]);
    expect(seen.flat().some(hasFailed)).toBe(false);
    expect(loadQueue(USER, mem.backend)).toEqual([]);
  });

  it("taken: net zo", async () => {
    const mem = memory();
    saveTaskQueue(
      USER,
      entries(
        { type: "todo_list.create", todoList },
        { type: "task.create", task: task(1) },
        { type: "task.delete", taskId: uuid(9) },
      ),
      mem.backend,
    );
    const { seen, server } = watch(() => loadTaskQueue(USER, mem.backend));

    await flushOutbox(USER, server.client, mem.backend, { queue: "tasks" });

    expect(seen.map(states)).toEqual([
      ["todo_list.create *", "task.create", "task.delete"],
      ["task.create *", "task.delete"],
      ["task.delete"],
    ]);
  });

  it("één wijziging zonder create kost geen extra schrijfactie", async () => {
    const mem = memory();
    saveQueue(
      USER,
      entries({ type: "item.update", item: item(1) }),
      mem.backend,
    );
    mem.writes = [];
    await flushOutbox(USER, fakeSupabase().client, mem.backend);
    expect(mem.writes.filter((key) => key === queueKey(USER))).toHaveLength(1);
  });

  it("wat er tijdens de run bij komt of af gaat, ook in een ander tabblad, blijft zo", async () => {
    const mem = memory();
    const load = () => loadQueue(USER, mem.backend);
    const [create, first, gone] = entries(
      { type: "list.create", listId: LIST, title: "Boodschappen" },
      { type: "item.update", item: item(1) },
      { type: "item.update", item: item(2) },
    );
    const [added] = entries({ type: "item.update", item: item(1, "nieuwer") });
    saveQueue(USER, [create!, first!, gone!], mem.backend);
    let count = 0;
    const { seen, server } = watch(load, () => {
      count += 1;
      if (count === 1) {
        const now = load().filter((entry) => entry.opId !== gone!.opId);
        saveQueue(USER, [...now, added!], mem.backend);
      }
      return null;
    });

    await flushOutbox(USER, server.client, mem.backend);

    expect(seen[1]).toEqual([first, added]);
    expect(load()).toEqual([added]);
  });
});

describe("volle opslag tijdens het versturen (LST-0109)", () => {
  const list = {
    id: LIST,
    title: "Boodschappen",
    createdAt: T0,
    items: [item(1, "oud")],
  };
  const setup = () => {
    const mem = memory();
    saveLists(USER, [list], mem.backend);
    saveQueue(
      USER,
      entries(
        { type: "item.update", item: item(1, "nieuw") },
        { type: "list.create", listId: uuid(3), title: "Markt" },
        { type: "item.create", item: { ...item(4), listId: uuid(3) } },
      ),
      mem.backend,
    );
    return mem;
  };

  it("zonder één vrij teken past het merkteken toch", async () => {
    const mem = setup();
    mem.limit = mem.used();
    const { seen, server } = watch(() => loadQueue(USER, mem.backend));

    await flushOutbox(USER, server.client, mem.backend);

    expect(seen.map(states)).toEqual([
      ["item.update", "list.create", "item.create"],
      ["list.create *", "item.create"],
      ["item.create *"],
    ]);
  });

  it("lukt het schrijven niet, dan blijft de wachtrij heel en gaat het versturen door", async () => {
    const mem = setup();
    const before = loadQueue(USER, mem.backend);
    mem.full = true;
    const { seen, server } = watch(
      () => loadQueue(USER, mem.backend),
      (request) => {
        // Bij het laatste request is er weer plek.
        if (request.table === "list_items" && request.op === "upsert")
          mem.full = false;
        return null;
      },
    );

    const result = await flushOutbox(USER, server.client, mem.backend);

    expect(seen).toEqual([before, before, before]);
    expect(result).toMatchObject({ ok: true, syncedCount: 3, queuedCount: 0 });
    expect(loadQueue(USER, mem.backend)).toEqual([]);
    expect(
      loadLists(USER, mem.backend)?.find((l) => l.id === LIST)?.items[0]?.text,
    ).toBe("nieuw");
  });

  it("wat uit de wachtrij gaat, staat vóór het volgende request in de kopie", async () => {
    const mem = setup();
    const copies: (string | undefined)[] = [];
    const server = fakeSupabase({
      errorFor: () => {
        const lists = loadLists(USER, mem.backend);
        copies.push(lists?.find((l) => l.id === LIST)?.items[0]?.text);
        return null;
      },
    });
    await flushOutbox(USER, server.client, mem.backend);
    expect(copies).toEqual(["oud", "nieuw", "nieuw"]);
  });
});

describe("hoe het merkteken weer weggaat (LST-0109)", () => {
  const renamed = { ...todoList, title: "Tuin" };

  it("ontbrekende tabel: niet aangekomen, dus een wijziging gaat weer in de create", async () => {
    const mem = memory();
    const load = () => loadTaskQueue(USER, mem.backend);
    const queue = entries({ type: "todo_list.create", todoList });
    saveTaskQueue(USER, queue, mem.backend);
    const { seen, server } = watch(load, () => missingTableError("todo_lists"));

    const result = await flushOutbox(USER, server.client, mem.backend, {
      queue: "tasks",
    });

    expect(result.missingTable).toBe(true);
    expect(seen.map(states)).toEqual([["todo_list.create *"]]);
    expect(load()).toEqual(queue);
    const update = createOutboxEntry({
      type: "todo_list.update",
      todoList: renamed,
    });
    expect(compactOutbox([...load(), update])).toEqual([
      { ...queue[0], todoList: renamed },
    ]);
  });

  it("ontbrekende tabel: een merkteken van een vorige run blijft staan", async () => {
    const mem = memory();
    const queue = entries({ type: "todo_list.create", todoList }).map(
      (entry) => ({ ...entry, ...SENDING }),
    );
    saveTaskQueue(USER, queue, mem.backend);
    const { client } = fakeSupabase({ missingTables: ["todo_lists"] });
    await flushOutbox(USER, client, mem.backend, { queue: "tasks" });
    expect(loadTaskQueue(USER, mem.backend)).toEqual(queue);
  });

  it("geweigerde bundel: wat daarna los nog niet geprobeerd is, is niet gemerkt", async () => {
    const mem = memory();
    saveQueue(
      USER,
      entries(
        { type: "item.create", item: item(1) },
        { type: "item.create", item: item(2) },
        { type: "item.create", item: item(3) },
      ),
      mem.backend,
    );
    const { seen, server } = watch(
      () => loadQueue(USER, mem.backend),
      ({ rows }) => {
        if (rows.length > 1) return { code: "23505", message: "dubbel" };
        return rows[0]?.id === uuid(2) ? { code: "", message: "weg" } : null;
      },
    );

    const result = await flushOutbox(USER, server.client, mem.backend);

    expect(result.ok).toBe(false);
    expect(seen.map(states)).toEqual([
      ["item.create *", "item.create *", "item.create *"],
      ["item.create *", "item.create", "item.create"],
      ["item.create *", "item.create"],
    ]);
    const [failed, untried] = loadQueue(USER, mem.backend);
    expect(failed).toMatchObject({ attempts: 1, item: { id: uuid(2) } });
    expect(untried).toMatchObject({ attempts: 0, ...NOT_SENT });
  });

  it("weigert de server hem in een volgende run, dan telt en parkeert hij als elke create", async () => {
    const mem = memory();
    const load = () => loadQueue(USER, mem.backend);
    saveQueue(
      USER,
      entries({ type: "item.create", item: item(1) }).map((entry) => ({
        ...entry,
        ...SENDING,
      })),
      mem.backend,
    );
    const { client } = fakeSupabase({
      errorFor: () => ({ code: "23503", message: "geen lijst" }),
    });
    for (let run = 1; run <= PARK_AFTER_ATTEMPTS; run += 1) {
      await flushOutbox(USER, client, mem.backend);
      const [entry] = load();
      expect(entry).toMatchObject({ attempts: run, rejections: run });
      expect(hasFailed(entry!)).toBe(true);
      expect(isParked(entry!)).toBe(run === PARK_AFTER_ATTEMPTS);
    }
  });
});

describe("een gemerkte create in de wachtrij (LST-0109)", () => {
  it("telt niet als gefaald, en niets wordt erin gevouwen of mee geschrapt", () => {
    const [create, update, remove] = entries(
      { type: "item.create", item: item(1) },
      { type: "item.update", item: item(1, "nieuw") },
      { type: "item.delete", itemId: uuid(1), listId: LIST },
    );
    const sending = { ...create!, ...SENDING };
    expect(hasFailed(sending)).toBe(false);
    expect(compactOutbox([sending, update!])).toEqual([sending, update]);
    expect(compactOutbox([sending, update!, remove!])).toEqual([
      sending,
      remove,
    ]);
  });

  it("een taak die naar een verwijderde lijst verhuisde: alleen zijn delete blijft", () => {
    const [create] = entries({ type: "task.create", task: task(1) });
    const types = (entry: OutboxEntry) =>
      pruneQueueForTodoList([entry], LIST, [uuid(1)], [uuid(1)]).map(
        ({ type }) => type,
      );
    expect(types({ ...create!, ...SENDING })).toEqual(["task.delete"]);
    expect(types(create!)).toEqual(["task.create", "task.delete"]);
  });
});
