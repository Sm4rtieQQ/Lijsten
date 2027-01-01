import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ client: null as unknown }));

vi.mock("../lib/supabase", () => ({
  get supabase() {
    return mocks.client;
  },
  isSupabaseConfigured: true,
}));
// Eén tabblad per apparaat: het slot staat in useSync.multitab.spec.ts.
vi.mock("../lib/flushLock", () => ({
  withFlushLock: (_userId: string, fn: () => Promise<unknown>) => fn(),
}));

import { loadQueue, loadTaskQueue } from "../lib/storage";
import {
  fakeSupabase,
  type FakeRequest,
  type PgError,
  type Row,
} from "../lib/testing/fakeSupabase";
import { useLists } from "./useLists";
import { bindSyncUser, syncWithServer } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * De telefoon zet iets nieuws in een lijst die de tablet intussen verwijderde
 * (LST-0114, LST-0146). De lijst komt terug met alleen dat nieuwe erin.
 */
const USER = "00000000-0000-4000-8000-0000000000e3";

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

type Device = "phone" | "tablet";
/** Per apparaat zijn eigen localStorage; er is er steeds één actief. */
let stores: Record<Device, Record<string, string>>;
let active: Device;
let offline = false;
/** De server weigert elke taak, ook in een lijst die er wel is. */
let noAccess = false;
/** Wat er gebeurt terwijl het antwoord op de lijsten onderweg is. */
let duringPull: (() => void) | null = null;
let created = 0;
let server: ReturnType<typeof fakeSupabase>;

/**
 * De RLS-regels, de cascades en de kolomwaarden van de database. De regels van
 * `list_items` en `tasks` eisen dat de lijst bestaat, en gaan vóór de foreign
 * key: een ontbrekende lijst geeft `42501`, nooit `23503`.
 */
function postgres(request: FakeRequest): PgError | null {
  const { table, op, rows, patch, filters } = request;
  const id = filters.find(([column]) => column === "id")?.[2];
  const has = (name: string, key: unknown) =>
    server.rows(name).some((row) => row.id === key);
  const cascade = (name: string, column: string) => {
    for (const row of server.rows(name))
      if (row[column] === id) server.tables.get(name)!.delete(row.id);
  };
  if (op === "delete" && table === "todo_lists")
    cascade("tasks", "todo_list_id");
  if (op === "delete" && table === "lists") cascade("list_items", "list_id");
  if (op === "upsert") {
    for (const row of rows) {
      row.position ??= 0;
      row.created_at ??= new Date(
        Date.UTC(2027, 0, 1, 0, 0, (created += 1)),
      ).toISOString();
    }
    if (table === "list_items" && !rows.every((r) => has("lists", r.list_id)))
      return { code: "42501", message: "row-level security" };
  }
  if (noAccess && table === "tasks" && op === "upsert")
    return { code: "42501", message: "row-level security" };
  if (table !== "tasks" || (op === "update" && !has("tasks", id))) return null;
  return [...rows, patch ?? {}].every(
    (row) =>
      row.todo_list_id === undefined || has("todo_lists", row.todo_list_id),
  )
    ? null
    : { code: "42501", message: "row-level security" };
}

function stop(): void {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
}

/** Sluit de app op het ene apparaat en opent hem op het andere. */
async function on(device: Device, online = true): Promise<void> {
  stop();
  stores[active] = { ...localStorage } as Record<string, string>;
  active = device;
  localStorage.clear();
  for (const [key, value] of Object.entries(stores[device]))
    localStorage.setItem(key, value);
  offline = !online;
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

async function sync(times = 1): Promise<void> {
  for (let i = 0; i < times; i += 1) await syncWithServer();
}

const list = (title: string) =>
  TODO.todoLists.value.find((l) => l.title === title)!.id;
const task = (name: string) =>
  TASKS.tasks.value.find((t) => t.name === name)!.id;
const shop = (title: string) =>
  LISTS.lists.value.find((l) => l.title === title)!.id;
const add = (title: string, name: string) =>
  expect(TASKS.addTask({ todoListId: list(title), name })).toMatchObject({
    ok: true,
  });
const move = (name: string, title: string) =>
  TASKS.updateTask(task(name), { todoListId: list(title) });

/** De tablet verwijdert deze lijsten; daarna is de telefoon weer aan de beurt. */
async function tabletDeletes(todo: string[], shops: string[] = []) {
  await on("tablet");
  for (const title of todo) TODO.deleteTodoList(list(title));
  for (const title of shops) LISTS.deleteList(shop(title));
  await sync();
  await on("phone");
}

/** Een ander apparaat verwijdert de lijst, terwijl de app hier open blijft. */
function deletedElsewhere(title: string, lists = "todo_lists"): void {
  const [rows, column] =
    lists === "lists" ? ["list_items", "list_id"] : ["tasks", "todo_list_id"];
  const { id } = server.rows(lists).find((row) => row.title === title)!;
  server.tables.get(lists)!.delete(id);
  for (const row of server.rows(rows!))
    if (row[column!] === id) server.tables.get(rows!)!.delete(row.id);
}

/** `Lijst: wat erin staat`, in de volgorde van de lijsten. */
function show<L extends { id: string; title?: unknown }>(
  lists: readonly L[],
  content: (list: L) => unknown[],
): string[] {
  return lists.map((l) => `${l.title}: ${content(l).sort().join(", ")}`.trim());
}
const onServer = (lists: string, rows: string, column: string, text: string) =>
  show(
    server
      .rows(lists)
      .sort((a: Row, b: Row) => Number(a.position) - Number(b.position)),
    (l) =>
      server
        .rows(rows)
        .filter((row) => row[column] === l.id)
        .map((row) => row[text]),
  );

/** Alles is verstuurd, en het apparaat en de server tonen hetzelfde. */
function expectTasks(expected: string[]): void {
  expect(loadTaskQueue(USER)).toEqual([]);
  expect(onServer("todo_lists", "tasks", "todo_list_id", "name")).toEqual(
    expected,
  );
  const ids = new Set(TODO.todoLists.value.map((l) => l.id));
  expect(TASKS.tasks.value.filter((t) => !ids.has(t.todoListId))).toEqual([]);
  expect(
    show(TODO.todoLists.value, (l) =>
      TASKS.tasks.value.filter((t) => t.todoListId === l.id).map((t) => t.name),
    ),
  ).toEqual(expected);
}
function expectShops(expected: string[]): void {
  expect(loadQueue(USER)).toEqual([]);
  expect(onServer("lists", "list_items", "list_id", "text")).toEqual(expected);
  expect(
    show(LISTS.lists.value, (l) => l.items.map((item) => item.text)),
  ).toEqual(expected);
}

beforeEach(async () => {
  stores = { phone: {}, tablet: {} };
  active = "phone";
  offline = false;
  noAccess = false;
  localStorage.clear();
  duringPull = null;
  server = fakeSupabase({
    offline: () => offline,
    errorFor: postgres,
    hold: ({ table, op }) => {
      if (table !== "todo_lists" || op !== "select" || !duringPull) return null;
      duringPull();
      duringPull = null;
      return Promise.resolve();
    },
  });
  mocks.client = server.client;
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
  for (const title of ["Top", "Klussen", "Huis"]) TODO.createTodoList(title);
  add("Huis", "Verf");
  add("Huis", "Deur");
  add("Klussen", "Oud");
  for (const title of ["S1", "Winkel", "S3"]) LISTS.createNewList(title);
  LISTS.addItem(shop("Winkel"), "brood");
  TODO.reorderTodoLists(["Top", "Klussen", "Huis"].map(list));
  LISTS.reorderLists(["S1", "Winkel", "S3"].map(shop));
  await sync(2);
  await on("tablet");
  await sync();
  expectTasks(["Top:", "Klussen: Oud", "Huis: Deur, Verf"]);
  expectShops(["S1:", "Winkel: brood", "S3:"]);
  await on("phone", false);
});

afterEach(() => {
  vi.useRealTimers();
  stop();
});

describe("de verwijderde lijst komt terug met alleen het nieuwe", () => {
  it("nieuwe taken en een nieuw item, op de oude plek", async () => {
    add("Klussen", "N1");
    add("Klussen", "N2");
    LISTS.addItem(shop("Winkel"), "melk");
    await tabletDeletes(["Klussen"], ["Winkel"]);
    await sync(6);
    for (const device of ["phone", "tablet"] as const) {
      await on(device);
      await sync();
      expectTasks(["Top:", "Klussen: N1, N2", "Huis: Deur, Verf"]);
      expectShops(["S1:", "Winkel: melk", "S3:"]);
    }
  });

  it.each([
    { name: "verhuisd", old: false },
    { name: "verhuisd door een oudere versie, zonder herkomst", old: true },
  ])("$name, de oude lijst hier verwijderd", async ({ old }) => {
    move("Verf", "Klussen");
    TASKS.updateTask(task("Verf"), { name: "Verf2" });
    TODO.deleteTodoList(list("Huis"));
    await on("tablet");
    if (old) {
      for (const [key, value] of Object.entries(stores.phone))
        if (key.includes("task-queue"))
          stores.phone[key] = value.replace(/"fromTodoListId":"[^"]*",?/g, "");
    }
    await tabletDeletes(["Klussen"]);
    await sync(5);
    expectTasks(["Top:", "Klussen: Verf2"]);
  });

  it("intussen hernoemd en afgevinkt: met de nieuwe naam", async () => {
    move("Verf", "Klussen");
    TASKS.toggleTask(task("Verf"));
    TODO.renameTodoList(list("Klussen"), "Klus2");
    await tabletDeletes(["Klussen"]);
    await sync(6);
    expectTasks(["Top:", "Klus2: Verf", "Huis: Deur"]);
    expect(
      server.rows("tasks").find((row) => row.name === "Verf")?.completed_at,
    ).toEqual(expect.any(String));
  });

  it("zonder iets te doen, met de eigen timers van de app", async () => {
    add("Klussen", "N1");
    move("Verf", "Klussen");
    LISTS.addItem(shop("Winkel"), "melk");
    await on("tablet");
    TODO.deleteTodoList(list("Klussen"));
    LISTS.deleteList(shop("Winkel"));
    await sync();
    vi.useFakeTimers({ now: Date.now() });
    await on("phone");
    await vi.advanceTimersByTimeAsync(120_000);
    expectTasks(["Top:", "Klussen: N1, Verf", "Huis: Deur"]);
    expectShops(["S1:", "Winkel: melk", "S3:"]);
  });

  it("terwijl de app al open en bijgewerkt was, ook vanzelf", async () => {
    await on("phone");
    await sync(2);
    vi.useFakeTimers({ now: Date.now() });
    deletedElsewhere("Klussen");
    deletedElsewhere("Winkel", "lists");
    add("Klussen", "N1");
    LISTS.addItem(shop("Winkel"), "melk");
    await vi.advanceTimersByTimeAsync(120_000);
    expectTasks(["Top:", "Klussen: N1", "Huis: Deur, Verf"]);
    expectShops(["S1:", "Winkel: melk", "S3:"]);
  });

  it.each([
    {
      name: "nieuw, hernoemd",
      before: () => add("Klussen", "N1"),
      act: () => TASKS.updateTask(task("N1"), { name: "N2" }),
      expected: ["Top:", "Klussen: N2", "Huis: Deur, Verf"],
    },
    {
      name: "nieuw, afgevinkt",
      before: () => add("Klussen", "N1"),
      act: () => TASKS.toggleTask(task("N1")),
      expected: ["Top:", "Klussen: N1", "Huis: Deur, Verf"],
    },
    {
      name: "verhuisd, hernoemd",
      before: () => move("Verf", "Klussen"),
      act: () => TASKS.updateTask(task("Verf"), { name: "Verf2" }),
      expected: ["Top:", "Klussen: Verf2", "Huis: Deur"],
    },
    {
      name: "verder naar een lijst die ook weg is",
      before: () => add("Klussen", "N1"),
      act: () => move("N1", "Top"),
      expected: ["Top: N1", "Huis: Deur, Verf"],
    },
  ])("wijziging tijdens de pull: $name", async (row) => {
    row.before();
    deletedElsewhere("Klussen");
    if (row.expected[0] !== "Top:") deletedElsewhere("Top");
    duringPull = row.act; // de eerste pull komt pas na het parkeren
    await on("phone");
    await sync(6);
    expect(duringPull).toBeNull();
    expectTasks(row.expected);
  });

  it("onbekende afloop, en verder naar een lijst die ook weg is", async () => {
    add("Klussen", "N1");
    await on("phone", false);
    await sync(); // zonder verbinding: misschien toch aangekomen
    move("N1", "Top");
    deletedElsewhere("Klussen");
    deletedElsewhere("Top");
    offline = false;
    await sync(8);
    expectTasks(["Top: N1", "Klussen:", "Huis: Deur, Verf"]);
  });

  it("volle opslag: wat de tablet maakte komt toch binnen (LST-0090)", async () => {
    add("Klussen", "N1");
    LISTS.addItem(shop("Winkel"), "melk");
    await on("tablet");
    TODO.createTodoList("Nieuw");
    LISTS.createNewList("S4");
    await tabletDeletes(["Klussen"], ["Winkel"]);
    const write = Storage.prototype.setItem;
    const full = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, key, value) {
        // De wachtrij met de lijst die terugkomt past niet.
        if (/"(todo_)?list\.create"/.test(value))
          throw new DOMException("vol", "QuotaExceededError");
        write.call(this, key, value);
      });
    await sync(6);
    const titles = (lists: readonly { title: string }[]) =>
      lists.map((l) => l.title).sort();
    expect(titles(TODO.todoLists.value)).toEqual([
      "Huis",
      "Klussen",
      "Nieuw",
      "Top",
    ]);
    expect(titles(LISTS.lists.value)).toEqual(["S1", "S3", "S4", "Winkel"]);
    full.mockRestore();
    await sync(4);
    expect(loadTaskQueue(USER)).toEqual([]);
    expect(loadQueue(USER)).toEqual([]);
    expect(server.rows("tasks").map((row) => row.name)).toContain("N1");
    expect(server.rows("list_items").map((row) => row.text)).toEqual(["melk"]);
  });

  it("nog eens verwijderd op de tablet: dan blijft hij weg", async () => {
    add("Klussen", "N1");
    await tabletDeletes(["Klussen"]);
    await sync(6);
    await on("tablet");
    await sync();
    await tabletDeletes(["Klussen"]);
    await sync(6);
    expectTasks(["Top:", "Huis: Deur, Verf"]);
  });

  it("beide apparaten brengen hem terug: één lijst met beide taken", async () => {
    add("Klussen", "N1");
    await on("tablet", false);
    add("Klussen", "M1");
    deletedElsewhere("Klussen");
    for (const device of ["phone", "tablet", "phone"] as const) {
      await on(device);
      await sync(6);
    }
    expectTasks(["Top:", "Klussen: M1, N1", "Huis: Deur, Verf"]);
  });

  it("elk verwijdert de lijst waar de ander iets in zet: geen lus", async () => {
    add("Klussen", "N1");
    TODO.deleteTodoList(list("Huis"));
    await on("tablet", false);
    add("Huis", "M1");
    TODO.deleteTodoList(list("Klussen"));
    const rounds: unknown[] = [];
    for (let round = 0; round < 3; round += 1) {
      for (const device of ["phone", "tablet"] as const) {
        await on(device);
        await sync(6);
      }
      expectTasks(["Top:", "Huis: M1"]);
      rounds.push(server.requests.filter((r) => r.op !== "select").length);
    }
    expect(rounds[2]).toBe(rounds[0]); // daarna wordt er niets meer verstuurd
  });
});

describe("de lijst blijft weg", () => {
  it("bij alleen een wijziging van wat er al in stond", async () => {
    TASKS.updateTask(task("Oud"), { name: "Oud2" });
    TASKS.toggleTask(task("Oud2"));
    TODO.renameTodoList(list("Klussen"), "Klus2");
    LISTS.toggleItem(
      LISTS.lists.value.find((l) => l.title === "Winkel")!.items[0]!.id,
    );
    LISTS.renameList(shop("Winkel"), "Winkel2");
    await tabletDeletes(["Klussen"], ["Winkel"]);
    await sync(5);
    expectTasks(["Top:", "Huis: Deur, Verf"]);
    expectShops(["S1:", "S3:"]);
  });

  it("geweigerd om iets anders: er komt geen lijst bij", async () => {
    add("Klussen", "N1");
    noAccess = true;
    await on("phone");
    await sync(6);
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "task.create", lastCode: "42501", parkedAt: expect.any(String) },
    ]);
    noAccess = false;
    await sync(2);
    expectTasks(["Top:", "Klussen: N1, Oud", "Huis: Deur, Verf"]);
  });

  it("geweigerd om iets anders, met de app open: één keer ophalen", async () => {
    await on("phone");
    await sync(2);
    vi.useFakeTimers({ now: Date.now() });
    noAccess = true;
    add("Klussen", "N1");
    const pulls = () =>
      server.requests.filter(
        ({ table, op }) => table === "todo_lists" && op === "select",
      ).length;
    const before = pulls();
    await vi.advanceTimersByTimeAsync(600_000);
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "task.create", parkedAt: expect.any(String) },
    ]);
    expect(pulls()).toBe(before + 1);
    // Hij is nog geparkeerd, maar dat is geen reden om weer op te halen.
    TODO.renameTodoList(list("Top"), "Top2");
    await vi.advanceTimersByTimeAsync(600_000);
    expect(server.rows("todo_lists")).toContainEqual(
      expect.objectContaining({ title: "Top2" }),
    );
    expect(pulls()).toBe(before + 1);
  });

  it.each([
    { name: "verwijderd", act: () => TASKS.deleteTask(task("N1")), huis: "" },
    { name: "verhuisd", act: () => move("N1", "Huis"), huis: "N1, " },
  ])("als de taak tijdens de pull $name wordt", async ({ act, huis }) => {
    add("Klussen", "N1");
    deletedElsewhere("Klussen");
    duringPull = act; // de eerste pull komt pas na het parkeren
    await on("phone");
    await sync(6);
    expect(duringPull).toBeNull();
    expectTasks(["Top:", `Huis: Deur, ${huis}Verf`]);
  });

  it("als dit apparaat hem niet meer kent: de taak blijft wachten", async () => {
    add("Klussen", "N1");
    const id = list("Klussen");
    await on("tablet");
    TODO.deleteTodoList(id);
    await sync();
    for (const [key, value] of Object.entries(stores.phone)) {
      if (!key.includes("todo-lists")) continue;
      const known = JSON.parse(value) as { id: string }[];
      stores.phone[key] = JSON.stringify(known.filter((l) => l.id !== id));
    }
    await on("phone");
    await sync(6);
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "task.create", parkedAt: expect.any(String) },
    ]);
    expect(server.rows("todo_lists")).toHaveLength(2);
  });
});

describe.each([1, 3])("na %i keer geweigerd", (times) => {
  /** Drie keer: dan is de lijst al onderweg terug, en blijft hij leeg staan. */
  const klussen = times === 3 ? ["Klussen:"] : [];

  async function refused(): Promise<void> {
    await tabletDeletes(["Klussen"]); // openen verstuurt al een keer
    await sync(times - 1);
  }

  it("een nieuwe taak verhuist verder", async () => {
    add("Klussen", "N1");
    await refused();
    TASKS.updateTask(task("N1"), { todoListId: list("Huis"), name: "N2" });
    await sync(4);
    expectTasks(["Top:", ...klussen, "Huis: Deur, N2, Verf"]);
  });

  it("twee nieuwe taken (samen verstuurd) verhuizen, hun lijst hier weg", async () => {
    add("Klussen", "N1");
    add("Klussen", "N2");
    await refused();
    move("N1", "Huis");
    move("N2", "Top");
    TODO.deleteTodoList(list("Klussen"));
    await sync(6);
    expectTasks(["Top: N2", "Huis: Deur, N1, Verf"]);
  });

  it("een verhuisde taak gaat terug", async () => {
    move("Verf", "Klussen");
    await refused();
    TASKS.updateTask(task("Verf"), { todoListId: list("Huis"), name: "Verf2" });
    await sync(4);
    expectTasks(["Top:", ...klussen, "Huis: Deur, Verf2"]);
  });

  it("een verhuisde taak verhuist verder, zijn eerste lijst weg", async () => {
    move("Verf", "Klussen");
    await refused();
    move("Verf", "Top");
    TODO.deleteTodoList(list("Huis"));
    await sync(4);
    expectTasks(["Top: Verf", ...klussen]);
  });

  it("een verhuisde taak wordt verwijderd", async () => {
    move("Verf", "Klussen");
    await refused();
    TASKS.deleteTask(task("Verf"));
    await sync(4);
    expectTasks(["Top:", ...klussen, "Huis: Deur"]);
  });

  it("de telefoon verwijdert de lijst ook", async () => {
    move("Verf", "Klussen");
    add("Klussen", "N1");
    await refused();
    TODO.deleteTodoList(list("Klussen"));
    await sync(5);
    expectTasks(["Top:", "Huis: Deur"]);
  });
});
