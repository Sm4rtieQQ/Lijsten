import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("../lib/supabase", () => ({
  get supabase() {
    return mocks.client;
  },
  isSupabaseConfigured: true,
}));
// Eén instantie: het slot over tabbladen heen staat in useSync.multitab.spec.ts.
vi.mock("../lib/flushLock", () => ({
  withFlushLock: (_userId: string, fn: () => Promise<unknown>) => fn(),
}));

import { loadQueue, loadTaskQueue } from "../lib/storage";
import { fakeSupabase } from "../lib/testing/fakeSupabase";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * Een wijziging die al verstuurd is terwijl de lokale kopie niet paste
 * (LST-0096): na het versturen staat hij niet meer in de wachtrij, en in de
 * kopie stond hij nooit. Echte sync en opslag, tegen een nep-Supabase.
 */
const USER = "00000000-0000-4000-8000-0000000000e1";
const COPIES = /:(data|tasks|todo-lists):/;

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

/** Keys waarvoor de opslag vol is. */
let fullFor: RegExp | null = null;
/** Zoveel tekens passen er in de opslag (keys en waarden samen). */
let limit = Infinity;
/** Elke gelukte schrijfactie naar een kopie, op volgorde. */
let copyWrites: string[] = [];
let offline = false;
let server: ReturnType<typeof fakeSupabase>;

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}

/** Zoals `App.vue`: eerst de sync binden, dan hydrateren. */
async function start(): Promise<void> {
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

function stop(): void {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
}

async function restartOffline(): Promise<void> {
  stop();
  offline = true;
  await start();
}

/** Verstuurt alles en controleert dat de wachtrijen echt leeg zijn. */
async function send(): Promise<void> {
  expect(await flushNow()).toBe(true);
  expect([...loadQueue(USER), ...loadTaskQueue(USER)]).toEqual([]);
}

const used = (): number =>
  Object.entries({ ...localStorage }).reduce(
    (sum, [key, value]) => sum + key.length + String(value).length,
    0,
  );

/**
 * Een wijziging die nog net in de wachtrij past en niet meer in de kopie.
 * Daarna is er geen teken meer vrij, ook niet bij het versturen.
 */
function changeWhileFull(change: () => void): void {
  limit = Infinity;
  fullFor = COPIES;
  change();
  fullFor = null;
  limit = used();
}

const row = (table: string, id: string) =>
  server.rows(table).find((r) => r.id === id);

beforeEach(async () => {
  fullFor = null;
  limit = Infinity;
  offline = false;
  localStorage.clear();
  server = fakeSupabase({ offline: () => offline });
  mocks.client = server.client;
  const realSetItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    const old = this.getItem(key);
    const size =
      used() - (old === null ? 0 : key.length + old.length) + key.length;
    if (fullFor?.test(key) || size + value.length > limit)
      throw new DOMException("vol", "QuotaExceededError");
    realSetItem.call(this, key, value);
    if (COPIES.test(key)) copyWrites.push(key);
  });
  await start();
  copyWrites = [];
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe("verstuurd terwijl de kopie niet paste (LST-0096)", () => {
  it("lijsten: een nieuwe wijziging overschrijft de verstuurde niet", async () => {
    const listId = ok(LISTS.createNewList("Boodschappen"));
    LISTS.addItem(listId, "Melk");
    const itemId = LISTS.lists.value[0]!.items[0]!.id;
    await send();
    changeWhileFull(() => LISTS.renameItem(itemId, "Havermelk"));
    await send();
    expect(row("list_items", itemId)).toMatchObject({ text: "Havermelk" });

    await restartOffline();
    limit = Infinity; // er is weer plek, bijvoorbeeld door iets te verwijderen
    LISTS.toggleItem(itemId);
    offline = false;
    await send();

    expect(row("list_items", itemId)).toMatchObject({
      text: "Havermelk",
      done: true,
    });
  });

  it("taken: een nieuwe wijziging overschrijft de verstuurde niet", async () => {
    const todoListId = ok(TODO.createTodoList("Huis"));
    const taskId = ok(
      TASKS.addTask({ todoListId, name: "Ramen", plannedDate: null }),
    );
    await send();
    changeWhileFull(() => TASKS.updateTask(taskId, { name: "Ramen lappen" }));
    await send();
    expect(row("tasks", taskId)).toMatchObject({ name: "Ramen lappen" });

    await restartOffline();
    limit = Infinity;
    TASKS.toggleTask(taskId);
    offline = false;
    await send();

    expect(row("tasks", taskId)).toMatchObject({ name: "Ramen lappen" });
    expect(row("tasks", taskId)?.completed_at).not.toBeNull();
  });

  it("een item, gemaakt en weer verwijderd, komt niet terug", async () => {
    const listId = ok(LISTS.createNewList("Boodschappen"));
    LISTS.addItem(listId, "Melk");
    const itemId = LISTS.lists.value[0]!.items[0]!.id;
    changeWhileFull(() => LISTS.deleteItem(itemId));
    await send();
    expect(row("list_items", itemId)).toBeUndefined();

    await restartOffline();

    expect(LISTS.lists.value.map((l) => l.items)).toEqual([[]]);
  });

  it("een taak, gemaakt en weer verwijderd, komt niet terug", async () => {
    const todoListId = ok(TODO.createTodoList("Huis"));
    const taskId = ok(
      TASKS.addTask({ todoListId, name: "Ramen", plannedDate: null }),
    );
    changeWhileFull(() => TASKS.deleteTask(taskId));
    await send();
    expect(row("tasks", taskId)).toBeUndefined();

    await restartOffline();

    expect(TODO.todoLists.value.map((l) => l.title)).toEqual(["Huis"]);
    expect(TASKS.tasks.value).toEqual([]);
  });

  it("een wachtend item in een al verstuurde nieuwe lijst blijft zichtbaar", async () => {
    LISTS.createNewList("Oud");
    await send();
    let listId = "";
    changeWhileFull(() => {
      listId = ok(LISTS.createNewList("Boodschappen"));
    });
    await send();
    changeWhileFull(() => LISTS.addItem(listId, "Melk"));

    await restartOffline();

    expect(
      LISTS.lists.value.map((l) => [l.title, l.items.map((i) => i.text)]),
    ).toEqual([
      ["Boodschappen", ["Melk"]],
      ["Oud", []],
    ]);
  });

  it("een wachtende taak in een al verstuurde nieuwe takenlijst blijft zichtbaar", async () => {
    TODO.createTodoList("Oud");
    await send();
    let todoListId = "";
    changeWhileFull(() => {
      todoListId = ok(TODO.createTodoList("Huis"));
    });
    await send();
    changeWhileFull(() => {
      TASKS.addTask({ todoListId, name: "Ramen", plannedDate: null });
    });

    await restartOffline();

    expect(TODO.todoLists.value.map((l) => l.title)).toEqual(["Huis", "Oud"]);
    expect(TASKS.tasks.value.map((t) => t.name)).toEqual(["Ramen"]);
  });

  it("met internet: een wijziging vóór de eerste pull overschrijft de verstuurde niet", async () => {
    const listId = ok(LISTS.createNewList("Boodschappen"));
    LISTS.addItem(listId, "Melk");
    const itemId = LISTS.lists.value[0]!.items[0]!.id;
    await send();
    changeWhileFull(() => LISTS.renameItem(itemId, "Havermelk"));
    await send();

    stop();
    limit = Infinity;
    const started = start();
    LISTS.toggleItem(itemId);
    await started;
    await flushNow();

    expect(row("list_items", itemId)).toMatchObject({
      text: "Havermelk",
      done: true,
    });
  });
});
