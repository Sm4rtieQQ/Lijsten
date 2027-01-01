import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toRaw } from "vue";

const mocks = vi.hoisted(() => ({
  binders: [] as ((userId: string | null) => void)[],
  pullers: [] as (() => Promise<string | null>)[],
  pullListsFromServer: vi.fn(),
  pullTasksFromServer: vi.fn(),
  pullTodoListsFromServer: vi.fn(),
}));

vi.mock("../lib/supabase", () => ({
  supabase: {},
  isSupabaseConfigured: true,
}));
vi.mock("../lib/sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/sync")>()),
  pullListsFromServer: mocks.pullListsFromServer,
  pullTasksFromServer: mocks.pullTasksFromServer,
  pullTodoListsFromServer: mocks.pullTodoListsFromServer,
}));
// Geen echte sync: de tests zelf legen de wachtrij en halen de server binnen.
vi.mock("./useSync", () => ({
  markDirty: vi.fn(),
  registerPuller: (pull: () => Promise<string | null>) => {
    mocks.pullers.push(pull);
  },
  syncWithServer: vi.fn(() => Promise.resolve()),
  getSyncUser: () => null,
  onSyncUserChange: (bind: (userId: string | null) => void) => {
    mocks.binders.push(bind);
  },
}));

import { blockKeys, compactOutbox, readyEntries } from "../lib/outbox";
import {
  loadLists,
  loadQueue,
  loadTaskQueue,
  saveLists,
  saveQueue,
  saveSyncMeta,
  saveTaskQueue,
  saveTaskSyncMeta,
  saveTasks,
  saveTodoLists,
} from "../lib/storage";
import { flushOutbox } from "../lib/sync";
import { fakeSupabase } from "../lib/testing/fakeSupabase";
import { createId } from "../lib/utils";
import type { List, Task, TodoList } from "../types/app";
import { isParked, type OutboxEntry } from "../types/sync";
import { useLists } from "./useLists";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * Opnieuw starten terwijl de lokale kopie achterloopt op de wachtrij
 * (LST-0089): de opslag was vol, dus de wijziging staat alleen in de wachtrij.
 */
const USER = "user-a";
const COPIES = /:(data|tasks|todo-lists):/;

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

/** Keys waarvoor de opslag vol is. */
let fullFor: RegExp | null = null;
/** Zoveel tekens passen er in de opslag (keys en waarden samen). */
let limit = Infinity;

const used = (): number =>
  Object.entries({ ...localStorage }).reduce(
    (sum, [key, value]) => sum + key.length + String(value).length,
    0,
  );

/** Zonder limiet niet tellen: jsdom leest de opslag traag uit (LST-0116). */
function fits(old: string | null, key: string, value: string): boolean {
  if (limit === Infinity) return true;
  const now = used() - (old === null ? 0 : key.length + old.length);
  return now + key.length + value.length <= limit;
}

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}

/** Zoals `App.vue`: eerst de sync binden, dan hydrateren. */
async function start(): Promise<void> {
  for (const bind of mocks.binders) bind(USER);
  await LISTS.hydrate(USER);
}

/** De app sluit en start opnieuw; de opslag blijft zoals hij is. */
async function restart(): Promise<void> {
  LISTS.reset({ keepStoredData: true });
  for (const bind of mocks.binders) bind(null);
  await start();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T10:00:00") });
  fullFor = null;
  limit = Infinity;
  localStorage.clear();
  const realSetItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (fullFor?.test(key) || !fits(this.getItem(key), key, value))
      throw new DOMException("vol", "QuotaExceededError");
    realSetItem.call(this, key, value);
  });
  await start();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  LISTS.reset({ keepStoredData: true });
  for (const bind of mocks.binders) bind(null);
});

describe("opnieuw starten met een lokale kopie die achterloopt (LST-0089)", () => {
  it("lijsten: de wachtende wijziging staat er weer en een nieuwe bouwt erop voort", async () => {
    const listId = ok(LISTS.createNewList("Boodschappen"));
    LISTS.addItem(listId, "Melk");
    const itemId = LISTS.lists.value[0]!.items[0]!.id;
    fullFor = COPIES;
    LISTS.renameItem(itemId, "Havermelk");

    await restart();

    expect(LISTS.lists.value[0]?.items[0]?.text).toBe("Havermelk");
    LISTS.toggleItem(itemId);
    expect(loadQueue(USER).at(-1)).toMatchObject({
      type: "item.update",
      item: { id: itemId, text: "Havermelk", done: true },
    });
  });

  it("taken: de wachtende wijziging staat er weer en een nieuwe bouwt erop voort", async () => {
    const todoListId = ok(TODO.createTodoList("Huis"));
    const taskId = ok(
      TASKS.addTask({ todoListId, name: "Ramen", plannedDate: null }),
    );
    fullFor = COPIES;
    TASKS.updateTask(taskId, { name: "Ramen lappen" });

    await restart();

    expect(TASKS.tasks.value[0]?.name).toBe("Ramen lappen");
    TASKS.toggleTask(taskId);
    const last = loadTaskQueue(USER).at(-1);
    expect(last).toMatchObject({
      type: "task.update",
      task: { id: taskId, name: "Ramen lappen" },
    });
  });

  it("de open lijst die alleen nog in de wachtrij staat, blijft open", async () => {
    fullFor = COPIES;
    const listId = ok(LISTS.createNewList("Boodschappen"));
    LISTS.addItem(listId, "Melk");
    LISTS.setActiveList(listId);
    expect(loadLists(USER)).toBeNull();

    await restart();

    expect(LISTS.activeListId.value).toBe(listId);
    expect(LISTS.currentList()?.items.map((i) => i.text)).toEqual(["Melk"]);
  });

  it("zonder kopie blijven lijsten en takenlijsten onbekend, maar wat wacht staat er", async () => {
    fullFor = COPIES;
    LISTS.createNewList("Boodschappen");
    TODO.createTodoList("Huis");

    await restart();

    expect(LISTS.listsKnown.value).toBe(false);
    expect(TODO.todoListsKnown.value).toBe(false);
    expect(LISTS.lists.value.map((l) => l.title)).toEqual(["Boodschappen"]);
    expect(TODO.todoLists.value.map((l) => l.title)).toEqual(["Huis"]);
  });

  it("starten met een volle opslag schrijft niets en laat de wachtrij staan", async () => {
    const listId = ok(LISTS.createNewList("Boodschappen"));
    fullFor = COPIES;
    LISTS.addItem(listId, "Melk");
    TODO.createTodoList("Huis");
    const before = JSON.stringify({ ...localStorage });
    fullFor = /./;

    await restart();

    expect(LISTS.lists.value[0]?.items).toHaveLength(1);
    expect(TODO.todoLists.value).toHaveLength(1);
    expect(JSON.stringify({ ...localStorage })).toBe(before);
  });

  it("onleesbare operaties houden het starten niet tegen", async () => {
    LISTS.createNewList("Boodschappen");
    TODO.createTodoList("Huis");
    const broken = (type: string) =>
      ({
        type,
        opId: createId(),
        createdAt: new Date().toISOString(),
        attempts: 0,
        lastError: null,
      }) as unknown as OutboxEntry;
    saveQueue(USER, [
      ...["item.create", "item.reorder", "list.reorder", "nieuw"].map(broken),
      ...loadQueue(USER),
    ]);
    saveTaskQueue(USER, [
      ...["task.update", "task.reorder", "todo_list.create"].map(broken),
      ...loadTaskQueue(USER),
    ]);

    await restart();

    expect(LISTS.lists.value.map((l) => l.title)).toEqual(["Boodschappen"]);
    expect(TODO.todoLists.value.map((l) => l.title)).toEqual(["Huis"]);
    expect(loadQueue(USER)).toHaveLength(5);
  });
});

/** Vaste reeks per `seed` (mulberry32), zodat een fout te herhalen is. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("willekeurige wijzigingen, weigeringen en pulls (LST-0089)", () => {
  let random: () => number;
  const chance = (p: number): boolean => random() < p;
  const pick = <T>(from: readonly T[]): T | undefined =>
    from[Math.floor(random() * from.length)];
  const shuffled = <T>(from: readonly T[]): T[] =>
    from
      .map((value) => ({ value, key: random() }))
      .sort((a, b) => a.key - b.key)
      .map(({ value }) => value);
  let counter = 0;
  const text = (): string => `n${(counter += 1)}`;

  const items = () => LISTS.lists.value.flatMap((l) => l.items);
  const DAYS = [null, "2026-12-07", "2026-12-08"];

  function changeLists(): void {
    const list = pick(LISTS.lists.value);
    const item = pick(items());
    switch (Math.floor(random() * 10)) {
      case 0:
        LISTS.createNewList(text());
        break;
      case 1:
        if (list) LISTS.renameList(list.id, text());
        break;
      case 2:
        if (list) LISTS.deleteList(list.id);
        break;
      case 3:
        LISTS.reorderLists(shuffled(LISTS.lists.value.map((l) => l.id)));
        break;
      case 4:
        if (item) LISTS.renameItem(item.id, text());
        break;
      case 5:
        if (item) LISTS.toggleItem(item.id);
        break;
      case 6:
        if (item) LISTS.deleteItem(item.id);
        break;
      case 7:
        if (list)
          LISTS.reorderItems(list.id, shuffled(list.items.map((i) => i.id)));
        break;
      default:
        if (list) LISTS.addItem(list.id, text());
    }
  }

  function changeTasks(): void {
    const list = pick(TODO.todoLists.value);
    const known = new Set(TODO.todoLists.value.map((l) => l.id));
    const task = pick(TASKS.tasks.value.filter((t) => known.has(t.todoListId)));
    const block = TASKS.tasks.value.filter(
      (t) =>
        task &&
        t.todoListId === task.todoListId &&
        t.plannedDate === task.plannedDate,
    );
    switch (Math.floor(random() * 13)) {
      case 0:
        TODO.createTodoList(text());
        break;
      case 1:
        if (list) TODO.renameTodoList(list.id, text());
        break;
      case 2:
        if (list) TODO.deleteTodoList(list.id);
        break;
      case 3:
        TODO.reorderTodoLists(shuffled(TODO.todoLists.value.map((l) => l.id)));
        break;
      case 4:
        if (task) TASKS.updateTask(task.id, { name: text() });
        break;
      case 5:
        if (task && list) TASKS.updateTask(task.id, { todoListId: list.id });
        break;
      case 6:
        if (task) TASKS.toggleTask(task.id);
        break;
      case 7:
        if (task) TASKS.deleteTask(task.id);
        break;
      case 8:
        TASKS.reorderTasks(shuffled(block.map((t) => t.id)));
        break;
      case 9:
        if (task)
          TASKS.moveTask(
            task.id,
            task.plannedDate,
            shuffled(block.map((t) => t.id)),
          );
        break;
      case 10:
        if (task) TASKS.moveTaskToDate(task.id, "2026-12-08");
        break;
      default:
        if (list)
          TASKS.addTask({
            todoListId: list.id,
            name: text(),
            plannedDate: pick(DAYS) ?? null,
          });
    }
  }

  /** Verstuurt wat kan; de server weigert daarvan ongeveer een derde. */
  function flush(queue: OutboxEntry[]): OutboxEntry[] {
    const blocked = new Set<string>();
    return compactOutbox(queue).flatMap((entry) => {
      const parked = isParked(entry);
      const ready = !parked && readyEntries([entry], blocked).length > 0;
      if (ready && !chance(0.3)) return [];
      for (const key of blockKeys(entry)) blocked.add(key);
      return ready
        ? [
            {
              ...entry,
              attempts: 3,
              lastError: "geweigerd",
              parkedAt: new Date().toISOString(),
            },
          ]
        : [entry];
    });
  }

  /**
   * Echt versturen zonder pull (LST-0096): wat de wachtrij verlaat, moet de
   * kopie in. Is er niets geweigerd, dan is er daarbij geen teken vrij. Een
   * geweigerde operatie krijgt er zelf een foutmelding bij en heeft plek nodig.
   *
   * Soms gaat de app dicht als een request begint (LST-0109). De opslag van dat
   * moment telt dan; de rest van de run is er niet meer.
   */
  let sentFull = 0;
  let closed = 0;
  async function send(): Promise<void> {
    const full = fullFor;
    const refused = pick([0, 0.3, 1]) ?? 0;
    fullFor = null;
    const queued = [...loadQueue(USER), ...loadTaskQueue(USER)];
    if (refused === 0 && !queued.some(isParked)) {
      limit = used();
      sentFull += queued.length;
    }
    const denied = { code: "42501", message: "geweigerd" };
    let closesIn = chance(0.5) ? 1 + Math.floor(random() * 4) : Infinity;
    let closedWith: [string, string][] | null = null;
    const { client } = fakeSupabase({
      allowNonUuidIds: true, // `USER` is geen UUID
      errorFor: () => {
        closesIn -= 1;
        if (closesIn === 0)
          closedWith = Object.entries({ ...localStorage } as Record<
            string,
            string
          >);
        return chance(refused) ? denied : null;
      },
    });
    for (const queue of ["lists", "tasks"] as const) {
      await flushOutbox(USER, client, localStorage, { queue });
    }
    limit = Infinity;
    fullFor = null;
    if (closedWith) {
      closed += 1;
      const before = shown();
      LISTS.reset({ keepStoredData: true });
      for (const bind of mocks.binders) bind(null);
      localStorage.clear();
      for (const [key, value] of closedWith as [string, string][])
        localStorage.setItem(key, value);
      await start();
      expect(shown(), "dicht tijdens het versturen").toEqual(before);
    }
    fullFor = full;
  }

  /** Wat een ander apparaat intussen deed: rijen weg, gewijzigd, erbij en verschoven. */
  function elsewhere<T extends { id: string }>(
    rows: readonly T[],
    change: (row: T) => T,
    create: () => T | null,
  ): T[] {
    const kept = rows
      .filter(() => !chance(0.1))
      .map((row) => (chance(0.2) ? change(row) : row));
    const added = chance(0.4) ? create() : null;
    const next = added ? [added, ...kept] : kept;
    return chance(0.2) ? shuffled(next) : next;
  }

  async function sync(): Promise<void> {
    saveQueue(USER, flush(loadQueue(USER)));
    saveTaskQueue(USER, flush(loadTaskQueue(USER)));
    const now = new Date().toISOString();
    const data: List[] = elsewhere(
      LISTS.lists.value,
      (l) => ({ ...l, title: text() }),
      () => ({ id: createId(), title: text(), createdAt: now, items: [] }),
    ).map((l) => ({
      ...l,
      items: elsewhere(
        l.items,
        (i) => ({ ...i, text: text() }),
        () => ({
          id: createId(),
          listId: l.id,
          text: text(),
          done: false,
          position: 0,
          createdAt: now,
        }),
      ).map((i, position) => ({ ...i, position })),
    }));
    const lists: TodoList[] = elsewhere(
      TODO.todoLists.value,
      (l) => ({ ...l, title: text(), updatedAt: now }),
      () => ({ id: createId(), title: text(), createdAt: now, updatedAt: now }),
    );
    const listIds = new Set(lists.map((l) => l.id));
    const tasks: Task[] = elsewhere(
      TASKS.tasks.value,
      (t) => ({
        ...t,
        name: text(),
        todoListId: pick(lists)?.id ?? t.todoListId,
        position: Math.floor(random() * 5),
        updatedAt: now,
      }),
      () => {
        const list = pick(lists);
        return list
          ? {
              id: createId(),
              todoListId: list.id,
              name: text(),
              description: null,
              plannedDate: null,
              position: Math.floor(random() * 5),
              completedAt: null,
              completedOn: null,
              createdAt: now,
              updatedAt: now,
            }
          : null;
      },
    ).filter((t) => listIds.has(t.todoListId));
    mocks.pullListsFromServer.mockResolvedValue({ data, error: null });
    const result = { error: null, missingTable: false };
    mocks.pullTasksFromServer.mockResolvedValue({ ...result, data: tasks });
    mocks.pullTodoListsFromServer.mockResolvedValue({ ...result, data: lists });
    for (const pull of mocks.pullers) expect(await pull()).toBeNull();
  }

  /** Taken op id: hun volgorde in de cache telt niet, het scherm sorteert zelf. */
  const shown = () =>
    JSON.parse(
      JSON.stringify({
        lists: toRaw(LISTS.lists.value),
        todoLists: toRaw(TODO.todoLists.value),
        tasks: [...toRaw(TASKS.tasks.value)].sort((a, b) =>
          a.id < b.id ? -1 : 1,
        ),
      }),
    ) as { lists: List[]; todoLists: TodoList[]; tasks: Task[] };

  it("na opnieuw starten staat er precies wat er stond", async () => {
    let waiting = 0;
    let parked = 0;
    let behind = 0;
    for (let seed = 1; seed <= 150; seed += 1) {
      random = randomFrom(seed);
      fullFor = null;
      LISTS.reset({ keepStoredData: true });
      localStorage.clear();
      for (const bind of mocks.binders) bind(null);
      const meta = { lastSyncedAt: new Date().toISOString(), lastError: null };
      saveSyncMeta(USER, meta);
      saveTaskSyncMeta(USER, meta);
      // Zonder kopie bewaart het versturen er ook geen (LST-0096).
      saveLists(USER, []);
      saveTodoLists(USER, []);
      saveTasks(USER, []);
      await start();
      for (let step = 0; step < 60; step += 1) {
        vi.setSystemTime(Date.now() + 1000);
        if (chance(0.08)) {
          // Een pull die niet past, is er na een herstart nooit (geen wachtrij).
          fullFor = null;
          await sync();
        } else if (chance(0.1)) {
          await send();
        } else {
          if (chance(0.15)) fullFor = fullFor ? null : COPIES;
          if (chance(0.5)) changeLists();
          else changeTasks();
        }
        if (!chance(0.15)) continue;
        const before = shown();
        const queues = [loadQueue(USER), loadTaskQueue(USER)];
        if (JSON.stringify(loadLists(USER)) !== JSON.stringify(before.lists))
          behind += 1;
        await restart();
        expect(shown(), `seed ${seed}, stap ${step}`).toEqual(before);
        expect([loadQueue(USER), loadTaskQueue(USER)]).toEqual(queues);
        waiting += queues.flat().length;
        parked += queues.flat().filter(isParked).length;
      }
    }
    // De test raakt echt wat hij moet raken.
    expect(waiting).toBeGreaterThan(1000);
    expect(parked).toBeGreaterThan(200);
    expect(behind).toBeGreaterThan(200);
    expect(sentFull).toBeGreaterThan(200);
    expect(closed).toBeGreaterThan(100);
    // Ruim: dit is puur rekenwerk (150 runs) en duurt op een drukke machine
    // langer dan de standaard 5 seconden (LST-0116).
  }, 20_000);
});
