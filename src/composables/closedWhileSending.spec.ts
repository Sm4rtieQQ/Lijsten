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

import { createOutboxEntry } from "../lib/outbox";
import { loadQueue, loadTaskQueue, saveQueue } from "../lib/storage";
import { fakeSupabase } from "../lib/testing/fakeSupabase";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, useSync } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * De app gaat dicht terwijl hij verstuurt (LST-0109): een create kan dan al op
 * de server staan. Een latere wijziging of verwijdering moet toch aankomen.
 * Echte sync en opslag, tegen een nep-Supabase.
 */
const USER = "00000000-0000-4000-8000-0000000000f1";

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

/** Hoe het request met de create afloopt. */
interface Ending {
  name: string;
  /** Komt de create aan op de server? */
  arrives: boolean;
  /** De app gaat dicht zodra dit zoveelste request begint; `null` = blijft open. */
  closeAt: number | null;
}

const ENDINGS: Ending[] = [
  { name: "dicht na het antwoord", arrives: true, closeAt: 2 },
  { name: "dicht vóór het antwoord", arrives: true, closeAt: 1 },
  { name: "dicht, nooit aangekomen", arrives: false, closeAt: 1 },
  { name: "open, het antwoord bleef weg", arrives: true, closeAt: null },
];

let requests = 0;
/** Wordt aangeroepen als een request begint, met zijn volgnummer. */
let onRequest: (count: number) => void = () => {};
let isOffline: (count: number) => boolean = () => false;
let isAnswerLost: (count: number) => boolean = () => false;
let server: ReturnType<typeof fakeSupabase>;

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}

/** Zonder internet probeert de app niets te versturen (`doFlush`). */
function setOnline(online: boolean): void {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
}

async function start(): Promise<void> {
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

function stop(): void {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
}

/**
 * Verstuurt één request, dat afloopt zoals `ending` zegt. Daarna is er geen
 * internet; ging de app dicht, dan start hij opnieuw met de opslag van dat
 * moment.
 */
async function sendOne({ arrives, closeAt }: Ending): Promise<void> {
  let closedWith: [string, string][] = [];
  requests = 0;
  onRequest = (count) => {
    if (count === closeAt)
      closedWith = Object.entries({ ...localStorage } as Record<
        string,
        string
      >);
  };
  isOffline = (count) => count > 1 || !arrives;
  isAnswerLost = () => closeAt === null;
  await flushNow();
  onRequest = () => {};
  isOffline = isAnswerLost = () => false;
  setOnline(false);
  if (closeAt === null) return;
  if (closedWith.length === 0) throw new Error("de app ging niet dicht");
  stop();
  localStorage.clear();
  for (const [key, value] of closedWith) localStorage.setItem(key, value);
  await start();
}

/** Verstuurt alles en controleert dat de wachtrijen echt leeg zijn. */
async function send(): Promise<void> {
  setOnline(true);
  expect(await flushNow()).toBe(true);
  expect([...loadQueue(USER), ...loadTaskQueue(USER)]).toEqual([]);
}

const row = (table: string, id: string) =>
  server.rows(table).find((r) => r.id === id);

beforeEach(async () => {
  setOnline(true);
  localStorage.clear();
  server = fakeSupabase({
    offline: () => {
      requests += 1;
      onRequest(requests);
      return isOffline(requests);
    },
    answerLost: () => isAnswerLost(requests),
  });
  mocks.client = server.client;
  await start();
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe.each(ENDINGS)("een nieuw iets, $name (LST-0109)", (ending) => {
  /** Loopt het request af zoals bedoeld, dan staat de rij er wel of niet. */
  async function sendCreate(table: string, id: string): Promise<void> {
    await sendOne(ending);
    expect(row(table, id) !== undefined).toBe(ending.arrives);
  }

  /** Een item in een lijst die al op de server staat; er wacht iets achter. */
  async function sentItem(): Promise<{ listId: string; itemId: string }> {
    const listId = ok(LISTS.createNewList("Boodschappen"));
    await send();
    LISTS.addItem(listId, "Melk");
    const itemId = LISTS.lists.value[0]!.items[0]!.id;
    LISTS.renameList(listId, "Markt");
    await sendCreate("list_items", itemId);
    return { listId, itemId };
  }

  async function sentTask(): Promise<{ todoListId: string; taskId: string }> {
    const todoListId = ok(TODO.createTodoList("Huis"));
    await send();
    const taskId = ok(
      TASKS.addTask({ todoListId, name: "Ramen", plannedDate: null }),
    );
    TODO.renameTodoList(todoListId, "Tuin");
    await sendCreate("tasks", taskId);
    return { todoListId, taskId };
  }

  async function sentList(): Promise<string> {
    const listId = ok(LISTS.createNewList("Boodschappen"));
    LISTS.addItem(listId, "Melk");
    await sendCreate("lists", listId);
    return listId;
  }

  async function sentTodoList(): Promise<string> {
    const id = ok(TODO.createTodoList("Huis"));
    TASKS.addTask({ todoListId: id, name: "Ramen", plannedDate: null });
    await sendCreate("todo_lists", id);
    return id;
  }

  it("item: een latere wijziging komt aan", async () => {
    const { itemId } = await sentItem();
    LISTS.renameItem(itemId, "Havermelk");
    await send();
    expect(row("list_items", itemId)).toMatchObject({ text: "Havermelk" });
  });

  it("item: een latere verwijdering komt aan", async () => {
    const { itemId } = await sentItem();
    LISTS.deleteItem(itemId);
    await send();
    expect(row("list_items", itemId)).toBeUndefined();
  });

  it("taak: een latere wijziging komt aan", async () => {
    const { taskId } = await sentTask();
    TASKS.updateTask(taskId, { name: "Ramen lappen" });
    await send();
    expect(row("tasks", taskId)).toMatchObject({ name: "Ramen lappen" });
  });

  it("taak: een latere verwijdering komt aan", async () => {
    const { taskId } = await sentTask();
    TASKS.deleteTask(taskId);
    await send();
    expect(row("tasks", taskId)).toBeUndefined();
  });

  it("taak: een verhuizing komt aan, ook als de nieuwe lijst daarna weggaat", async () => {
    const other = ok(TODO.createTodoList("Zolder"));
    const { taskId } = await sentTask();
    TASKS.updateTask(taskId, { todoListId: other });
    TODO.deleteTodoList(other);
    await send();
    expect(row("tasks", taskId)).toBeUndefined();
  });

  it("lijst: een nieuwe naam komt aan", async () => {
    const listId = await sentList();
    LISTS.renameList(listId, "Markt");
    await send();
    expect(row("lists", listId)).toMatchObject({ title: "Markt" });
    expect(server.rows("list_items")).toHaveLength(1);
  });

  it("lijst: een latere verwijdering komt aan", async () => {
    const listId = await sentList();
    LISTS.deleteList(listId);
    await send();
    expect(server.rows("lists")).toEqual([]);
  });

  it("takenlijst: een nieuwe naam komt aan", async () => {
    const id = await sentTodoList();
    TODO.renameTodoList(id, "Tuin");
    await send();
    expect(row("todo_lists", id)).toMatchObject({ title: "Tuin" });
    expect(server.rows("tasks")).toHaveLength(1);
  });

  it("takenlijst: een latere verwijdering komt aan", async () => {
    const id = await sentTodoList();
    TODO.deleteTodoList(id);
    await send();
    expect(server.rows("todo_lists")).toEqual([]);
  });
});

describe("dicht tijdens het versturen: de rest (LST-0109)", () => {
  const closed = ENDINGS[1]!;

  it("na opnieuw starten is een onderbroken create geen fout", async () => {
    LISTS.createNewList("Boodschappen");
    await sendOne(closed);

    // Zonder internet is de pill altijd rood; kijk dus naar de stand daarna.
    setOnline(true);
    bindSyncUser(USER);
    expect(loadQueue(USER)).toHaveLength(1);
    expect(useSync().status.value).toBe("pending");
  });

  it("wisselt de gebruiker tijdens het versturen, dan blijft alles bij de eerste", async () => {
    const other = "00000000-0000-4000-8000-0000000000f2";
    const listId = ok(LISTS.createNewList("Boodschappen"));
    LISTS.addItem(listId, "Melk");
    saveQueue(other, [
      createOutboxEntry({ type: "list.update", listId, title: "Van B" }),
    ]);
    const queueOfOther = loadQueue(other);
    requests = 0;
    onRequest = (count) => {
      if (count !== 1) return;
      stop(); // de sessie eindigt buiten de gebruiker om: de opslag blijft
      bindSyncUser(other);
    };
    isOffline = (count) => count > 1;
    await flushNow();
    onRequest = () => {};
    isOffline = () => false;

    expect(loadQueue(other)).toEqual(queueOfOther);
    // De lijst is verstuurd en weg; het item is mislukt en wacht nog.
    expect(loadQueue(USER).map((entry) => entry.type)).toEqual(["item.create"]);

    bindSyncUser(null);
    setOnline(false);
    await start();
    LISTS.renameList(listId, "Markt");
    await send();
    expect(row("lists", listId)).toMatchObject({ title: "Markt" });
    expect(server.rows("list_items")).toHaveLength(1);
  });

  it("een wachtrij van een oudere versie (zonder merkteken) gaat gewoon mee", async () => {
    const listId = "00000000-0000-4000-8000-0000000000a1";
    const old = { attempts: 0, lastError: null, createdAt: "2026-12-07" };
    localStorage.setItem(
      `lijstjes:queue:${USER}`,
      JSON.stringify([
        { ...old, opId: "1", type: "list.create", listId, title: "Oud" },
        { ...old, opId: "2", type: "list.update", listId, title: "Nieuw" },
      ]),
    );
    requests = 0;
    await send();
    expect(requests).toBe(1);
    expect(row("lists", listId)).toMatchObject({ title: "Nieuw" });
  });
});
