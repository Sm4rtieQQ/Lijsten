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

import { loadTaskQueue, loadTasks, saveTaskQueue } from "../lib/storage";
import {
  fakeSupabase,
  type FakeRequest,
  type PgError,
} from "../lib/testing/fakeSupabase";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, syncWithServer } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * Een taak verhuist van A naar B en B wordt verwijderd (LST-0093). Op het
 * scherm stond de taak in B, dus hij hoort weg te zijn: ook op de server, waar
 * hij nog in A staat als de verhuizing nooit aankwam.
 */
const USER = "00000000-0000-4000-8000-0000000000e2";
const COPIES = /:(data|tasks|todo-lists):/;

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

let copiesFull = false;
let offline = false;
/** Eigen antwoord of actie bij een request, vóór de server het verwerkt. */
let onRequest: ((request: FakeRequest) => PgError | null | void) | null = null;
let server: ReturnType<typeof fakeSupabase>;

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}

/** De foreign key en de cascade van `supabase/tasks.sql`. */
function postgres(request: FakeRequest): PgError | null {
  const custom = onRequest?.(request);
  if (custom) return custom;
  const { table, op, rows, patch, filters } = request;
  if (table === "todo_lists" && op === "delete") {
    const id = filters.find(([column]) => column === "id")?.[2];
    for (const row of server.rows("tasks")) {
      if (row.todo_list_id === id) server.tables.get("tasks")!.delete(row.id);
    }
  }
  if (table !== "tasks") return null;
  const targets = [...rows, patch ?? {}].flatMap((row) =>
    typeof row.todo_list_id === "string" ? [row.todo_list_id] : [],
  );
  const known = new Set(server.rows("todo_lists").map((row) => row.id));
  return targets.every((id) => known.has(id))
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

async function restartOffline(): Promise<void> {
  stop();
  offline = true;
  await start();
}

const names = (): string[] => TASKS.tasks.value.map((task) => task.name);
const serverTasks = (): unknown[] =>
  server.rows("tasks").map((row) => row.name);
const serverLists = (): unknown[] =>
  server.rows("todo_lists").map((row) => row.title);
const queueTypes = (): string[] =>
  loadTaskQueue(USER).map((entry) => entry.type);

/** Lijst A met taak T, allebei al op de server. */
async function sentTaskInA(): Promise<{ a: string; taskId: string }> {
  const a = ok(TODO.createTodoList("A"));
  const taskId = ok(
    TASKS.addTask({ todoListId: a, name: "T", plannedDate: null }),
  );
  await flushNow();
  expect(serverTasks()).toEqual(["T"]);
  return { a, taskId };
}

/** Alles versturen en ophalen; daarna is T overal weg en de wachtrij leeg. */
async function expectGone(lists: string[]): Promise<void> {
  offline = false;
  await syncWithServer();
  expect({
    queue: queueTypes(),
    serverTasks: serverTasks(),
    serverLists: serverLists(),
    screen: names(),
  }).toEqual({ queue: [], serverTasks: [], serverLists: lists, screen: [] });
}

beforeEach(async () => {
  copiesFull = false;
  offline = false;
  onRequest = null;
  localStorage.clear();
  server = fakeSupabase({ offline: () => offline, errorFor: postgres });
  mocks.client = server.client;
  const realSetItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (copiesFull && COPIES.test(key))
      throw new DOMException("vol", "QuotaExceededError");
    realSetItem.call(this, key, value);
  });
  await start();
  await syncWithServer();
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe("verhuisd naar B, daarna B verwijderd (LST-0093)", () => {
  it("B staat al op de server: de taak en B zijn weg na de sync", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    TASKS.updateTask(taskId, { todoListId: b });
    TODO.deleteTodoList(b);
    await expectGone(["A"]);
  });

  it("B is offline gemaakt en nooit verstuurd", async () => {
    const { taskId } = await sentTaskInA();
    offline = true;
    const b = ok(TODO.createTodoList("B"));
    TASKS.updateTask(taskId, { todoListId: b });
    TODO.deleteTodoList(b);
    await expectGone(["A"]);
  });

  it("de verhuizing is al geprobeerd (geen verbinding)", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    offline = true;
    TASKS.updateTask(taskId, { todoListId: b });
    await flushNow();
    expect(loadTaskQueue(USER)[0]?.attempts).toBe(1);
    TODO.deleteTodoList(b);
    await expectGone(["A"]);
  });

  it("de verhuizing is geparkeerd", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    TASKS.updateTask(taskId, { todoListId: b });
    saveTaskQueue(
      USER,
      loadTaskQueue(USER).map((entry) => ({
        ...entry,
        attempts: 3,
        rejections: 3,
        lastError: "geweigerd",
        lastCode: "42501",
        parkedAt: new Date().toISOString(),
      })),
    );
    TODO.deleteTodoList(b);
    await expectGone(["A"]);
  });

  it("B wordt verwijderd terwijl de verhuizing onderweg is", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    TASKS.updateTask(taskId, { todoListId: b });
    onRequest = ({ table, op }) => {
      if (table !== "tasks" || op !== "update") return;
      onRequest = null;
      TODO.deleteTodoList(b);
    };
    await flushNow();
    await expectGone(["A"]);
  });

  it("B wordt verwijderd terwijl een verhuizing onderweg is die mislukt", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    TASKS.updateTask(taskId, { todoListId: b });
    onRequest = ({ table, op }) => {
      if (table !== "tasks" || op !== "update") return;
      onRequest = null;
      TODO.deleteTodoList(b);
      return { code: "", message: "verbinding weg" };
    };
    await flushNow();
    await expectGone(["A"]);
  });

  it("een taak die de server nooit kreeg, laat na het versturen niets achter", async () => {
    const a = ok(TODO.createTodoList("A"));
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    const taskId = ok(
      TASKS.addTask({ todoListId: a, name: "T", plannedDate: null }),
    );
    TASKS.updateTask(taskId, { todoListId: b });
    TODO.deleteTodoList(b);
    expect(names()).toEqual([]);
    const asked: string[] = [];
    onRequest = ({ table, op }) => {
      if (op !== "select") asked.push(`${table} ${op}`);
    };
    await expectGone(["A"]);
    expect(asked).toEqual(["todo_lists delete"]);
    expect(loadTasks(USER)).toEqual([]);
  });

  it("een nieuwe taak in B zelf laat meteen niets achter", () => {
    offline = true;
    const b = ok(TODO.createTodoList("B"));
    const taskId = ok(
      TASKS.addTask({ todoListId: b, name: "T", plannedDate: null }),
    );
    TASKS.updateTask(taskId, { name: "T2" });
    TODO.deleteTodoList(b);
    expect(JSON.stringify(loadTaskQueue(USER))).not.toContain(taskId);
    expect(loadTasks(USER)).toEqual([]);
  });

  it("de create van de taak is onderweg terwijl zijn lijst wordt verwijderd", async () => {
    const a = ok(TODO.createTodoList("A"));
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    const taskId = ok(
      TASKS.addTask({ todoListId: a, name: "T", plannedDate: null }),
    );
    onRequest = ({ table, op }) => {
      if (table !== "tasks" || op !== "upsert") return;
      onRequest = null;
      TASKS.updateTask(taskId, { todoListId: b });
      TODO.deleteTodoList(b);
    };
    await flushNow();
    await expectGone(["A"]);
  });
});

describe("wat blijft staan (LST-0093)", () => {
  it("T stond al in B en is hernoemd, elders naar C: hij blijft in C", async () => {
    const { a, taskId } = await sentTaskInA();
    const c = ok(TODO.createTodoList("C"));
    await flushNow();
    TASKS.updateTask(taskId, { name: "T2" });
    server.tables.get("tasks")!.get(taskId)!.todo_list_id = c;
    TODO.deleteTodoList(a);
    expect(queueTypes()).toEqual(["todo_list.delete"]);
    await syncWithServer();
    expect(server.rows("tasks")).toMatchObject([
      { id: taskId, todo_list_id: c, name: "T" },
    ]);
    expect(names()).toEqual(["T"]);
  });

  it.each([
    ["terug naar A", "A"],
    ["door naar C", "C"],
  ])(
    "T ging naar B en %s, niet verstuurd: hij blijft daar",
    async (_, target) => {
      const { a, taskId } = await sentTaskInA();
      const b = ok(TODO.createTodoList("B"));
      const c = ok(TODO.createTodoList("C"));
      await flushNow();
      const to = target === "A" ? a : c;
      TASKS.updateTask(taskId, { todoListId: b });
      TASKS.updateTask(taskId, { todoListId: to });
      TODO.deleteTodoList(b);
      await syncWithServer();
      expect(queueTypes()).toEqual([]);
      expect(server.rows("tasks")).toMatchObject([
        { id: taskId, todo_list_id: to },
      ]);
      expect(TASKS.tasks.value).toMatchObject([{ id: taskId, todoListId: to }]);
    },
  );

  it("wordt de delete van T geweigerd, dan gaat die van B gewoon door", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    TASKS.updateTask(taskId, { todoListId: b });
    TODO.deleteTodoList(b);
    onRequest = ({ table, op }) =>
      table === "tasks" && op === "delete"
        ? { code: "42501", message: "geweigerd" }
        : null;
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(loadTaskQueue(USER)).toMatchObject([
      { type: "task.delete", parkedAt: expect.any(String) },
    ]);
    expect(serverLists()).toEqual(["A"]);
    expect(names()).toEqual([]);

    onRequest = null;
    await expectGone(["A"]);
  });
});

describe("met een volle opslag (#775, #778)", () => {
  it("#775: na een herstart zonder internet staat de taak niet terug in A", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    copiesFull = true;
    TASKS.updateTask(taskId, { todoListId: b });
    TODO.deleteTodoList(b);
    await restartOffline();
    expect(names()).toEqual([]);
  });

  it("#775: ook niet als de taak de server nooit bereikte", async () => {
    offline = true;
    const a = ok(TODO.createTodoList("A"));
    const taskId = ok(
      TASKS.addTask({ todoListId: a, name: "T", plannedDate: null }),
    );
    const b = ok(TODO.createTodoList("B"));
    copiesFull = true;
    TASKS.updateTask(taskId, { todoListId: b });
    TODO.deleteTodoList(b);
    await restartOffline();
    expect(names()).toEqual([]);
  });

  it("#775: ook niet als B wordt verwijderd terwijl de verhuizing onderweg is", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    copiesFull = true;
    TASKS.updateTask(taskId, { todoListId: b });
    onRequest = ({ table, op }) => {
      if (table !== "tasks" || op !== "update") return;
      onRequest = null;
      TODO.deleteTodoList(b);
    };
    await flushNow();
    await restartOffline();
    expect(names()).toEqual([]);
  });

  it("#778: een al verstuurde naam komt niet terug als de oude", async () => {
    const { taskId } = await sentTaskInA();
    const b = ok(TODO.createTodoList("B"));
    await flushNow();
    copiesFull = true;
    TASKS.updateTask(taskId, { name: "T2" });
    await flushNow();
    expect(serverTasks()).toEqual(["T2"]);
    TASKS.updateTask(taskId, { todoListId: b });
    TODO.deleteTodoList(b);
    await restartOffline();
    expect(names()).toEqual([]);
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

describe("twee tabbladen (LST-0093)", () => {
  /** T staat in B; beide tabbladen tonen dat. */
  async function twoTabs() {
    const b = ok(TODO.createTodoList("B"));
    const c = ok(TODO.createTodoList("C"));
    const taskId = ok(
      TASKS.addTask({
        todoListId: b,
        name: "T",
        plannedDate: null,
      }),
    );
    await flushNow();
    const other = await openTab();
    expect(other.tasks.tasks.value.map((t) => t.id)).toEqual([taskId]);
    return { b, c, taskId, other };
  }

  it.each([
    ["verstuurd", true],
    ["nog niet verstuurd", false],
  ])(
    "het andere tabblad verhuisde de taak naar C (%s): hij blijft in C",
    async (_, sent) => {
      const { b, c, taskId, other } = await twoTabs();
      other.tasks.updateTask(taskId, { todoListId: c });
      if (sent) await other.sync.flushNow();
      TODO.deleteTodoList(b);
      await syncWithServer();
      other.sync.bindSyncUser(null);
      expect(server.rows("tasks")).toMatchObject([
        { id: taskId, todo_list_id: c },
      ]);
    },
  );
});

describe("het versturen mislukt halverwege (LST-0093)", () => {
  it.each([1, 2, 3])(
    "na %i requests valt de verbinding weg: na de retry klopt alles",
    async (after) => {
      const { a, taskId } = await sentTaskInA();
      const b = ok(TODO.createTodoList("B"));
      const c = ok(TODO.createTodoList("C"));
      TASKS.addTask({ todoListId: a, name: "blijft in A", plannedDate: null });
      const away = ok(
        TASKS.addTask({ todoListId: b, name: "naar C", plannedDate: null }),
      );
      await flushNow();
      TASKS.updateTask(taskId, { todoListId: b });
      TASKS.updateTask(away, { todoListId: c });
      TODO.deleteTodoList(b);
      let count = 0;
      onRequest = () => {
        count += 1;
        return count > after ? { code: "", message: "weg" } : null;
      };
      await flushNow();
      onRequest = null;
      await syncWithServer();
      expect(queueTypes()).toEqual([]);
      expect(serverLists().sort()).toEqual(["A", "C"]);
      expect(serverTasks().sort()).toEqual(["blijft in A", "naar C"]);
      expect(names().sort()).toEqual(["blijft in A", "naar C"]);
    },
  );
});
