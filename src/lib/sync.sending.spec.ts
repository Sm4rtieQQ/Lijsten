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
  nextRetryAttempt,
  pinnedKeys,
  pruneQueueForTodoList,
} from "./outbox";
import {
  loadLists,
  loadQueue,
  loadTaskQueue,
  loadTasks,
  loadTodoLists,
  queueKey,
  saveLists,
  saveQueue,
  saveTaskQueue,
  saveTasks,
  saveTodoLists,
  type StorageBackend,
} from "./storage";
import { backoffMs, flushOutbox } from "./sync";
import {
  fakeSupabase,
  missingTableError,
  type FakeSupabaseOptions,
} from "./testing/fakeSupabase";

/**
 * Wat er vlak vóór elk request in de opslag staat (LST-0109): het verstuurde is
 * eruit en de creates en verhuizingen van dit request zijn `SENDING`. Zo is de wachtrij goed,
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

  it("een taak die van lijst wisselt, of misschien, ook; een andere wijziging niet (LST-0118)", async () => {
    const mem = memory();
    const load = () => loadTaskQueue(USER, mem.backend);
    const update = (n: number, fromTodoListId?: string): OutboxOpPayload => ({
      type: "task.update",
      task: task(n),
      fromTodoListId,
    });
    const run = async (...ops: OutboxOpPayload[]) => {
      mem.limit = Infinity;
      saveTaskQueue(USER, entries(...ops), mem.backend);
      mem.limit = mem.used(); // het merkteken past ook in een volle opslag
      mem.writes = [];
      const { seen, server } = watch(load);
      await flushOutbox(USER, server.client, mem.backend, { queue: "tasks" });
      return { seen: seen.map(states), writes: mem.writes };
    };

    expect((await run(update(1, uuid(8)))).seen).toEqual([["task.update *"]]);
    expect((await run(update(1))).seen).toEqual([["task.update *"]]);
    const plain = await run(update(1, LIST));
    expect(plain.seen).toEqual([["task.update"]]);
    expect(
      plain.writes.filter((key) => key === `lijstjes:task-queue:${USER}`),
    ).toHaveLength(1);
  });

  it("zonder tabel gaat het merkteken van een verhuizing er weer af (LST-0118)", async () => {
    const mem = memory();
    const queue = entries({
      type: "task.update",
      task: task(1),
      fromTodoListId: uuid(8),
    });
    saveTaskQueue(USER, queue, mem.backend);
    const { seen, server } = watch(
      () => loadTaskQueue(USER, mem.backend),
      () => missingTableError("tasks"),
    );
    await flushOutbox(USER, server.client, mem.backend, { queue: "tasks" });
    expect(seen.map(states)).toEqual([["task.update *"]]);
    expect(seen.flat().some(hasFailed)).toBe(false);
    expect(loadTaskQueue(USER, mem.backend)).toEqual(queue);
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
  const textInCopy = (mem: ReturnType<typeof memory>) =>
    loadLists(USER, mem.backend)?.find((l) => l.id === LIST)?.items[0]?.text;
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

  it("zonder één vrij teken: het merkteken past, en het verstuurde blijft tot het eind staan", async () => {
    const mem = setup();
    mem.limit = mem.used();
    const copies: (string | undefined)[] = [];
    const { seen, server } = watch(
      () => loadQueue(USER, mem.backend),
      () => {
        copies.push(textInCopy(mem));
        return null;
      },
    );

    await flushOutbox(USER, server.client, mem.backend);

    // De kopie loopt achter: de wachtrij is de enige die de wijziging kent.
    expect(seen.map(states)).toEqual([
      ["item.update", "list.create", "item.create"],
      ["item.update", "list.create *", "item.create"],
      ["item.update", "list.create *", "item.create *"],
    ]);
    expect(copies).toEqual(["oud", "oud", "oud"]);
    expect(loadQueue(USER, mem.backend)).toEqual([]);
    expect(textInCopy(mem)).toBe("nieuw");
  });

  it("mislukt er iets nadat iets anders gelukt is, dan past die uitkomst er nog bij", async () => {
    const mem = memory();
    saveLists(USER, [{ ...list, items: [] }], mem.backend);
    saveQueue(
      USER,
      entries(
        { type: "item.create", item: item(1, "x".repeat(200)) },
        { type: "item.delete", itemId: uuid(2), listId: LIST },
        { type: "item.delete", itemId: uuid(3), listId: LIST },
        { type: "item.delete", itemId: uuid(4), listId: LIST },
      ),
      mem.backend,
    );
    mem.limit = mem.used();
    const { client } = fakeSupabase({
      errorFor: ({ op }) =>
        op === "delete" ? { code: "42501", message: "geweigerd" } : null,
    });

    await flushOutbox(USER, client, mem.backend);

    expect(
      loadQueue(USER, mem.backend).map(({ type, attempts }) => [
        type,
        attempts,
      ]),
    ).toEqual(Array(3).fill(["item.delete", 1]));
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
    expect(textInCopy(mem)).toBe("nieuw");
  });
});

describe("volle opslag: een mislukte poging telt altijd (LST-0119)", () => {
  const deletes = (from: number, to: number): OutboxOpPayload[] =>
    Array.from({ length: to - from + 1 }, (_, i) => ({
      type: "item.delete",
      itemId: uuid(from + i),
      listId: LIST,
    }));
  /** Een opslag zonder één vrij teken, met deze tekst van item 1 in de kopie. */
  const fullWith = (text: string, ...ops: OutboxOpPayload[]) => {
    const mem = memory();
    const items = [item(1, text)];
    saveLists(
      USER,
      [{ id: LIST, title: "Boodschappen", createdAt: T0, items }],
      mem.backend,
    );
    saveQueue(USER, entries(...ops), mem.backend);
    mem.limit = mem.used();
    return mem;
  };
  const offline = { code: "", message: "Failed to fetch" };
  const refused = { code: "42501", message: "geweigerd" };
  const attempts = (mem: ReturnType<typeof memory>) =>
    loadQueue(USER, mem.backend).map((entry) => entry.attempts);

  it("een bundel verwijderingen na een gelukte create", async () => {
    const mem = fullWith(
      "item 1",
      { type: "item.create", item: item(1) },
      ...deletes(2, 9),
    );
    const { client } = fakeSupabase({
      errorFor: ({ op }) => (op === "delete" ? refused : null),
    });

    const first = await flushOutbox(USER, client, mem.backend);
    expect(first).toMatchObject({ ok: false, syncedCount: 1, queuedCount: 8 });
    expect(attempts(mem)).toEqual(Array(8).fill(1));
    expect(loadQueue(USER, mem.backend).every(hasFailed)).toBe(true);

    await flushOutbox(USER, client, mem.backend);
    expect(attempts(mem)).toEqual(Array(8).fill(2));
  });

  it("een verstuurde wijziging gaat niet nog eens, ook als de kopie achterloopt", async () => {
    const mem = fullWith(
      "oud",
      { type: "item.update", item: item(1, "nieuw") },
      ...deletes(2, 9),
    );
    let updates = 0;
    const { client } = fakeSupabase({
      errorFor: ({ op }) => {
        if (op === "delete") return offline;
        updates += 1;
        return null;
      },
    });

    for (let run = 0; run < 3; run += 1)
      await flushOutbox(USER, client, mem.backend);

    expect(updates).toBe(1);
    expect(attempts(mem)).toEqual(Array(8).fill(3));
    expect(loadLists(USER, mem.backend)?.[0]?.items[0]?.text).toBe("nieuw");
  });

  it.each<[string, OutboxOpPayload[]]>([
    ["een update", [{ type: "item.update", item: item(1, "nieuw") }]],
    [
      "creates",
      [2, 3, 4, 5].map((n) => ({ type: "item.create", item: item(n) })),
    ],
    ["een verwijdering", deletes(2, 2)],
  ])("%s, terwijl er niets verstuurd is", async (_name, ops) => {
    for (const error of [offline, refused]) {
      const mem = fullWith("oud", ...ops);
      const before = loadQueue(USER, mem.backend);
      const { client } = fakeSupabase({ errorFor: () => error });

      const result = await flushOutbox(USER, client, mem.backend);

      expect(result.ok).toBe(false);
      const after = loadQueue(USER, mem.backend);
      expect(after).toEqual(
        before.map((entry) => ({ ...entry, attempts: 1, lastError: "" })),
      );
      expect(after.every(hasFailed)).toBe(true);
    }
  });

  /** Eén verwijdering met deze stand, in een volle opslag. */
  const fullWithState = (state: Partial<OutboxEntry>) => {
    const mem = memory();
    const [entry] = entries(...deletes(2, 2));
    saveQueue(USER, [{ ...entry!, ...state } as OutboxEntry], mem.backend);
    mem.limit = mem.used();
    return mem;
  };
  const failWith = (error: typeof refused) =>
    fakeSupabase({ errorFor: () => error }).client;

  it("past het weghalen van het merkteken niet, dan blijft het staan", async () => {
    const mem = memory();
    saveTaskQueue(
      USER,
      entries({ type: "task.create", task: task(1) }),
      mem.backend,
    );
    const { client } = fakeSupabase({
      errorFor: () => {
        mem.limit = mem.used(); // vol geraakt tijdens het request
        return missingTableError("tasks");
      },
    });

    const result = await flushOutbox(USER, client, mem.backend, {
      queue: "tasks",
    });

    expect(result).toMatchObject({ ok: true, missingTable: true });
    expect(loadTaskQueue(USER, mem.backend)[0]).toMatchObject({
      attempts: 0,
      ...SENDING,
    });
  });

  it("een tijdelijke fout zet de weigeringen terug, dus de volgende parkeert niet", async () => {
    const mem = fullWithState({ attempts: 2, rejections: 2, lastError: "x" });

    await flushOutbox(USER, failWith(offline), mem.backend);
    expect(loadQueue(USER, mem.backend)[0]).toMatchObject({
      attempts: 3,
      rejections: 0,
      lastError: "x",
    });

    mem.limit = Infinity;
    const result = await flushOutbox(USER, failWith(refused), mem.backend);
    expect(result).toMatchObject({ ok: false, parkedCount: 0 });
    expect(result.queue[0]).toMatchObject({ attempts: 4, rejections: 1 });
  });

  it("past parkeren niet, dan is het een gewone fout tot er weer plek is", async () => {
    const mem = fullWithState({ attempts: 2, rejections: 2, lastError: "x" });

    const result = await flushOutbox(USER, failWith(refused), mem.backend);

    expect(result).toMatchObject({ ok: false, queuedCount: 1, parkedCount: 0 });
    expect(result.error).not.toBeNull();
    expect(result.queue).toEqual(loadQueue(USER, mem.backend));
    expect(result.queue[0]).toMatchObject({ attempts: 3, rejections: 2 });
    expect(pinnedKeys(result.queue)).toBeNull(); // dus geen pull

    mem.limit = Infinity;
    expect(
      await flushOutbox(USER, failWith(refused), mem.backend),
    ).toMatchObject({ ok: true, parkedCount: 1 });
  });

  it("past parkeren niet, dan krijgt de volgende create toch haar merkteken", async () => {
    const mem = memory();
    const [refusedDelete, create] = entries(...deletes(2, 2), {
      type: "list.create",
      listId: uuid(50),
      title: "Nieuw",
    });
    saveQueue(
      USER,
      [
        { ...refusedDelete!, attempts: 2, rejections: 2, lastError: "x" },
        create!,
      ],
      mem.backend,
    );
    mem.limit = mem.used();
    let during: OutboxEntry[] = [];
    const { client } = fakeSupabase({
      errorFor: ({ op }) => {
        if (op === "delete") return refused;
        during = loadQueue(USER, mem.backend);
        return null;
      },
    });

    await flushOutbox(USER, client, mem.backend);

    expect(during.map((e) => [e.attempts, e.lastError])).toEqual([
      [3, "x"],
      [0, SENDING.lastError],
    ]);
  });

  it("taken: het verstuurde staat in allebei de kopieën, bij elke vrije ruimte", async () => {
    const renamed = { ...todoList, title: "Huis en tuin" };
    const changed = task(1, "Dakgoot schoonmaken ".repeat(5).trim());
    const { client } = fakeSupabase({
      errorFor: ({ op }) => (op === "update" ? null : refused),
    });
    const old: string[] = [];
    // Bij deze aantallen past de eerste kopie soms wel en de tweede niet.
    for (let waiting = 11; waiting <= 17; waiting++)
      for (let free = 0; free <= 300; free += 20) {
        const mem = memory();
        saveTodoLists(USER, [todoList], mem.backend);
        saveTasks(USER, [task(1)], mem.backend);
        saveTaskQueue(
          USER,
          entries(
            { type: "todo_list.update", todoList: renamed },
            { type: "task.update", task: changed },
            ...Array.from({ length: waiting }, (_, n) => ({
              type: "task.create" as const,
              task: task(n + 2),
            })),
          ),
          mem.backend,
        );
        mem.limit = mem.used() + free;

        await flushOutbox(USER, client, mem.backend, { queue: "tasks" });

        const title = loadTodoLists(USER, mem.backend)?.[0]?.title;
        const name = loadTasks(USER, mem.backend)?.[0]?.name;
        if (title !== renamed.title) old.push(`lijst ${waiting}/${free}`);
        if (name !== changed.name) old.push(`taak ${waiting}/${free}`);
      }
    expect(old).toEqual([]);
  });

  it("past bij elke stand, en van 9 naar 10 blijft de backoff maximaal", async () => {
    for (const attempts of [0, 1, 8, 9, 10, 99])
      for (const rejections of [undefined, 0, 2, 9])
        for (const lastError of [null, "", "x"])
          for (const parkedAt of [undefined, T0])
            for (const error of [offline, refused]) {
              const state = { attempts, lastError };
              const mem = fullWithState({
                ...state,
                ...(rejections !== undefined && { rejections }),
                ...(parkedAt && { parkedAt }),
              });
              const { queue } = await flushOutbox(
                USER,
                failWith(error),
                mem.backend,
                { retryParked: true },
              );
              expect(queue).toEqual(loadQueue(USER, mem.backend));
              expect(queue[0]!.attempts).toBeGreaterThanOrEqual(attempts || 1);
              if (attempts >= 8 && !parkedAt)
                expect(backoffMs(nextRetryAttempt(queue))).toBe(60_000);
            }
    const mem = fullWithState({ attempts: 9 });
    const { queue } = await flushOutbox(USER, failWith(offline), mem.backend);
    expect(queue[0]!.attempts).toBe(9);
  });

  it("weigert de opslag de kopie, dan gaat het verstuurde toch niet nog eens", async () => {
    // Bekende grens: de kopie houdt de oude waarde tot de volgende pull.
    const mem = fullWith(
      "oud",
      { type: "item.update", item: item(1, "nieuw") },
      ...deletes(2, 9),
    );
    const { setItem } = mem.backend;
    mem.backend.setItem = (key, value) => {
      if (key.includes(":data:"))
        throw new DOMException("vol", "QuotaExceededError");
      setItem(key, value);
    };
    const { client } = fakeSupabase({
      errorFor: ({ op }) => (op === "delete" ? offline : null),
    });

    const result = await flushOutbox(USER, client, mem.backend);

    expect(result).toMatchObject({ ok: false, syncedCount: 1, queuedCount: 8 });
    expect(attempts(mem)).toEqual(Array(8).fill(1));
    expect(loadLists(USER, mem.backend)?.[0]?.items[0]?.text).toBe("oud");
  });

  it("een andere opslagfout dan vol komt gewoon naar buiten", async () => {
    const mem = fullWithState({});
    mem.backend.setItem = () => {
      throw new TypeError("kapot");
    };
    await expect(
      flushOutbox(USER, failWith(offline), mem.backend),
    ).rejects.toThrow("kapot");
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
