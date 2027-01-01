import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadQueue, loadTaskQueue } from "../lib/storage";
import { fakeSupabase, type FakeRequest } from "../lib/testing/fakeSupabase";

/**
 * Een geparkeerde wijziging weggooien (LST-0070), met de echte composables,
 * wachtrijen en merge tegen een nep-Supabase die schrijven weigert: daarna
 * staat overal weer de versie van de server.
 */

const mocks = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("../lib/supabase", () => ({
  get supabase() {
    return mocks.client;
  },
  isSupabaseConfigured: true,
}));
vi.mock("../lib/flushLock", () => ({
  withFlushLock: (_userId: string, fn: () => Promise<unknown>) => fn(),
}));

import { useLists } from "./useLists";
import { bindSyncUser, syncWithServer, useSync } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

const USER = "00000000-0000-4000-8000-0000000000e1";
const LIST = "6f1e2d3c-4b5a-4968-8776-655443322110";
const ITEM = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const TODO = "7f1e2d3c-4b5a-4968-8776-655443322110";
const TASK = "b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const OLD_TASK = "c1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const OLD_DAY = "2026-01-05";
const AT = "2026-12-01T09:00:00.000Z";

const { status, parked, parkedWithLater, queueLength, discardParked } =
  useSync();
const L = useLists();
const T = useTasks();
const D = useTodoLists();

let server: ReturnType<typeof fakeSupabase>;
/** Weigert de server het schrijven (blijvend, dus parkeren)? */
let refuses: (request: FakeRequest) => boolean;

const setOnline = (value: boolean): void => {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value,
  });
};

const taskRow = (id: string, patch: Record<string, unknown> = {}) => ({
  id,
  owner_id: USER,
  todo_list_id: TODO,
  name: "Tandarts bellen",
  description: null,
  planned_date: null,
  position: 0,
  completed_at: null,
  completed_on: null,
  created_at: AT,
  updated_at: AT,
  ...patch,
});

/** Drie weigeringen op rij: de wijziging is geparkeerd. */
async function park(): Promise<void> {
  for (let i = 0; i < 3; i++) await syncWithServer();
  expect(parked.value).toHaveLength(1);
  expect(status.value).toBe("error");
}

async function discardOnly(): Promise<void> {
  await discardParked(parked.value[0]!.opId);
  expect(parked.value).toEqual([]);
  expect(loadQueue(USER)).toEqual([]);
  expect(loadTaskQueue(USER)).toEqual([]);
  expect(status.value).toBe("synced");
}

const itemTexts = (): string[] =>
  L.lists.value.flatMap((list) => list.items.map((item) => item.text));
const taskNames = (): string[] => T.tasks.value.map((task) => task.name);

beforeEach(async () => {
  setOnline(true);
  localStorage.clear();
  refuses = (request) => request.op !== "select";
  server = fakeSupabase({
    errorFor: (request) =>
      refuses(request)
        ? { code: "42501", message: "row-level security policy" }
        : null,
  });
  mocks.client = server.client;
  server.seed("lists", {
    id: LIST,
    owner_id: USER,
    title: "Boodschappen",
    created_at: AT,
  });
  server.seed("list_items", {
    id: ITEM,
    list_id: LIST,
    text: "Melk",
    done: false,
    position: 0,
    created_at: AT,
  });
  server.seed("todo_lists", {
    id: TODO,
    owner_id: USER,
    title: "Klussen",
    position: 0,
    created_at: AT,
    updated_at: AT,
  });
  server.seed("tasks", taskRow(TASK));
  bindSyncUser(USER);
  L.hydrate(USER);
  await syncWithServer();
  expect(itemTexts()).toEqual(["Melk"]);
  expect(taskNames()).toEqual(["Tandarts bellen"]);
});

afterEach(() => {
  L.reset();
  bindSyncUser(null);
  setOnline(true);
});

describe("discardParked — lijsten (LST-0070)", () => {
  it("een nieuw item verdwijnt", async () => {
    L.addItem(LIST, "Havermelk");
    await park();
    expect(itemTexts()).toEqual(["Havermelk", "Melk"]);
    await discardOnly();
    expect(itemTexts()).toEqual(["Melk"]);
  });

  it("een gewijzigd item gaat terug", async () => {
    L.renameItem(ITEM, "Karnemelk");
    await park();
    await discardOnly();
    expect(itemTexts()).toEqual(["Melk"]);
  });

  it("een verwijderd item komt terug", async () => {
    L.deleteItem(ITEM);
    await park();
    expect(itemTexts()).toEqual([]);
    await discardOnly();
    expect(itemTexts()).toEqual(["Melk"]);
  });

  it("een nieuw lijstje verdwijnt met alles wat erin wacht", async () => {
    const created = L.createNewList("Vakantie");
    if (!created.ok) throw new Error("niet aangemaakt");
    L.addItem(created.id, "Tent");
    await park();
    expect(loadQueue(USER)).toHaveLength(2);
    await discardOnly();
    expect(L.lists.value.map((list) => list.title)).toEqual(["Boodschappen"]);
  });

  it("een gewijzigd lijstje gaat terug, een verwijderd lijstje komt terug", async () => {
    L.renameList(LIST, "Winkel");
    await park();
    await discardOnly();
    expect(L.lists.value.map((list) => list.title)).toEqual(["Boodschappen"]);

    L.deleteList(LIST);
    await park();
    expect(L.lists.value).toEqual([]);
    await discardOnly();
    expect(itemTexts()).toEqual(["Melk"]);
  });

  it("een lijst die elders verwijderd is: de wijziging staat er nog, en weggooien maakt groen", async () => {
    L.renameItem(ITEM, "Karnemelk");
    await park();
    server.tables.get("lists")!.clear();
    await syncWithServer();

    expect(L.lists.value).toEqual([]);
    expect(parked.value[0]).toMatchObject({ item: { text: "Karnemelk" } });
    await discardOnly();
  });
});

describe("discardParked — taken (LST-0070)", () => {
  it("een nieuwe taak verdwijnt", async () => {
    T.addTask({ todoListId: TODO, name: "Ramen lappen" });
    await park();
    expect(taskNames()).toContain("Ramen lappen");
    await discardOnly();
    expect(taskNames()).toEqual(["Tandarts bellen"]);
  });

  it("een geweigerde verhuizing uit een verwijderde takenlijst: de lijst komt terug met de taak", async () => {
    const target = D.createTodoList("Tuin");
    if (!target.ok) throw new Error("niet aangemaakt");
    // Alleen het schrijven van taken wordt geweigerd.
    refuses = (request) => request.op !== "select" && request.table === "tasks";
    await syncWithServer();
    T.updateTask(TASK, { todoListId: target.id });
    await park();
    D.deleteTodoList(TODO);
    await syncWithServer();
    expect(D.todoLists.value.map((list) => list.title)).toEqual(["Tuin"]);

    await discardOnly();

    expect(server.tables.get("todo_lists")!.has(TODO)).toBe(true);
    expect(D.todoLists.value.map((list) => list.title).sort()).toEqual([
      "Klussen",
      "Tuin",
    ]);
    expect(T.tasks.value).toMatchObject([
      { name: "Tandarts bellen", todoListId: TODO },
    ]);
  });

  it("weet welke geparkeerde wijziging latere meeneemt", async () => {
    T.updateTask(TASK, { name: "Kapper bellen" });
    await park();
    expect([...parkedWithLater.value]).toEqual([]);
    T.updateTask(TASK, { name: "Kapper mailen" });
    expect([...parkedWithLater.value]).toEqual([parked.value[0]!.opId]);
    await discardOnly();
    expect([...parkedWithLater.value]).toEqual([]);
    expect(taskNames()).toEqual(["Tandarts bellen"]);
  });

  it("een gewijzigde taak gaat terug, een verwijderde taak komt terug", async () => {
    T.updateTask(TASK, { name: "Kapper bellen" });
    await park();
    await discardOnly();
    expect(taskNames()).toEqual(["Tandarts bellen"]);

    T.deleteTask(TASK);
    await park();
    expect(taskNames()).toEqual([]);
    await discardOnly();
    expect(taskNames()).toEqual(["Tandarts bellen"]);
  });

  it("een nieuwe takenlijst verdwijnt met alles wat erin wacht", async () => {
    const created = D.createTodoList("Tuin");
    if (!created.ok) throw new Error("niet aangemaakt");
    T.addTask({ todoListId: created.id, name: "Snoeien" });
    await park();
    await discardOnly();
    expect(D.todoLists.value.map((list) => list.title)).toEqual(["Klussen"]);
    expect(taskNames()).toEqual(["Tandarts bellen"]);
  });

  it("een taak die naar de weggegooide lijst verhuisd was, blijft staan zolang een eerdere wijziging wacht", async () => {
    T.updateTask(TASK, { name: "Kapper bellen" });
    await park();
    const created = D.createTodoList("Tuin");
    if (!created.ok) throw new Error("niet aangemaakt");
    for (let i = 0; i < 3; i++) await syncWithServer();
    T.updateTask(TASK, { todoListId: created.id });
    const list = parked.value.find((e) => e.type === "todo_list.create")!;

    await discardParked(list.opId);

    expect(D.todoLists.value.map((l) => l.title)).toEqual(["Klussen"]);
    expect(T.tasks.value).toMatchObject([
      { id: TASK, name: "Kapper bellen", todoListId: TODO },
    ]);
    await discardOnly();
    expect(taskNames()).toEqual(["Tandarts bellen"]);
  });

  it("een verwijderde takenlijst komt terug, met zijn taken", async () => {
    D.deleteTodoList(TODO);
    await park();
    await discardOnly();
    expect(D.todoLists.value.map((list) => list.title)).toEqual(["Klussen"]);
    expect(taskNames()).toEqual(["Tandarts bellen"]);
  });

  it("een taak waarvan de takenlijst elders verwijderd is, gaat uit de cache", async () => {
    T.updateTask(TASK, { name: "Kapper bellen" });
    await park();
    server.tables.get("todo_lists")!.clear();
    server.tables.get("tasks")!.clear();
    await syncWithServer();

    expect(D.todoLists.value).toEqual([]);
    expect(taskNames()).toEqual(["Kapper bellen"]);
    await discardOnly();
    expect(taskNames()).toEqual([]);
  });

  it("een taak op een geopende oudere dag gaat ook terug", async () => {
    server.seed(
      "tasks",
      taskRow(OLD_TASK, {
        name: "Oude taak",
        completed_at: `${OLD_DAY}T12:00:00.000Z`,
        completed_on: OLD_DAY,
      }),
    );
    await T.loadTasksForDay(OLD_DAY);
    T.updateTask(OLD_TASK, { name: "Anders" });
    await park();
    const names = () => T.olderDays.value[OLD_DAY]!.map((task) => task.name);
    expect(names()).toEqual(["Anders"]);
    await discardOnly();
    expect(names()).toEqual(["Oude taak"]);
  });

  it("lukt het herladen van die dag niet, dan is de pill rood en haalt de volgende sync hem alsnog", async () => {
    server.seed(
      "tasks",
      taskRow(OLD_TASK, {
        name: "Oude taak",
        completed_at: `${OLD_DAY}T12:00:00.000Z`,
        completed_on: OLD_DAY,
      }),
    );
    await T.loadTasksForDay(OLD_DAY);
    T.updateTask(OLD_TASK, { name: "Anders" });
    await park();
    const names = () => T.olderDays.value[OLD_DAY]!.map((task) => task.name);
    // De tweede leesactie van de taken is die van de oudere dag.
    let reads = 0;
    refuses = (request) =>
      request.op !== "select" || (request.table === "tasks" && ++reads === 2);

    await discardParked(parked.value[0]!.opId);
    expect(names()).toEqual(["Anders"]);
    expect(status.value).toBe("error");

    refuses = (request) => request.op !== "select";
    await syncWithServer();
    expect(names()).toEqual(["Oude taak"]);
    expect(status.value).toBe("synced");
  });
});

describe("discardParked — verloop (LST-0070)", () => {
  it("andere geparkeerde wijzigingen blijven staan", async () => {
    L.addItem(LIST, "Havermelk");
    await park();
    T.updateTask(TASK, { name: "Kapper bellen" });
    for (let i = 0; i < 3; i++) await syncWithServer();
    expect(parked.value).toHaveLength(2);

    await discardParked(parked.value[0]!.opId);

    expect(parked.value.map((entry) => entry.type)).toEqual(["task.update"]);
    expect(status.value).toBe("error");
    expect(itemTexts()).toEqual(["Melk"]);
    expect(taskNames()).toEqual(["Kapper bellen"]);
  });

  it("offline gaat de wijziging weg; de versie van de server komt bij de volgende sync", async () => {
    L.renameItem(ITEM, "Karnemelk");
    await park();
    setOnline(false);
    window.dispatchEvent(new Event("offline"));

    await discardParked(parked.value[0]!.opId);

    expect(parked.value).toEqual([]);
    expect(queueLength.value).toBe(0);
    expect(loadQueue(USER)).toEqual([]);
    expect(itemTexts()).toEqual(["Karnemelk"]);

    setOnline(true);
    window.dispatchEvent(new Event("online"));
    await syncWithServer();
    expect(itemTexts()).toEqual(["Melk"]);
    expect(status.value).toBe("synced");
  });

  it("offline verdwijnt een nieuw lijstje of een nieuwe takenlijst meteen, met de inhoud", async () => {
    const list = L.createNewList("Vakantie");
    const todo = D.createTodoList("Tuin");
    if (!list.ok || !todo.ok) throw new Error("niet aangemaakt");
    L.addItem(list.id, "Tent");
    T.addTask({ todoListId: todo.id, name: "Snoeien" });
    for (let i = 0; i < 3; i++) await syncWithServer();
    expect(parked.value).toHaveLength(2);
    L.setActiveList(list.id);
    setOnline(false);
    window.dispatchEvent(new Event("offline"));

    for (const { opId } of [...parked.value]) await discardParked(opId);

    expect(L.lists.value.map((l) => l.title)).toEqual(["Boodschappen"]);
    expect(L.activeListId.value).toBeNull();
    expect(D.todoLists.value.map((l) => l.title)).toEqual(["Klussen"]);
    expect(taskNames()).toEqual(["Tandarts bellen"]);
    // Ook na een herstart: de cache is mee opgeschoond.
    expect(localStorage.getItem(`lijstjes:data:${USER}`)).not.toContain("Tent");
    expect(localStorage.getItem(`lijstjes:tasks:${USER}`)).not.toContain(
      "Snoeien",
    );
  });

  it("offline verdwijnen een nieuw item en een nieuwe taak meteen", async () => {
    L.addItem(LIST, "Havermelk");
    T.addTask({ todoListId: TODO, name: "Ramen lappen" });
    for (let i = 0; i < 3; i++) await syncWithServer();
    setOnline(false);
    window.dispatchEvent(new Event("offline"));

    for (const { opId } of [...parked.value]) await discardParked(opId);

    expect(itemTexts()).toEqual(["Melk"]);
    expect(taskNames()).toEqual(["Tandarts bellen"]);
  });

  it("wat tijdens een lopende sync wordt weggegooid, wordt niet meer verstuurd", async () => {
    L.renameItem(ITEM, "Karnemelk");
    L.renameList(LIST, "Winkel");
    for (let i = 0; i < 6; i++) await syncWithServer();
    expect(parked.value.map((entry) => entry.type)).toEqual([
      "item.update",
      "list.update",
    ]);
    // De server neemt nu alles aan; het weggooien valt tijdens het eerste request.
    const second = parked.value[1]!.opId;
    const before = server.requests.length;
    let discarding: Promise<void> | undefined;
    refuses = (request) => {
      if (request.op !== "select") discarding ??= discardParked(second);
      return false;
    };
    await syncWithServer();
    await discarding;

    const writes = server.requests
      .slice(before)
      .filter((request) => request.op !== "select")
      .map((request) => request.table);
    expect(writes).toEqual(["list_items"]);
    expect(L.lists.value.map((list) => list.title)).toEqual(["Boodschappen"]);
    expect(parked.value).toEqual([]);
  });

  it("wat tijdens een lopende sync alsnog gelukt is, neemt niets meer mee bij het weggooien", async () => {
    L.createNewList("Klusmarkt");
    const { id } = L.lists.value.find((l) => l.title === "Klusmarkt")!;
    await park();
    L.addItem(id, "Schroeven");
    L.renameList(id, "Bouwmarkt");
    const { opId } = parked.value[0]!;
    let discarding: Promise<void> | undefined;
    refuses = (request) => {
      // Het lijstje is aangenomen en het item is onderweg; de nieuwe naam wacht.
      if (request.op !== "select" && request.table === "list_items") {
        discarding ??= discardParked(opId);
      }
      return false;
    };
    await syncWithServer();
    await discarding;

    expect(discarding).toBeDefined();
    expect(L.lists.value.map((l) => l.title).sort()).toEqual([
      "Boodschappen",
      "Bouwmarkt",
    ]);
    // De nep-server voegt items niet in hun lijst: kijk in de tabel zelf.
    const saved = [...server.tables.get("list_items")!.values()].filter(
      (row) => row.id !== ITEM,
    );
    expect(saved).toMatchObject([{ list_id: id, text: "Schroeven" }]);
    expect(parked.value).toEqual([]);
    expect(loadQueue(USER)).toEqual([]);
  });

  it("weggooien tijdens een lopende sync: daarna volgt een nieuwe", async () => {
    L.renameItem(ITEM, "Karnemelk");
    await park();
    const running = syncWithServer();
    const before = server.requests.length;

    await Promise.all([running, discardParked(parked.value[0]!.opId)]);

    const pulls = server.requests
      .slice(before)
      .filter((r) => r.table === "lists" && r.op === "select");
    expect(pulls).toHaveLength(2);
    expect(parked.value).toEqual([]);
    expect(itemTexts()).toEqual(["Melk"]);
  });

  it("uitloggen leegt de geparkeerde wijzigingen in het scherm, niet de opslag", async () => {
    L.renameItem(ITEM, "Karnemelk");
    await park();
    bindSyncUser(null);
    expect(parked.value).toEqual([]);
    expect(loadQueue(USER)).toHaveLength(1);
  });
});
