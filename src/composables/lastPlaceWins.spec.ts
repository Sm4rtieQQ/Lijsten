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

import { loadTaskQueue } from "../lib/storage";
import { fakeSupabase } from "../lib/testing/fakeSupabase";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, syncWithServer } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * De laatst gekozen plek van een taak wint, op de server en op het apparaat
 * (LST-0099, LST-0131). Echte sync en opslag, tegen een nep-Supabase.
 */
const USER = "00000000-0000-4000-8000-0000000000a9";
const DAY = "2027-01-04";
const OTHER_DAY = "2027-01-05";

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();

let server: ReturnType<typeof fakeSupabase>;
/** De server weigert nieuwe taken. */
let refused = false;
let listId = "";

function ok(result: { ok: boolean; id?: string }): string {
  if (!result.ok || !result.id) throw new Error("opzet mislukt");
  return result.id;
}
const add = (name: string, plannedDate: string = DAY): string =>
  ok(TASKS.addTask({ todoListId: listId, name, plannedDate }));

type Place = [name: unknown, day: unknown, position: unknown];
const onDevice = (): Place[] =>
  TASKS.tasks.value
    .map((t): Place => [t.name, t.plannedDate, t.position])
    .sort();
const onServer = (): Place[] =>
  server
    .rows("tasks")
    .map((row): Place => [row.name, row.planned_date, row.position])
    .sort();

async function restart(): Promise<void> {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

/** Alles verstuurd, en de gekozen plekken staan op de server en het apparaat. */
async function expectPlaces(chosen: Place[]): Promise<void> {
  expect(loadTaskQueue(USER)).toEqual([]);
  expect(onServer()).toEqual(chosen);
  expect(onDevice()).toEqual(chosen);
  await restart();
  expect(onDevice()).toEqual(chosen);
}

beforeEach(async () => {
  refused = false;
  localStorage.clear();
  server = fakeSupabase({
    errorFor: ({ table, op }) =>
      refused && table === "tasks" && op === "upsert"
        ? { code: "42501", message: "geweigerd" }
        : null,
  });
  mocks.client = server.client;
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
  listId = ok(TODO.createTodoList("A"));
  await flushNow();
});

afterEach(() => {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
  vi.restoreAllMocks();
});

describe("offline gemaakt, herschikt en daarna verplaatst (LST-0099)", () => {
  let x = "";
  let y = "";

  it.each([
    ["de pijlen", (id: string) => TASKS.moveTaskToDate(id, OTHER_DAY)],
    ["slepen", (id: string) => TASKS.moveTask(id, OTHER_DAY, [x, y, id])],
  ])("met %s", async (_how, move) => {
    x = add("x", OTHER_DAY);
    y = add("y", OTHER_DAY);
    const b = add("b");
    await syncWithServer();
    const a = add("a");
    TASKS.reorderTasks([a, b]);
    move(a);
    const chosen = onDevice();
    await syncWithServer();
    await expectPlaces(chosen);
  });
});
