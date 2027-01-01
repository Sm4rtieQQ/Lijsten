import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  markDirty: vi.fn(),
  registerPuller: vi.fn(),
  pullListsFromServer: vi.fn(),
  /** Standaard geen server; de pull-tests zetten hier een nep-client neer. */
  supabase: null as object | null,
}));
const mockMarkDirty = mocks.markDirty;

// Geen server (tenzij een pull-test er een neerzet): de pull stopt dan meteen,
// zodat alleen de lokale cache en de outbox getest worden. `syncWithServer` is
// een stub; de pull wordt in de pull-tests direct aangeroepen.
vi.mock("../lib/supabase", () => ({
  get supabase() {
    return mocks.supabase;
  },
  isSupabaseConfigured: false,
}));
vi.mock("../lib/sync", () => ({
  pullListsFromServer: mocks.pullListsFromServer,
}));
vi.mock("./useSync", () => ({
  markDirty: mocks.markDirty,
  registerPuller: mocks.registerPuller,
  syncWithServer: vi.fn(() => Promise.resolve()),
}));

import { createOutboxEntry } from "../lib/outbox";
import { PULL_DROPPED } from "../types/sync";
import {
  LIST_TITLE_REQUIRED,
  LIST_TITLE_TOO_LONG,
} from "../lib/taskValidation";
import {
  loadLists,
  loadQueue,
  loadTodoTab,
  loadView,
  saveLists,
  saveQueue,
  saveTodoTab,
  saveView,
} from "../lib/storage";
import {
  createList,
  createListItem,
  type List,
  type TodoList,
} from "../types/app";
import { todoLists, todoListsKnown } from "./todoListState";
import { useLists } from "./useLists";

const USER = "user-a";
const L = useLists();

/** Outbox van USER als lijst van operatietypes. */
function opTypes(): string[] {
  return loadQueue(USER).map((entry) => entry.type);
}

beforeEach(async () => {
  localStorage.clear();
  L.reset();
  todoLists.value = [];
  todoListsKnown.value = false;
  mockMarkDirty.mockClear();
  await L.hydrate(USER);
});

/** Maakt een lijstje met een geldige titel en geeft het id terug. */
function mk(title: string): string {
  const result = L.createNewList(title);
  if (!result.ok) throw new Error("lijstje niet aangemaakt");
  return result.id;
}

describe("useLists — mutaties via cache + outbox (AGENTS.md §7)", () => {
  it("createNewList: bovenaan, in de cache en als list.create in de outbox", () => {
    const first = mk("Eerste");
    const second = mk(" Tweede ");
    expect(L.lists.value.map((l) => l.id)).toEqual([second, first]);
    expect(L.lists.value[0]?.title).toBe("Tweede");
    expect(loadLists(USER)?.length).toBe(2);
    expect(opTypes()).toEqual(["list.create", "list.create"]);
    expect(mockMarkDirty).toHaveBeenCalled();
  });

  it("createNewList: een lege of te lange titel wordt geweigerd, zonder terugval op 'Nieuw lijstje'", () => {
    expect(L.createNewList("  ")).toEqual({
      ok: false,
      error: LIST_TITLE_REQUIRED,
    });
    expect(L.createNewList("x".repeat(25))).toEqual({
      ok: false,
      error: LIST_TITLE_TOO_LONG,
    });
    expect(L.createNewList("x".repeat(24)).ok).toBe(true);
    expect(L.lists.value).toHaveLength(1);
    expect(opTypes()).toEqual(["list.create"]);
  });

  it("renameList: trimt en weigert een lege titel", () => {
    const id = mk("Oud");
    expect(L.renameList(id, "  Nieuw  ")).toEqual({ ok: true, id });
    expect(L.renameList(id, "   ")).toEqual({
      ok: false,
      error: LIST_TITLE_REQUIRED,
    });
    expect(L.lists.value[0]?.title).toBe("Nieuw");
    expect(opTypes()).toEqual(["list.create", "list.update"]);
  });

  it("renameList: een titel van meer dan 24 tekens wordt geweigerd", () => {
    const id = mk("Oud");
    expect(L.renameList(id, "x".repeat(25))).toEqual({
      ok: false,
      error: LIST_TITLE_TOO_LONG,
    });
    expect(L.renameList(id, "x".repeat(24)).ok).toBe(true);
  });

  it("renameList: een oude titel van meer dan 24 tekens mag worden ingekort of gecorrigeerd, niet verlengd", () => {
    const id = mk("x".repeat(24));
    L.lists.value = L.lists.value.map((l) => ({ ...l, title: "y".repeat(40) }));
    expect(L.renameList(id, "z".repeat(30)).ok).toBe(true);
    expect(L.renameList(id, "z".repeat(31))).toEqual({
      ok: false,
      error: LIST_TITLE_TOO_LONG,
    });
  });

  it("renameList: dezelfde titel stuurt geen list.update", () => {
    const id = mk("Oud");
    expect(L.renameList(id, " Oud ")).toEqual({ ok: true, id });
    expect(opTypes()).toEqual(["list.create"]);
  });

  it("listsKnown: pas waar na een cache, een pull of een eigen lijst", async () => {
    expect(L.listsKnown.value).toBe(false);
    mk("Eerste");
    expect(L.listsKnown.value).toBe(true);
    L.reset();
    expect(L.listsKnown.value).toBe(false);
  });

  it("addItem: nieuwste bovenaan, één lager dan de bovenste; geen herschikking (§7.3)", () => {
    const id = mk("Boodschappen");
    L.addItem(id, "melk");
    L.addItem(id, " brood ");
    L.addItem(id, "   ");
    const items = L.lists.value[0]?.items ?? [];
    expect(items.map((i) => [i.text, i.position])).toEqual([
      ["brood", -1],
      ["melk", 0],
    ]);
    expect(opTypes()).toEqual(["list.create", "item.create", "item.create"]);
  });

  it("toggleItem / renameItem: item.update met de nieuwe staat", () => {
    const id = mk("x");
    L.addItem(id, "melk");
    const itemId = L.lists.value[0]!.items[0]!.id;
    L.toggleItem(itemId);
    L.renameItem(itemId, "havermelk");
    L.renameItem(itemId, "  ");
    L.renameItem(itemId, "havermelk"); // ongewijzigd: geen operatie
    expect(L.lists.value[0]?.items[0]).toMatchObject({
      text: "havermelk",
      done: true,
    });
    const updates = loadQueue(USER).filter((e) => e.type === "item.update");
    expect(updates).toHaveLength(2);
  });

  it("deleteItem en clearCompleted: item.delete per verwijderd item", () => {
    const id = mk("x");
    L.addItem(id, "a");
    L.addItem(id, "b");
    L.addItem(id, "c");
    const [c, b] = L.lists.value[0]!.items;
    L.deleteItem(c!.id);
    L.toggleItem(b!.id);
    L.clearCompleted(id);
    expect(L.lists.value[0]?.items.map((i) => i.text)).toEqual(["a"]);
    expect(opTypes().filter((t) => t === "item.delete")).toHaveLength(2);
  });

  it("deleteList: schrapt eerdere operaties van die lijst uit de outbox", () => {
    const keep = mk("Blijft");
    const gone = mk("Weg");
    L.addItem(gone, "item");
    L.addItem(keep, "item");
    L.setActiveList(gone);
    L.deleteList(gone);

    expect(L.lists.value.map((l) => l.id)).toEqual([keep]);
    expect(L.activeListId.value).toBeNull();
    const queue = loadQueue(USER);
    expect(queue.map((e) => e.type)).toEqual([
      "list.create",
      "item.create",
      "list.delete",
    ]);
    expect(JSON.stringify(queue.slice(0, -1))).not.toContain(gone);
    expect(queue.at(-1)).toMatchObject({ type: "list.delete", listId: gone });
  });

  it("reorderItems / reorderLists: alleen bij een echte, volledige wijziging", () => {
    const a = mk("A");
    const b = mk("B");
    L.reorderLists([b, a]); // al de huidige volgorde
    L.reorderLists([a]); // onvolledig
    L.reorderLists([a, b]);
    expect(L.lists.value.map((l) => l.id)).toEqual([a, b]);

    L.addItem(a, "1");
    L.addItem(a, "2");
    const ids = L.lists.value[0]!.items.map((i) => i.id);
    L.reorderItems(a, [...ids].reverse());
    expect(L.lists.value[0]?.items.map((i) => [i.text, i.position])).toEqual([
      ["1", 0],
      ["2", 1],
    ]);
    expect(opTypes().filter((t) => t.endsWith("reorder"))).toEqual([
      "list.reorder",
      "item.reorder",
    ]);
  });
});

describe("useLists — per-user isolatie (AGENTS.md §7.1)", () => {
  it("hydrate leest alleen de cache van die gebruiker; reset wist de keys", async () => {
    saveLists("user-b", [
      {
        ...createList("Van B"),
        items: [createListItem({ listId: "x", text: "geheim" })],
      },
    ]);
    mk("Van A");

    L.reset();
    expect(L.lists.value).toEqual([]);
    expect(loadLists(USER)).toBeNull();
    expect(loadQueue(USER)).toEqual([]);

    await L.hydrate("user-b");
    expect(L.lists.value.map((l) => l.title)).toEqual(["Van B"]);
  });

  it("zonder gebonden gebruiker gebeurt er niets", () => {
    L.reset();
    expect(L.createNewList("Niemand")).toEqual({ ok: false, error: null });
    expect(L.lists.value).toEqual([]);
    expect(localStorage.length).toBe(0);
  });
});

describe("useLists — laatst bezochte pagina (AGENTS.md §8.13)", () => {
  it("hydrate opent de laatst bezochte lijst weer", async () => {
    const id = mk("Boodschappen");
    L.setActiveList(id);
    expect(loadView(USER)).toEqual({
      section: "lists",
      listId: id,
      todoListId: null,
    });

    await L.hydrate(USER); // bv. app opnieuw geopend
    expect(L.activeListId.value).toBe(id);
  });

  it("terug naar het overzicht wordt ook onthouden", async () => {
    const id = mk("Boodschappen");
    L.setActiveList(id);
    L.setActiveList(null);
    await L.hydrate(USER);
    expect(L.activeListId.value).toBeNull();
  });

  it("valt terug op het overzicht als de lijst niet meer bestaat", async () => {
    const id = mk("Weg");
    L.setActiveList(id);
    L.deleteList(id);
    expect(L.activeListId.value).toBeNull();
    expect(loadView(USER).listId).toBeNull();

    saveView(USER, {
      section: "lists",
      listId: "bestaat-niet",
      todoListId: null,
    });
    await L.hydrate(USER);
    expect(L.activeListId.value).toBeNull();
  });

  it("reset wist de onthouden pagina (per-user, §7.1)", () => {
    const id = mk("x");
    L.setActiveList(id);
    L.reset();
    expect(loadView(USER).listId).toBeNull();
  });

  it("Taken wordt onthouden en komt bij hydrate terug (LST-0041)", async () => {
    expect(L.activeSection.value).toBe("lists");
    L.setActiveSection("tasks");
    expect(L.activeSection.value).toBe("tasks");
    expect(loadView(USER)).toEqual({
      section: "tasks",
      listId: null,
      todoListId: null,
    });

    await L.hydrate(USER);
    expect(L.activeSection.value).toBe("tasks");
    expect(L.activeListId.value).toBeNull();
  });

  it("terug naar Lijstjes wist de onthouden pagina weer", async () => {
    L.setActiveSection("tasks");
    L.setActiveSection("lists");
    expect(loadView(USER)).toEqual({
      section: "lists",
      listId: null,
      todoListId: null,
    });
    await L.hydrate(USER);
    expect(L.activeSection.value).toBe("lists");
  });

  it("een lijst openen (bv. via '+ Nieuw lijstje' op Taken) zet de sectie op Lijstjes", async () => {
    L.setActiveSection("tasks");
    const id = mk("Nieuw");
    L.setActiveList(id);
    expect(L.activeSection.value).toBe("lists");
    expect(loadView(USER)).toEqual({
      section: "lists",
      listId: id,
      todoListId: null,
    });
  });

  it("reset en een andere gebruiker beginnen weer op Lijstjes", async () => {
    L.setActiveSection("tasks");
    L.reset();
    expect(L.activeSection.value).toBe("lists");
    await L.hydrate("user-b");
    expect(L.activeSection.value).toBe("lists");
  });
});

describe("useLists — een open takenlijst (LST-0051, §8.13)", () => {
  function todoList(id: string): TodoList {
    const now = "2026-12-07T10:00:00.000Z";
    return { id, title: id, createdAt: now, updatedAt: now };
  }

  beforeEach(() => {
    todoLists.value = [todoList("T1"), todoList("T2")];
    todoListsKnown.value = true;
  });

  it("setActiveTodoList opent hem op Taken en onthoudt dat", async () => {
    L.setActiveTodoList("T1");
    expect(L.activeSection.value).toBe("tasks");
    expect(L.activeTodoListId.value).toBe("T1");
    expect(L.activeListId.value).toBeNull();
    expect(loadView(USER)).toEqual({
      section: "tasks",
      listId: null,
      todoListId: "T1",
    });

    await L.hydrate(USER);
    expect(L.activeSection.value).toBe("tasks");
    expect(L.activeTodoListId.value).toBe("T1");
  });

  it("terug (null) komt op het takenoverzicht uit", () => {
    L.setActiveTodoList("T1");
    L.setActiveTodoList(null);
    expect(L.activeSection.value).toBe("tasks");
    expect(L.activeTodoListId.value).toBeNull();
    expect(loadView(USER).todoListId).toBeNull();
  });

  it("een lijst openen of van sectie wisselen sluit de takenlijst", () => {
    L.setActiveTodoList("T1");
    const id = mk("Boodschappen");
    L.setActiveList(id);
    expect(L.activeTodoListId.value).toBeNull();
    expect(L.activeSection.value).toBe("lists");

    L.setActiveTodoList("T2");
    L.setActiveSection("lists");
    expect(L.activeTodoListId.value).toBeNull();
  });

  it("een lokaal verwijderde takenlijst valt terug op het takenoverzicht", async () => {
    L.setActiveTodoList("T1");
    todoLists.value = [todoList("T2")];
    await Promise.resolve();
    expect(L.activeTodoListId.value).toBeNull();
    expect(L.activeSection.value).toBe("tasks");
    expect(loadView(USER)).toEqual({
      section: "tasks",
      listId: null,
      todoListId: null,
    });
  });

  it("een onthouden takenlijst die niet meer bestaat: bij hydrate het takenoverzicht", async () => {
    saveView(USER, { section: "tasks", listId: null, todoListId: "weg" });
    await L.hydrate(USER);
    expect(L.activeSection.value).toBe("tasks");
    expect(L.activeTodoListId.value).toBeNull();
  });

  it("zolang de takenlijsten niet bekend zijn (leeg apparaat) blijft het id staan", async () => {
    todoLists.value = [];
    todoListsKnown.value = false;
    saveView(USER, { section: "tasks", listId: null, todoListId: "T9" });
    await L.hydrate(USER);
    expect(L.activeTodoListId.value).toBe("T9");

    // De eerste pull brengt hem binnen: hij blijft open.
    todoLists.value = [todoList("T9")];
    todoListsKnown.value = true;
    await Promise.resolve();
    expect(L.activeTodoListId.value).toBe("T9");
  });

  it("een pull zonder de lijst (elders verwijderd) valt terug op het takenoverzicht", async () => {
    todoLists.value = [];
    todoListsKnown.value = false;
    saveView(USER, { section: "tasks", listId: null, todoListId: "T9" });
    await L.hydrate(USER);
    todoListsKnown.value = true;
    await Promise.resolve();
    expect(L.activeTodoListId.value).toBeNull();
  });

  it("reset sluit de takenlijst", () => {
    L.setActiveTodoList("T1");
    L.reset();
    expect(L.activeTodoListId.value).toBeNull();
  });
});

describe("useLists — pull overschrijft geen wijzigingen van tijdens de pull (#9, §7.3)", () => {
  type PullResult = { data: List[]; error: string | null };
  /** De bij `useSync` aangemelde pull-stap (`pullFromServer`). */
  const pull = mocks.registerPuller.mock.calls[0]![0] as () => Promise<
    string | null
  >;

  /** Een pull die pas antwoordt als de test `respond` aanroept. */
  function deferPull(): (result: PullResult) => void {
    let respond!: (result: PullResult) => void;
    mocks.pullListsFromServer.mockReturnValueOnce(
      new Promise<PullResult>((resolve) => {
        respond = resolve;
      }),
    );
    return respond;
  }

  /** Wat de server teruggeeft: één lijst zonder het nieuwe item. */
  function serverState(list: List): List[] {
    return [{ ...list, items: [] }];
  }

  beforeEach(() => {
    mocks.supabase = {};
    mocks.pullListsFromServer.mockReset();
    // De lijst staat al op de server: lege outbox, zodat de pull mag starten.
    mk("Boodschappen");
    saveQueue(USER, []);
  });

  afterEach(() => {
    mocks.supabase = null;
  });

  it("een normale pull vervangt de state en de cache", async () => {
    const respond = deferPull();
    const pending = pull();
    const fromServer = [createList("Van een ander apparaat")];
    respond({ data: fromServer, error: null });

    await expect(pending).resolves.toBeNull();
    expect(L.lists.value).toEqual(fromServer);
    expect(loadLists(USER)).toEqual(fromServer);
  });

  it("niet pullen als de outbox niet leeg is", async () => {
    const id = L.lists.value[0]!.id;
    L.addItem(id, "melk");

    await expect(pull()).resolves.toBe(PULL_DROPPED);
    expect(mocks.pullListsFromServer).not.toHaveBeenCalled();
    expect(L.lists.value[0]?.items.map((i) => i.text)).toEqual(["melk"]);
  });

  it("een item toegevoegd tijdens de pull blijft zichtbaar en in de cache", async () => {
    const list = L.lists.value[0]!;
    const respond = deferPull();
    const pending = pull();

    L.addItem(list.id, "melk");
    respond({ data: serverState(list), error: null });

    await expect(pending).resolves.toBe(PULL_DROPPED);
    expect(L.lists.value[0]?.items.map((i) => i.text)).toEqual(["melk"]);
    expect(loadLists(USER)?.[0]?.items.map((i) => i.text)).toEqual(["melk"]);
    expect(opTypes()).toEqual(["item.create"]);
  });

  it("ook als die wijziging al verstuurd is vóór het antwoord", async () => {
    // Het antwoord kan van vóór de insert zijn: lege outbox is niet genoeg.
    const list = L.lists.value[0]!;
    const respond = deferPull();
    const pending = pull();

    L.addItem(list.id, "melk");
    saveQueue(USER, []); // bv. flushNow bij `visibilitychange` → hidden
    respond({ data: serverState(list), error: null });

    await expect(pending).resolves.toBe(PULL_DROPPED);
    expect(L.lists.value[0]?.items.map((i) => i.text)).toEqual(["melk"]);
  });

  it("ook als een ander tabblad intussen iets in de outbox zette", async () => {
    const list = L.lists.value[0]!;
    const respond = deferPull();
    const pending = pull();

    saveQueue(USER, [
      createOutboxEntry({ type: "list.update", listId: list.id, title: "X" }),
    ]);
    respond({ data: [], error: null });

    await expect(pending).resolves.toBe(PULL_DROPPED);
    expect(L.lists.value.map((l) => l.id)).toEqual([list.id]);
  });

  it("na een overgeslagen pull vervangt de volgende pull de state weer", async () => {
    const list = L.lists.value[0]!;
    const respondFirst = deferPull();
    const first = pull();
    L.addItem(list.id, "melk");
    respondFirst({ data: serverState(list), error: null });
    await first;

    saveQueue(USER, []); // verstuurd
    const onServer = [{ ...L.lists.value[0]!, title: "Elders hernoemd" }];
    const respondSecond = deferPull();
    const second = pull();
    respondSecond({ data: onServer, error: null });

    await expect(second).resolves.toBeNull();
    expect(L.lists.value).toEqual(onServer);
  });
});

describe("useLists — pull rond geparkeerde operaties (LST-0059)", () => {
  const pull = mocks.registerPuller.mock.calls[0]![0] as () => Promise<
    string | null
  >;
  /** Parkeert de hele opgeslagen wachtrij (de server weigerde hem blijvend). */
  function parkQueue(): void {
    saveQueue(
      USER,
      loadQueue(USER).map((entry) => ({
        ...entry,
        attempts: 3,
        rejections: 3,
        lastError: "Geen toegang tot deze gegevens.",
        lastCode: "23503",
        parkedAt: "2026-12-18T10:00:00.000Z",
      })),
    );
  }

  beforeEach(() => {
    mocks.supabase = {};
    mocks.pullListsFromServer.mockReset();
    mk("Boodschappen");
    saveQueue(USER, []);
  });

  afterEach(() => {
    mocks.supabase = null;
  });

  it("alleen geparkeerd: de server komt binnen, het geparkeerde item blijft lokaal", async () => {
    const list = L.lists.value[0]!;
    L.addItem(list.id, "melk");
    parkQueue();
    const other = createList("Van een ander apparaat");
    const fromServer = createListItem({ listId: list.id, text: "brood" });
    mocks.pullListsFromServer.mockResolvedValue({
      data: [{ ...list, title: "Elders hernoemd", items: [fromServer] }, other],
      error: null,
    });

    await expect(pull()).resolves.toBeNull();

    expect(L.lists.value.map((l) => l.title)).toEqual([
      "Elders hernoemd",
      "Van een ander apparaat",
    ]);
    expect(L.lists.value[0]!.items.map((i) => i.text)).toEqual([
      "melk",
      "brood",
    ]);
    expect(loadLists(USER)).toEqual(L.lists.value);
    expect(opTypes()).toEqual(["item.create"]); // blijft bewaard
  });

  it("ook wat achter de geparkeerde wacht blijft lokaal", async () => {
    const list = L.lists.value[0]!;
    L.addItem(list.id, "melk");
    parkQueue();
    const itemId = L.lists.value[0]!.items[0]!.id;
    L.renameItem(itemId, "havermelk"); // wacht achter de geparkeerde create
    mocks.pullListsFromServer.mockResolvedValue({
      data: [{ ...list, items: [] }],
      error: null,
    });

    await pull();

    expect(L.lists.value[0]!.items.map((i) => i.text)).toEqual(["havermelk"]);
  });

  it("een geparkeerde verwijdering: de lijst komt niet terug", async () => {
    const list = L.lists.value[0]!;
    L.deleteList(list.id);
    parkQueue();
    const other = createList("Andere");
    mocks.pullListsFromServer.mockResolvedValue({
      data: [list, other],
      error: null,
    });

    await pull();

    expect(L.lists.value.map((l) => l.id)).toEqual([other.id]);
  });

  it("verstuurt een ander tabblad de geparkeerde tijdens de pull, dan blijft hij lokaal", async () => {
    const list = L.lists.value[0]!;
    L.addItem(list.id, "melk");
    parkQueue();
    let respond!: (result: { data: List[]; error: null }) => void;
    mocks.pullListsFromServer.mockReturnValueOnce(
      new Promise((resolve) => {
        respond = resolve;
      }),
    );
    const pending = pull();

    saveQueue(USER, []); // het andere tabblad kreeg hem alsnog verstuurd
    respond({ data: [{ ...list, items: [] }], error: null }); // van daarvoor

    await expect(pending).resolves.toBeNull();
    expect(L.lists.value[0]!.items.map((i) => i.text)).toEqual(["melk"]);
  });

  it("staat er naast de geparkeerde nog iets te versturen, dan geen pull", async () => {
    const list = L.lists.value[0]!;
    L.addItem(list.id, "melk");
    parkQueue();
    const second = mk("Tweede"); // niet geparkeerd, nog te versturen
    expect(second).toBeTruthy();

    await pull();

    expect(mocks.pullListsFromServer).not.toHaveBeenCalled();
  });
});

describe("useLists — eerst de wachtrij, dan de rest (LST-0058)", () => {
  /** Een volle opslag voor de wachtrij: elke schrijfpoging op die key faalt. */
  function failQueueWrites(): void {
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key === `lijstjes:queue:${USER}`) {
        throw new DOMException("vol", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    });
  }
  afterEach(() => vi.restoreAllMocks());

  type Ids = { list: string; other: string; a: string; b: string };
  it.each<[string, (ids: Ids) => unknown]>([
    ["createNewList", () => L.createNewList("Nieuw")],
    ["renameList", ({ list }) => L.renameList(list, "Anders")],
    ["deleteList", ({ list }) => L.deleteList(list)],
    ["addItem", ({ list }) => L.addItem(list, "Kaas")],
    ["toggleItem", ({ a }) => L.toggleItem(a)],
    ["renameItem", ({ a }) => L.renameItem(a, "Boter")],
    ["deleteItem", ({ a }) => L.deleteItem(a)],
    ["clearCompleted", ({ list }) => L.clearCompleted(list)],
    ["reorderItems", ({ list, a, b }) => L.reorderItems(list, [a, b])],
    ["reorderLists", ({ list, other }) => L.reorderLists([list, other])],
  ])("%s: lukt de wachtrij niet, dan verandert er niets", (_, act) => {
    const list = mk("Boodschappen");
    const other = mk("Tweede");
    L.addItem(list, "Melk");
    L.addItem(list, "Brood");
    const owner = L.lists.value.find((l) => l.id === list)!;
    const [b, a] = owner.items.map((item) => item.id) as [string, string];
    L.toggleItem(b);
    const snapshot = () =>
      JSON.stringify([L.lists.value, loadLists(USER), loadQueue(USER)]);
    const before = snapshot();
    failQueueWrites();

    expect(() => act({ list, other, a, b })).toThrow();

    expect(snapshot()).toBe(before);
  });

  it("deleteList en clearCompleted schrijven de wachtrij in één keer", () => {
    const list = mk("Boodschappen");
    const other = mk("Tweede");
    L.addItem(other, "Melk");
    L.addItem(other, "Brood");
    for (const item of L.lists.value.find((l) => l.id === other)!.items) {
      L.toggleItem(item.id);
    }
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const queueWrites = () =>
      setItem.mock.calls.filter(([key]) => key === `lijstjes:queue:${USER}`)
        .length;

    L.deleteList(list);
    expect(queueWrites()).toBe(1);
    L.clearCompleted(other);
    expect(queueWrites()).toBe(2);
    expect(opTypes().slice(-2)).toEqual(["item.delete", "item.delete"]);
  });
});

describe("useLists — weergave van een takenlijst (LST-0088, §8.13)", () => {
  it("de eerste keer Per dag, daarna de laatst gebruikte", async () => {
    expect(L.activeTodoTab.value).toBe("day");
    L.setActiveTodoTab("overview");
    expect(L.activeTodoTab.value).toBe("overview");
    expect(loadTodoTab(USER)).toBe("overview");

    await L.hydrate(USER); // bv. app opnieuw geopend
    expect(L.activeTodoTab.value).toBe("overview");
  });

  it("volle opslag: de weergave wisselt, zonder fout (LST-0071)", () => {
    const spy = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("vol", "QuotaExceededError");
      });
    try {
      L.setActiveTodoTab("overview");
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
    expect(L.activeTodoTab.value).toBe("overview");
  });

  it("een pagina van een oudere app-versie opent nog, op Per dag", async () => {
    const now = "2026-12-07T10:00:00.000Z";
    todoLists.value = [
      { id: "T1", title: "T1", createdAt: now, updatedAt: now },
    ];
    todoListsKnown.value = true;
    localStorage.setItem(
      `lijstjes:view:${USER}`,
      '{"section":"tasks","todoListId":"T1"}',
    );
    await L.hydrate(USER);
    expect(L.activeTodoListId.value).toBe("T1");
    expect(L.activeTodoTab.value).toBe("day");
  });

  it("uitloggen wist hem; een andere gebruiker heeft zijn eigen", async () => {
    saveTodoTab("user-b", "overview");
    L.reset();
    expect(L.activeTodoTab.value).toBe("day");
    expect(loadTodoTab(USER)).toBe("day");
    await L.hydrate("user-b");
    expect(L.activeTodoTab.value).toBe("overview");
    await L.hydrate(USER);
    expect(L.activeTodoTab.value).toBe("day");
  });

  it("onvrijwillig uitloggen bewaart hem voor dezelfde gebruiker", async () => {
    L.setActiveTodoTab("overview");
    L.reset({ keepStoredData: true });
    expect(L.activeTodoTab.value).toBe("day");
    await L.hydrate(USER);
    expect(L.activeTodoTab.value).toBe("overview");
  });
});
