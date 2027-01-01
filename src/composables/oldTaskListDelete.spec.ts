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

import { addDays, localDateString } from "../lib/localDate";
import { loadTaskQueue, saveTaskQueue } from "../lib/storage";
import {
  fakeSupabase,
  type FakeRequest,
  type PgError,
} from "../lib/testing/fakeSupabase";
import type { OutboxEntry } from "../types/sync";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, syncWithServer } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * Een takenlijst verwijderen terwijl er een wijziging wacht van een taak die
 * de app alleen nog uit de wachtrij kent (LST-0111): afgerond vóór het venster
 * van 90 dagen, en na een herstart dus nergens in het geheugen.
 */
const USER = "00000000-0000-4000-8000-0000000000e3";
const OLD_TASK = "00000000-0000-4000-8000-0000000000a1";
const OLD_DAY = addDays(localDateString(), -120);

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

let offline = false;
/** Weigert de server elke wijziging van de oude taak? */
let refuse = false;
let server: ReturnType<typeof fakeSupabase>;

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}

/** De foreign key en de cascade van `supabase/tasks.sql`. */
function postgres({
  table,
  op,
  rows,
  patch,
  filters,
}: FakeRequest): PgError | null {
  if (table === "todo_lists" && op === "delete") {
    const id = filters.find(([column]) => column === "id")?.[2];
    for (const row of server.rows("tasks")) {
      if (row.todo_list_id === id) server.tables.get("tasks")!.delete(row.id);
    }
  }
  if (table !== "tasks") return null;
  if (refuse && ["update", "upsert", "delete"].includes(op)) {
    return { code: "42501", message: "geweigerd" };
  }
  const known = new Set(server.rows("todo_lists").map((row) => row.id));
  return [...rows, patch ?? {}].every(
    (row) =>
      typeof row.todo_list_id !== "string" || known.has(row.todo_list_id),
  )
    ? null
    : { code: "23503", message: "tasks_todo_list_id_fkey" };
}

async function start(): Promise<void> {
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

function stop(): void {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
}

async function restart(): Promise<void> {
  stop();
  await start();
}

const queue = (): OutboxEntry[] => loadTaskQueue(USER);
const queueTypes = (): string[] => queue().map((entry) => entry.type);
const serverLists = (): unknown[] =>
  server.rows("todo_lists").map((row) => row.title);
const serverTasks = (): unknown[] =>
  server.rows("tasks").map((row) => [row.name, row.todo_list_id]);

/** Lijsten A en B op de server, met de oude taak T in `A` of `B`. */
async function setup(home: "A" | "B" = "A") {
  const b = ok(TODO.createTodoList("B"));
  const a = ok(TODO.createTodoList("A"));
  await flushNow();
  const at = `${OLD_DAY}T10:00:00.000Z`;
  server.seed("tasks", {
    id: OLD_TASK,
    owner_id: USER,
    todo_list_id: home === "A" ? a : b,
    name: "T",
    description: null,
    planned_date: null,
    position: 0,
    completed_at: at,
    completed_on: OLD_DAY,
    created_at: at,
    updated_at: at,
  });
  await TASKS.loadTasksForDay(OLD_DAY);
  expect(TASKS.olderDays.value[OLD_DAY]).toHaveLength(1);
  return { a, b };
}

/** De server weigert de wijziging net zo lang tot ze geparkeerd is. */
async function park(): Promise<void> {
  refuse = true;
  for (let i = 0; i < 3; i += 1) await syncWithServer();
  expect(queue()[0]?.parkedAt).toEqual(expect.any(String));
}

/** Een wachtrij van vóór LST-0093 kent `fromTodoListId` niet. */
function forgetOrigin(): void {
  saveTaskQueue(
    USER,
    queue().map((entry) => {
      const old = { ...entry };
      if (old.type === "task.update") delete old.fromTodoListId;
      return old;
    }),
  );
}

beforeEach(async () => {
  offline = false;
  refuse = false;
  localStorage.clear();
  server = fakeSupabase({ offline: () => offline, errorFor: postgres });
  mocks.client = server.client;
  await start();
  await syncWithServer();
});

afterEach(stop);

describe("de lijst van een oude taak verwijderen (LST-0111)", () => {
  it.each([
    ["de dag is niet geopend", false],
    ["de dag is weer geopend", true],
  ])(
    "een geweigerde wijziging houdt de lijst niet tegen: %s",
    async (_, opened) => {
      const { a } = await setup();
      TASKS.updateTask(OLD_TASK, { name: "T2" });
      await park();
      await restart();
      if (opened) await TASKS.loadTasksForDay(OLD_DAY);
      TODO.deleteTodoList(a);
      await syncWithServer();
      expect(serverLists()).toEqual(["B"]);
      expect(serverTasks()).toEqual([]);
      expect(queueTypes()).toEqual([]);
    },
  );

  it("zonder herstart, met de taak nog op het scherm", async () => {
    const { a } = await setup();
    TASKS.updateTask(OLD_TASK, { name: "T2" });
    await park();
    TODO.deleteTodoList(a);
    await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
    expect(queueTypes()).toEqual([]);
  });

  // Bewust zo gelaten: een nooit geweigerde wijziging kan van een ander
  // tabblad zijn dat de taak nog verhuist (zie `wasRefused`).
  it("pas na het verwijderen geweigerd: de lijst wacht tot de weigering ophoudt", async () => {
    const { a } = await setup();
    offline = true;
    TASKS.updateTask(OLD_TASK, { name: "T2" });
    await restart();
    TODO.deleteTodoList(a);
    expect(queueTypes()).toEqual(["task.update", "todo_list.delete"]);
    offline = false;
    refuse = true;
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(serverLists().sort()).toEqual(["A", "B"]);
    refuse = false;
    await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
    expect(serverTasks()).toEqual([]);
    expect(queueTypes()).toEqual([]);
  });

  it("één keer geweigerd is genoeg, ook zonder parkeren", async () => {
    const { a } = await setup();
    TASKS.updateTask(OLD_TASK, { name: "T2" });
    refuse = true;
    await syncWithServer();
    expect(queue()[0]?.parkedAt).toBeUndefined();
    await restart();
    TODO.deleteTodoList(a);
    expect(queueTypes()).toEqual(["todo_list.delete"]);
    await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
  });

  it.each([
    ["uitgevinkt", false],
    ["uitgevinkt en weer afgevinkt", true],
  ])("een geweigerde wijziging: %s", async (_, again) => {
    const { a } = await setup();
    TASKS.setTaskCompleted(OLD_TASK, false);
    if (again) TASKS.setTaskCompleted(OLD_TASK, true);
    await park();
    await restart();
    TODO.deleteTodoList(a);
    await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
    expect(queueTypes()).toEqual([]);
  });

  it("een geweigerde verwijdering van de taak", async () => {
    const { a } = await setup();
    TASKS.deleteTask(OLD_TASK);
    await park();
    await restart();
    TODO.deleteTodoList(a);
    await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
    refuse = false;
    await syncWithServer();
    expect(queueTypes()).toEqual([]);
  });

  it("naar de lijst verhuisd: de taak gaat mee weg uit zijn oude lijst", async () => {
    const { a } = await setup("B");
    TASKS.updateTask(OLD_TASK, { todoListId: a });
    await park();
    await restart();
    TODO.deleteTodoList(a);
    // De eigen `task.delete` wordt ook geweigerd; geparkeerd houdt hij de
    // lijst niet meer tegen.
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
    refuse = false;
    await syncWithServer();
    expect(serverTasks()).toEqual([]);
    expect(queueTypes()).toEqual([]);
  });

  it("twee lijsten verwijderd: de eerste wacht op een taak die daarna weg mag", async () => {
    const { a, b } = await setup();
    const c = ok(TODO.createTodoList("C"));
    const d = ok(TODO.createTodoList("D"));
    await flushNow();
    TASKS.updateTask(OLD_TASK, { todoListId: b });
    await park();
    await restart();
    TODO.reorderTodoLists([c, a, b, d]);
    TODO.deleteTodoList(a);
    await syncWithServer();
    expect(serverLists()).toContain("A");
    TODO.deleteTodoList(b);
    refuse = false;
    await syncWithServer();
    expect(serverTasks()).toEqual([]);
    expect(
      server
        .rows("todo_lists")
        .sort((x, y) => Number(x.position) - Number(y.position))
        .map((row) => row.title),
    ).toEqual(["C", "D"]);
    expect(queueTypes()).toEqual([]);
  });

  it("uit de lijst verhuisd: de lijst wacht tot de taak aankomt", async () => {
    const { a, b } = await setup();
    TASKS.updateTask(OLD_TASK, { todoListId: b });
    await park();
    await restart();
    TODO.deleteTodoList(a);
    await syncWithServer();
    expect(serverLists().sort()).toEqual(["A", "B"]);
    refuse = false;
    await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
    expect(serverTasks()).toEqual([["T", b]]);
    expect(queueTypes()).toEqual([]);
  });

  it("oudere wachtrij zonder herkomst: een verhuisde taak blijft in zijn oude lijst", async () => {
    const { a, b } = await setup("B");
    TASKS.updateTask(OLD_TASK, { todoListId: a });
    await park();
    forgetOrigin();
    await restart();
    TODO.deleteTodoList(a);
    refuse = false;
    await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
    expect(serverTasks()).toEqual([["T", b]]);
    expect(queueTypes()).toEqual([]);
  });

  it("naar de lijst verhuisd, verwijderd, en dan de lijst weg", async () => {
    const { a } = await setup("B");
    TASKS.updateTask(OLD_TASK, { todoListId: a });
    await park();
    TASKS.deleteTask(OLD_TASK);
    TODO.deleteTodoList(a);
    refuse = false;
    await syncWithServer();
    expect(serverLists()).toEqual(["B"]);
    expect(serverTasks()).toEqual([]);
    expect(queueTypes()).toEqual([]);
  });
});

/** Een tweede tabblad: eigen modules, dezelfde opslag en server. */
async function openTab() {
  vi.resetModules();
  const sync = await import("./useSync");
  const lists = (await import("./useLists")).useLists();
  const tasks = (await import("./useTasks")).useTasks();
  const todo = (await import("./useTodoLists")).useTodoLists();
  sync.bindSyncUser(USER);
  await lists.hydrate(USER);
  return { sync, tasks, todo };
}

describe("twee tabbladen (LST-0111)", () => {
  it.each([
    ["hernoemd", () => TASKS.updateTask(OLD_TASK, { name: "T2" })],
    ["uitgevinkt", () => TASKS.setTaskCompleted(OLD_TASK, false)],
  ])(
    "het andere tabblad kent de %s taak niet en verwijdert de lijst",
    async (_, change) => {
      const { a } = await setup();
      const other = await openTab();
      change();
      await park();
      other.todo.deleteTodoList(a);
      await other.sync.syncWithServer();
      other.sync.bindSyncUser(null);
      expect(serverLists()).toEqual(["B"]);
      expect(queueTypes()).toEqual([]);
    },
  );

  it.each<[string, "A" | "B", (a: string) => unknown]>([
    [
      "gemaakt",
      "A",
      (a) => ok(TASKS.addTask({ todoListId: a, name: "Nieuw" })),
    ],
    ["verhuisd", "B", (a) => ok(TASKS.updateTask(OLD_TASK, { todoListId: a }))],
  ])(
    "een taak die het andere tabblad in de lijst heeft %s, gaat mee weg",
    async (_, home, change) => {
      const { a } = await setup(home);
      const other = await openTab();
      offline = true;
      change(a);
      other.todo.deleteTodoList(a);
      offline = false;
      await other.sync.syncWithServer();
      other.sync.bindSyncUser(null);
      expect(serverLists()).toEqual(["B"]);
      expect(serverTasks()).toEqual([]);
      expect(queueTypes()).toEqual([]);
    },
  );

  it.each<[string, (a: string) => string]>([
    ["nieuwe", (a) => ok(TASKS.addTask({ todoListId: a, name: "T2" }))],
    ["oude", () => ok(TASKS.updateTask(OLD_TASK, { name: "T2" }))],
  ])(
    "een %s taak die na het verwijderen nog verhuist, blijft bestaan",
    async (_, change) => {
      const { a, b } = await setup();
      const other = await openTab();
      offline = true;
      const id = change(a);
      other.todo.deleteTodoList(a);
      ok(TASKS.updateTask(id, { todoListId: b }));
      offline = false;
      await syncWithServer();
      other.sync.bindSyncUser(null);
      expect(serverLists()).toEqual(["B"]);
      expect(serverTasks()).toEqual([["T2", b]]);
    },
  );
});
