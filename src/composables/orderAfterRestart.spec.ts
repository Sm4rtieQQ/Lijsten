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

import {
  loadLists,
  loadQueue,
  loadTaskQueue,
  loadTasks,
  loadTodoLists,
} from "../lib/storage";
import { unassignedTasks } from "../lib/taskSelectors";
import { fakeSupabase } from "../lib/testing/fakeSupabase";
import { isParked } from "../types/sync";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, syncWithServer } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * De volgorde na een herstart zonder verbinding (LST-0127). De opslag is bijna
 * vol, dus na het versturen past alleen het verstuurde in de kopie; wat de
 * server weigerde, staat alleen in de wachtrij.
 */
const USER = "00000000-0000-4000-8000-0000000000ea";
const COPIES = /:(data|tasks|todo-lists):/;

const LISTS = useLists();
const TODO = useTodoLists();
const TASKS = useTasks();

/** Kopieën worden geweigerd: allemaal, of alleen met een van deze id's erin. */
let copiesFull = false;
let refused: string[] = [];
let offline = false;

async function start(): Promise<void> {
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

function stop(): void {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
}

beforeEach(async () => {
  // Elke actie een eigen tijdstip, zoals bij een mens.
  vi.useFakeTimers({ now: new Date("2026-12-31T09:00:00.000Z") });
  copiesFull = false;
  refused = [];
  offline = false;
  localStorage.clear();
  const realSetItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    if (
      COPIES.test(key) &&
      (copiesFull || refused.some((id) => value.includes(id)))
    )
      throw new DOMException("vol", "QuotaExceededError");
    realSetItem.call(this, key, value);
  });
  mocks.client = fakeSupabase({
    offline: () => offline,
    errorFor: ({ rows }) => {
      if (rows.some((row) => refused.includes(row.id)))
        return { code: "42501", message: "geweigerd" };
      // Zoals `default now()` op de server: `list.create` stuurt geen tijd mee.
      vi.advanceTimersByTime(1);
      for (const row of rows) row.created_at ??= new Date().toISOString();
      return null;
    },
  }).client;
  await start();
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Eén gebruikersactie; geeft het id van wat er net bij kwam. */
function act(action: () => unknown, ids: () => string[]): string {
  const before = new Set(ids());
  vi.advanceTimersByTime(1);
  action();
  return ids().find((id) => !before.has(id))!;
}

/** Verstuurt tot de geweigerde geparkeerd zijn en de rest weg is. */
async function sendAll(): Promise<void> {
  for (let n = 0; n < 12; n += 1) await flushNow();
  const queue = [...loadQueue(USER), ...loadTaskQueue(USER)];
  expect(queue.length).toBe(refused.length);
  expect(queue.every(isParked)).toBe(true);
}

async function restartOffline(): Promise<void> {
  stop();
  offline = true;
  await start();
}

const listIds = (): string[] => LISTS.lists.value.map((l) => l.id);
const todoListIds = (): string[] => TODO.todoLists.value.map((l) => l.id);

describe.each([
  {
    name: "lijsten",
    ids: listIds,
    add: (title: string) => LISTS.createNewList(title),
    stored: () => loadLists(USER)!.map((l) => l.id),
  },
  {
    name: "takenlijsten",
    ids: todoListIds,
    add: (title: string) => TODO.createTodoList(title),
    stored: () => loadTodoLists(USER)!.map((l) => l.id),
  },
])("$name", ({ ids, add, stored }) => {
  it.each([
    ["de middelste van drie", 3, [1]],
    ["de eerste", 3, [0]],
    ["de laatste", 3, [2]],
    ["twee van de vijf", 5, [1, 3]],
  ])("geweigerd: %s", async (_name, count, parked) => {
    act(() => add("Oud"), ids);
    await flushNow();
    copiesFull = true;
    const made = Array.from({ length: count }, (_, n) =>
      act(() => add(`Nieuw ${n}`), ids),
    );
    refused = parked.map((n) => made[n]!);
    copiesFull = false;
    const before = ids();
    await sendAll();
    expect(ids()).toEqual(before);
    // Alleen het verstuurde paste.
    expect(stored()).toEqual(before.filter((id) => !refused.includes(id)));

    await restartOffline();

    expect(ids()).toEqual(before);

    // Weer verbinding: ophalen terwijl de server blijft weigeren.
    offline = false;
    await syncWithServer();
    expect(ids()).toEqual(before);
  });
});

it("items", async () => {
  LISTS.createNewList("Boodschappen");
  const listId = listIds()[0]!;
  const ids = (): string[] => LISTS.lists.value[0]!.items.map((i) => i.id);
  act(() => LISTS.addItem(listId, "Oud"), ids);
  await flushNow();
  copiesFull = true;
  const made = [41, 42, 43].map((n) =>
    act(() => LISTS.addItem(listId, `Item ${n}`), ids),
  );
  refused = [made[1]!];
  copiesFull = false;
  const before = ids();
  await sendAll();
  expect(loadLists(USER)![0]!.items).toHaveLength(3);

  await restartOffline();

  expect(ids()).toEqual(before);
});

it("taken: op het scherm", async () => {
  TODO.createTodoList("Huis");
  const todoListId = todoListIds()[0]!;
  const raw = (): string[] => TASKS.tasks.value.map((t) => t.id);
  const shown = (): string[] =>
    unassignedTasks(TASKS.tasks.value, todoListId, "2026-12-31").map(
      (t) => t.id,
    );
  const add = (name: string) => TASKS.addTask({ name, todoListId });
  act(() => add("Oud"), raw);
  await flushNow();
  copiesFull = true;
  const made = [41, 42, 43].map((n) => act(() => add(`Taak ${n}`), raw));
  refused = [made[1]!];
  copiesFull = false;
  const before = shown();
  await sendAll();
  expect(loadTasks(USER)).toHaveLength(3);

  await restartOffline();

  expect(shown()).toEqual(before);
});
