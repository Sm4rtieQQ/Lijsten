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

import { loadTaskQueue, saveTaskQueue } from "../lib/storage";
import {
  fakeSupabase,
  type FakeRequest,
  type PgError,
} from "../lib/testing/fakeSupabase";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, syncWithServer, useSync } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * Een taak verhuist van A naar B, de verhuizing komt aan maar het antwoord
 * niet, en de taak gaat terug naar A (LST-0118). Wordt A daarna verwijderd, dan
 * hoort de taak ook op de server weg te zijn, waar hij nog in B staat.
 */
const USER = "00000000-0000-4000-8000-0000000000e3";

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

/** Hoe het request met de verhuizing afloopt. */
interface Ending {
  name: string;
  arrives: boolean;
  /** De app gaat dicht terwijl het request loopt. */
  closes: boolean;
}
const ENDINGS: Ending[] = [
  { name: "open, het antwoord bleef weg", arrives: true, closes: false },
  { name: "open, nooit aangekomen", arrives: false, closes: false },
  { name: "dicht vóór het antwoord", arrives: true, closes: true },
  { name: "dicht, nooit aangekomen", arrives: false, closes: true },
];

let offline = false;
let refused = false;
let answerLost = false;
let onRequest: (() => void) | null = null;
/** De lijst in elke wijziging van een taak die de server kreeg, op volgorde. */
let moves: unknown[] = [];
let server: ReturnType<typeof fakeSupabase>;

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}

/** De foreign key en de cascade van `supabase/tasks.sql`. */
function postgres(request: FakeRequest): PgError | null {
  const { table, op, rows, patch, filters } = request;
  if (table === "todo_lists" && op === "delete") {
    const id = filters.find(([column]) => column === "id")?.[2];
    for (const row of server.rows("tasks")) {
      if (row.todo_list_id === id) server.tables.get("tasks")!.delete(row.id);
    }
  }
  if (table !== "tasks") return null;
  if (op === "update") {
    if (refused) return { code: "42501", message: "geweigerd" };
    moves.push(patch?.todo_list_id);
  }
  const targets = [...rows, patch ?? {}].flatMap((row) =>
    typeof row.todo_list_id === "string" ? [row.todo_list_id] : [],
  );
  const known = new Set(server.rows("todo_lists").map((row) => row.id));
  return targets.every((id) => known.has(id))
    ? null
    : { code: "23503", message: "tasks_todo_list_id_fkey" };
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

/** Verstuurt wat wacht; het eerste request loopt af zoals `ending` zegt. */
async function send({ arrives, closes }: Ending): Promise<void> {
  let stored: [string, string][] | null = null;
  onRequest = () => {
    onRequest = null;
    stored = Object.entries({ ...localStorage } as Record<string, string>);
  };
  offline = !arrives;
  answerLost = true;
  await flushNow();
  answerLost = false;
  offline = true;
  setOnline(false);
  if (!stored) throw new Error("er ging niets weg");
  if (!closes) return;
  stop();
  localStorage.clear();
  for (const [key, value] of stored as [string, string][])
    localStorage.setItem(key, value);
  await start();
}

/** Lijsten A, B en C en taak T in A, allemaal op de server. */
async function setUp() {
  const ids: Record<string, string> = {};
  for (const title of ["A", "B", "C"])
    ids[title] = ok(TODO.createTodoList(title));
  const taskId = ok(TASKS.addTask({ todoListId: ids.A!, name: "T" }));
  await flushNow();
  expect(server.rows("tasks")).toMatchObject([{ todo_list_id: ids.A }]);
  return { ...ids, taskId } as Record<string, string> & { taskId: string };
}

beforeEach(async () => {
  setOnline(true);
  offline = answerLost = refused = false;
  onRequest = null;
  localStorage.clear();
  server = fakeSupabase({
    offline: () => {
      onRequest?.();
      return offline;
    },
    answerLost: () => answerLost,
    errorFor: postgres,
  });
  mocks.client = server.client;
  await start();
  await syncWithServer();
});

afterEach(() => {
  stop();
  vi.restoreAllMocks();
});

describe.each(ENDINGS)("eerste verhuizing: $name (LST-0118)", (ending) => {
  // De eerste stap gaat weg zoals `ending` zegt, de rest gebeurt daarna.
  const PATHS = ["AB", "ABA", "ABC", "ABCA", "ABAB"];
  const cases = PATHS.flatMap((path) =>
    ["A", "B", "C"].flatMap((gone) =>
      [0, 1].map((failures) => ({ path, gone, failures })),
    ),
  );

  it.each(cases)(
    "$path, $failures keer mislukt, $gone weg",
    async ({ path, gone, failures }) => {
      const ids = await setUp();
      const [first, ...rest] = path.slice(1);
      TASKS.updateTask(ids.taskId, { todoListId: ids[first!]! });
      await send(ending);
      expect(server.rows("tasks")).toMatchObject([
        { todo_list_id: ids[ending.arrives ? first! : "A"] },
      ]);
      for (const list of rest)
        TASKS.updateTask(ids.taskId, { todoListId: ids[list]! });
      setOnline(true); // wel een netwerk, geen verbinding
      for (let i = 0; i < failures; i += 1) await flushNow();
      TODO.deleteTodoList(ids[gone]!);
      offline = false;
      await syncWithServer();

      const last = path.at(-1)!;
      const left = last === gone ? [] : [{ id: ids.taskId, list: ids[last] }];
      expect(loadTaskQueue(USER)).toEqual([]);
      expect(
        server.rows("tasks").map((r) => ({ id: r.id, list: r.todo_list_id })),
      ).toEqual(left);
      expect(
        TASKS.tasks.value.map((t) => ({ id: t.id, list: t.todoListId })),
      ).toEqual(left);
    },
  );
});

describe("de app ging dicht tijdens de verhuizing (LST-0118)", () => {
  /** T ging naar B; het request liep af zoals `ending` zegt. */
  async function movedToB(ending: Ending) {
    const ids = await setUp();
    TASKS.updateTask(ids.taskId, { todoListId: ids.B! });
    await send(ending);
    return ids;
  }
  async function sendAll(): Promise<void> {
    setOnline(true);
    offline = false;
    await syncWithServer();
    expect(loadTaskQueue(USER)).toEqual([]);
  }

  describe.each(ENDINGS.filter(({ closes }) => closes))("$name", (ending) => {
    it("beide verhuizingen gaan apart en op volgorde, de nieuwste velden winnen", async () => {
      const { A, B, taskId } = await movedToB(ending);
      TASKS.updateTask(taskId, { todoListId: A! });
      TASKS.updateTask(taskId, { name: "T2", plannedDate: "2027-01-02" });
      TASKS.updateTask(taskId, { name: "T3" });
      TASKS.setTaskCompleted(taskId, true);
      moves = [];
      await sendAll();
      expect(moves).toEqual([B, A]);
      expect(server.rows("tasks")).toMatchObject([
        { todo_list_id: A, name: "T3", planned_date: "2027-01-02" },
      ]);
      expect(server.rows("tasks")[0]!.completed_at).not.toBeNull();
      expect(TASKS.tasks.value).toMatchObject([{ name: "T3", todoListId: A }]);
    });

    // Ook als de server de verhuizing nu zou weigeren (B elders verwijderd).
    it.each([
      { path: "AB", gone: false },
      { path: "AB", gone: true },
      { path: "ABC", gone: true },
    ])(
      "$path, de taak zelf verwijderd, B elders weg: $gone",
      async ({ path, gone }) => {
        const { B, C, taskId } = await movedToB(ending);
        if (path === "ABC") TASKS.updateTask(taskId, { todoListId: C! });
        if (gone) server.tables.get("todo_lists")!.delete(B!);
        TASKS.deleteTask(taskId);
        moves = [];
        await sendAll();
        expect(moves).toEqual([]);
        expect(server.rows("tasks")).toEqual([]);
        expect(TASKS.tasks.value).toEqual([]);
      },
    );

    it("een oudere wachtrij zonder herkomst", async () => {
      const { A, B, taskId } = await setUp();
      TASKS.updateTask(taskId, { todoListId: B! });
      saveTaskQueue(
        USER,
        loadTaskQueue(USER).map((entry) => {
          const old = { ...entry };
          if (old.type === "task.update") delete old.fromTodoListId;
          return old;
        }),
      );
      await send(ending);
      TASKS.updateTask(taskId, { todoListId: A! });
      setOnline(true);
      await flushNow();
      TODO.deleteTodoList(A!);
      await sendAll();
      expect(server.rows("tasks")).toEqual([]);
    });
  });

  it.each([1, 3])(
    "%i keer geweigerd (3: geparkeerd), terug naar A, A weg",
    async (times) => {
      const { A, B, taskId } = await setUp();
      TASKS.updateTask(taskId, { todoListId: B! });
      refused = true;
      for (let i = 0; i < times; i += 1) await syncWithServer();
      expect(loadTaskQueue(USER)).toMatchObject([{ attempts: times }]);
      refused = false;
      TASKS.updateTask(taskId, { todoListId: A! });
      TODO.deleteTodoList(A!);
      await sendAll();
      expect(server.rows("tasks")).toEqual([]);
    },
  );

  it("het merkteken is geen fout: de pill is niet rood", async () => {
    await movedToB(ENDINGS[2]!);
    setOnline(true);
    bindSyncUser(USER);
    expect(loadTaskQueue(USER)).toMatchObject([{ attempts: 0 }]);
    expect(useSync().status.value).toBe("pending");
  });

  // Bekende grens: zoals een mislukte poging met de app open.
  it.each(ENDINGS.filter(({ arrives }) => !arrives))(
    "B intussen elders verwijderd, $name: de weg terug wacht",
    async (ending) => {
      const { A, B, taskId } = await movedToB(ending);
      server.tables.get("todo_lists")!.delete(B!);
      TASKS.updateTask(taskId, { todoListId: A!, name: "T2" });
      setOnline(true);
      offline = false;
      for (let i = 0; i < 4; i += 1) await syncWithServer();
      expect(loadTaskQueue(USER)).toMatchObject([
        { parkedAt: expect.any(String), task: { todoListId: B } },
        { attempts: 0, task: { todoListId: A, name: "T2" } },
      ]);
      expect(server.rows("tasks")).toMatchObject([{ todo_list_id: A }]);
      expect(TASKS.tasks.value).toMatchObject([{ name: "T2", todoListId: A }]);
    },
  );
});
