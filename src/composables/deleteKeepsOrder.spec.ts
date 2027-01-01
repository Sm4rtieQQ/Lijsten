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
import {
  fakeSupabase,
  type FakeRequest,
  type FakeSupabaseOptions,
  type PgError,
} from "../lib/testing/fakeSupabase";
import { isParked } from "../types/sync";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, syncWithServer, useSync } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

/**
 * Een nieuwe volgorde wacht nog op verzending en daarna wordt een van de
 * genoemde rijen verwijderd (LST-0097): de rest houdt de nieuwe volgorde, ook
 * op de server en na het ophalen.
 */
const USER = "00000000-0000-4000-8000-0000000000e3";
const AT = "2026-12-01T09:00:00.000Z";
const id = (n: number): string =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [A, B, C, D] = [id(1), id(2), id(3), id(4)];
const TODO_LIST = id(9);
const REFUSED: PgError = { code: "42501", message: "geweigerd" };

const LISTS = useLists();
const TASKS = useTasks();
const TODO = useTodoLists();
const { status } = useSync();

let offline = false;
/** Eigen antwoord of actie bij een request, vóór de server het verwerkt. */
let onRequest: ((request: FakeRequest) => PgError | null | void) | null = null;
let server: ReturnType<typeof fakeSupabase>;

const isOrder = ({ op, table }: FakeRequest): boolean =>
  op === "rpc" && table === "reorder_lists";

const taskRow = (taskId: string, position: number) => ({
  id: taskId,
  owner_id: USER,
  todo_list_id: TODO_LIST,
  name: taskId,
  description: null,
  planned_date: null,
  position,
  completed_at: null,
  completed_on: null,
  created_at: AT,
  updated_at: AT,
});

/** De server kent vier rijen per soort, in de volgorde A, B, C, D. */
async function start(options: FakeSupabaseOptions = {}): Promise<void> {
  server = fakeSupabase({
    offline: () => offline,
    errorFor: (request) => onRequest?.(request) ?? null,
    ...options,
  });
  mocks.client = server.client;
  [A, B, C, D].forEach((rowId, position) => {
    const row = { id: rowId, owner_id: USER, title: rowId, position };
    server.seed("lists", {
      ...row,
      created_at: AT,
      list_items: [],
    });
    server.seed("todo_lists", { ...row, created_at: AT, updated_at: AT });
  });
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
  await syncWithServer();
  expect(screen()).toEqual([A, B, C, D]);
}

/** Opnieuw openen zonder verbinding: kopie plus wachtrij. */
async function restartOffline(): Promise<void> {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
  offline = true;
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

const screen = (): string[] => LISTS.lists.value.map((list) => list.id);
/** De rijen op de server, op volgorde van `position`. */
const onServer = (table: string): string[] =>
  server
    .rows(table)
    .sort((a, b) => Number(a.position) - Number(b.position))
    .map((row) => row.id);
const queueTypes = (): string[] =>
  [...loadQueue(USER), ...loadTaskQueue(USER)].map((entry) => entry.type);

async function expectOrder(ids: string[]): Promise<void> {
  offline = false;
  await syncWithServer();
  expect({
    queue: queueTypes(),
    server: onServer("lists"),
    screen: screen(),
  }).toEqual({ queue: [], server: ids, screen: ids });
}

beforeEach(() => {
  offline = false;
  onRequest = null;
  localStorage.clear();
});

afterEach(() => {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
});

describe("een lijst verwijderen met een wachtende volgorde (LST-0097)", () => {
  it("offline herschikt en één verwijderd: de rest houdt de nieuwe volgorde", async () => {
    await start();
    offline = true;
    LISTS.reorderLists([D, B, C, A]);
    LISTS.deleteList(B);
    expect(screen()).toEqual([D, C, A]);
    await expectOrder([D, C, A]);
  });

  it("ook zonder `reorder_lists` op de server (één update per rij)", async () => {
    await start({ missingFunctions: ["reorder_lists"] });
    offline = true;
    LISTS.reorderLists([D, B, C, A]);
    LISTS.deleteList(B);
    await expectOrder([D, C, A]);
  });

  it("de volgorde is al geprobeerd (geen verbinding)", async () => {
    await start();
    offline = true;
    LISTS.reorderLists([D, B, C, A]);
    await flushNow();
    expect(loadQueue(USER)[0]?.attempts).toBe(1);
    LISTS.deleteList(B);
    await expectOrder([D, C, A]);
  });

  it("twee lijsten verwijderd", async () => {
    await start();
    offline = true;
    LISTS.reorderLists([D, B, C, A]);
    LISTS.deleteList(D);
    LISTS.deleteList(B);
    await expectOrder([C, A]);
  });

  it("een nieuwe lijst die nooit verstuurd is, laat geen spoor na", async () => {
    await start();
    offline = true;
    const made = LISTS.createNewList("Nieuw");
    if (!made.ok || !made.id) throw new Error("opzet mislukt");
    LISTS.addItem(made.id, "Melk");
    LISTS.reorderLists([D, made.id, C, B, A]);
    LISTS.deleteList(made.id);
    expect(loadQueue(USER)).toMatchObject([
      { type: "list.reorder", listIds: [D, C, B, A] },
      { type: "list.delete", listId: made.id },
    ]);
    await expectOrder([D, C, B, A]);
    expect(JSON.stringify(localStorage)).not.toContain(made.id);
  });

  it.each([
    ["lukt", null],
    ["mislukt", { code: "", message: "weg" }],
    ["wordt geweigerd", REFUSED],
  ])("de volgorde is onderweg en %s", async (_, answer) => {
    await start();
    LISTS.reorderLists([D, B, C, A]);
    onRequest = (request) => {
      if (!isOrder(request)) return;
      onRequest = null;
      LISTS.deleteList(B);
      return answer;
    };
    await flushNow();
    expect(screen()).toEqual([D, C, A]);
    // Wat van de volgorde nog wacht, noemt de verwijderde lijst niet meer.
    for (const entry of loadQueue(USER))
      if (entry.type === "list.reorder")
        expect(entry.listIds).toEqual([D, C, A]);
    await restartOffline();
    expect(screen()).toEqual([D, C, A]);
    await expectOrder([D, C, A]);
    await restartOffline();
    expect(screen()).toEqual([D, C, A]);
  });

  it("de volgorde is geparkeerd: ze blijft wachten, de verwijdering niet", async () => {
    await start();
    onRequest = (request) => (isOrder(request) ? REFUSED : null);
    LISTS.reorderLists([D, B, C, A]);
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(loadQueue(USER).map(isParked)).toEqual([true]);

    LISTS.deleteList(B);
    await syncWithServer();
    expect(onServer("lists")).toEqual([A, C, D]);
    expect(screen()).toEqual([D, C, A]);
    expect(loadQueue(USER)).toMatchObject([
      { type: "list.reorder", listIds: [D, C, A] },
    ]);

    onRequest = null;
    await expectOrder([D, C, A]);
  });

  it("er blijft één lijst over: de geparkeerde volgorde vervalt en de pill herstelt", async () => {
    await start();
    onRequest = (request) => (isOrder(request) ? REFUSED : null);
    LISTS.reorderLists([D, B, C, A]);
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(loadQueue(USER).map(isParked)).toEqual([true]);
    expect(status.value).toBe("error");

    for (const gone of [B, C, A]) LISTS.deleteList(gone);
    expect(queueTypes()).toEqual(["list.delete", "list.delete", "list.delete"]);
    await expectOrder([D]);
    expect(status.value).toBe("synced");
  });
});

describe("een lijst verwijderen terwijl de geparkeerde volgorde onderweg is (LST-0097)", () => {
  it("de poging telt, de verwijderde lijst komt niet terug in de volgorde", async () => {
    await start();
    onRequest = (request) => (isOrder(request) ? REFUSED : null);
    LISTS.reorderLists([D, B, C, A]);
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(loadQueue(USER)).toMatchObject([{ attempts: 3 }]);

    onRequest = (request) => {
      if (!isOrder(request)) return;
      onRequest = (next) => (isOrder(next) ? REFUSED : null);
      LISTS.deleteList(B);
      return REFUSED;
    };
    await syncWithServer();
    const order = loadQueue(USER).find((e) => e.type === "list.reorder");
    expect(order).toMatchObject({ listIds: [D, C, A] });
    expect(order?.attempts).toBeGreaterThan(3);
    expect(order && isParked(order)).toBe(true);

    // Tot er één over is: de volgorde vervalt en de pill herstelt.
    LISTS.deleteList(C);
    LISTS.deleteList(A);
    expect(queueTypes()).not.toContain("list.reorder");
    await expectOrder([D]);
    expect(status.value).toBe("synced");
  });
});

describe("andere verwijderingen met een wachtende volgorde (LST-0097)", () => {
  it("een takenlijst", async () => {
    await start();
    offline = true;
    TODO.reorderTodoLists([D, B, C, A]);
    TODO.deleteTodoList(B);
    offline = false;
    await syncWithServer();
    expect(queueTypes()).toEqual([]);
    expect(onServer("todo_lists")).toEqual([D, C, A]);
    expect(TODO.todoLists.value.map((l) => l.id)).toEqual([D, C, A]);
  });

  it("een item", async () => {
    await start();
    for (const text of ["d", "c", "b", "a"]) LISTS.addItem(A, text);
    await flushNow();
    const [a, b, c, d] = LISTS.lists.value[0]!.items.map((i) => i.id);
    offline = true;
    LISTS.reorderItems(A, [d!, b!, c!, a!]);
    LISTS.deleteItem(b!);
    offline = false;
    await flushNow();
    expect(queueTypes()).toEqual([]);
    expect(onServer("list_items")).toEqual([d, c, a]);
  });

  it("een taak", async () => {
    await start();
    server.seed("todo_lists", {
      id: TODO_LIST,
      owner_id: USER,
      title: "Klussen",
      position: 9,
      created_at: AT,
      updated_at: AT,
    });
    [A, B, C, D].forEach((rowId, position) =>
      server.seed("tasks", taskRow(rowId, position)),
    );
    await syncWithServer();
    offline = true;
    TASKS.reorderTasks([D, B, C, A]);
    TASKS.deleteTask(B);
    offline = false;
    await syncWithServer();
    expect(queueTypes()).toEqual([]);
    expect(onServer("tasks")).toEqual([D, C, A]);
    expect(
      [...TASKS.tasks.value]
        .sort((x, y) => x.position - y.position)
        .map((t) => t.id),
    ).toEqual([D, C, A]);
  });
});
