import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * De sessie is verlopen en de inlogserver antwoordt even niet, de database wel
 * (LST-0130). Met de echte supabase-js en `lib/supabase`; alleen `fetch` is nep.
 */

const { URL_BASE, PUBLIC_KEY, answer } = vi.hoisted(() => {
  const URL_BASE = "https://nep.example";
  const PUBLIC_KEY = "sb_publishable_nep";
  // Vóór het laden van `lib/supabase`: nooit de echte server uit `.env`.
  vi.stubEnv("VITE_SUPABASE_URL", URL_BASE);
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", PUBLIC_KEY);
  const answer = {
    to: null as ((request: Request) => Response) | null,
    /** Antwoordt de server niet meer? Dan eindigt alleen het afbreken. */
    hangs: false,
  };
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const signal = init?.signal;
    signal?.throwIfAborted();
    if (!answer.to) throw new TypeError("Failed to fetch");
    if (answer.hangs) {
      await new Promise((_resolve, reject) =>
        signal?.addEventListener("abort", () => reject(signal.reason)),
      );
    }
    return answer.to(new Request(url, { ...init, signal: null }));
  });
  return { URL_BASE, PUBLIC_KEY, answer };
});

// Eén instantie: het slot over tabbladen heen staat in useSync.multitab.spec.ts.
vi.mock("../lib/flushLock", () => ({
  withFlushLock: (_userId: string, fn: () => Promise<unknown>) => fn(),
}));

import {
  ACCESS_DENIED,
  CONNECTION_DROPPED,
  NETWORK_ERROR,
} from "../lib/errorMessages";
import { loadQueue, loadTaskQueue, saveQueue } from "../lib/storage";
import { supabase } from "../lib/supabase";
import { useLists } from "./useLists";
import {
  MAX_FLUSH_WAIT_MS,
  bindSyncUser,
  flushNow,
  syncWithServer,
  useSync,
} from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

const USER = "00000000-0000-4000-8000-0000000000a1";
const LISTS = [1, 2].map((n) => `00000000-0000-4000-8001-00000000000${n}`);
const TODO_LISTS = [1, 2].map((n) => `00000000-0000-4000-8002-00000000000${n}`);
const ITEMS = [1, 2].map((n) => `00000000-0000-4000-8003-00000000000${n}`);
const ITEM = ITEMS[0]!;
const TASKS = [1, 2].map((n) => `00000000-0000-4000-8004-00000000000${n}`);
const START = new Date("2026-12-30T10:00:00.000Z");
const HOUR = 3_600_000;

const { status, lastSyncedAt, lastError, queueLength } = useSync();
const L = useLists();
const T = useTasks();
const TL = useTodoLists();
const auth = supabase!.auth;

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

/** Zoveel loopt de klok van de server achter op die van het apparaat. */
let serverBehind = 0;
let loginServerDown = false;
/** Antwoordt iets anders in plaats van de database, zoals een proxy? */
let proxy: ((request: Request, url: URL) => Response) | null = null;
/** Kent de database de reorder-functies voor taken (`tasks.sql`)? */
let taskFunctions = true;
/** Is het totaal bij een pull te lezen? */
let totals = true;
let tokens = 0;
let expiresAt = 0;
/** Elk request naar de database: wat, en met de eigen sessie of zonder. */
let requests: string[] = [];
let refreshes = 0;
let signedOut = 0;

const at = { created_at: START.toISOString(), updated_at: START.toISOString() };
const TABLES: Record<string, Array<{ id: string }>> = {
  lists: LISTS.map((id, position) => {
    const item = { list_id: id, text: "melk", done: false, ...at };
    const items = (position === 0 ? ITEMS : []).map((itemId, n) => ({
      ...item,
      id: itemId,
      position: n,
    }));
    const last_item = items.slice(-1);
    return { id, title: "Lijst", position, ...at, items, last_item };
  }),
  todo_lists: TODO_LISTS.map((id, position) => ({
    id,
    title: "Takenlijst",
    position,
    ...at,
  })),
  tasks: TASKS.map((id, position) => ({
    id,
    todo_list_id: TODO_LISTS[0],
    name: "Bellen",
    description: "",
    planned_date: null,
    position,
    completed_at: null,
    completed_on: null,
    ...at,
  })),
};

/** De inlogserver: geeft een sessie van een uur, op zijn eigen klok. */
function loginServer(url: URL): Response {
  if (url.searchParams.get("grant_type") === "refresh_token") refreshes += 1;
  if (loginServerDown) return json({ message: "unavailable" }, 503);
  if (!url.pathname.endsWith("/token")) return new Response(null);
  tokens += 1;
  expiresAt = Date.now() - serverBehind + HOUR;
  return json({
    access_token: `eigen-${tokens}`,
    refresh_token: `ververs-${tokens}`,
    token_type: "bearer",
    expires_in: HOUR / 1000,
    expires_at: Math.floor(expiresAt / 1000),
    user: { id: USER },
  });
}

/**
 * De database volgens `supabase/*.sql`: zonder sessie ziet en raakt een request
 * geen enkele rij, zonder fout; alleen een nieuwe rij en een functie weigert hij.
 */
function database(request: Request, url: URL): Response {
  const own = request.headers.get("Authorization") === `Bearer eigen-${tokens}`;
  const table = url.pathname.split("/").at(-1)!;
  requests.push(`${request.method} ${table} ${own ? "eigen" : "zonder"}`);
  if (own && Date.now() - serverBehind >= expiresAt)
    return json({ code: "PGRST303", message: "JWT expired" }, 401);
  if (request.method === "GET") {
    const rows =
      own && !url.searchParams.get("completed_on") ? TABLES[table]! : [];
    // De vraag of de database er is: één rij als object, anders een 406.
    if (request.headers.get("Accept")?.includes("pgrst.object")) {
      const limit = Number(url.searchParams.get("limit") ?? Infinity);
      const found = rows.slice(0, limit);
      return found.length === 1
        ? json(found[0])
        : json({ code: "PGRST116", message: "not one row" }, 406);
    }
    const total = totals ? rows.length : "*";
    return json(rows, 200, { "content-range": `0-9/${total}` });
  }
  if (request.method === "POST") {
    if (!own) return json({ code: "42501", message: "permission denied" }, 401);
    if (table === "reorder_todo_lists" && !taskFunctions)
      return json({ code: "PGRST202", message: "no function" }, 404);
  }
  return new Response(null, { status: 204 });
}

/** Voert `run` uit terwijl deze tabellen op de server andere rijen hebben. */
async function withRows(rows: typeof TABLES, run: () => Promise<unknown>) {
  const saved = { ...TABLES };
  Object.assign(TABLES, rows);
  try {
    await run();
  } finally {
    Object.assign(TABLES, saved);
  }
}

const writes = () => requests.filter((request) => !request.startsWith("GET"));
const without = () => requests.filter((request) => request.endsWith("zonder"));
const waiting = () =>
  [...loadQueue(USER), ...loadTaskQueue(USER)].map((entry) => entry.type);
const onDevice = () => [
  L.lists.value.map((list) => [list.id, list.items.length]),
  TL.todoLists.value.map((list) => list.id),
  T.tasks.value.map((task) => task.id),
];

/** De sessie verloopt terwijl de inlogserver er niet is. */
const expire = () => {
  vi.setSystemTime(Date.now() + 2 * HOUR);
  loginServerDown = true;
};

beforeEach(async () => {
  vi.useFakeTimers({ now: START });
  localStorage.clear();
  serverBehind = 0;
  answer.hangs = false;
  loginServerDown = false;
  proxy = null;
  taskFunctions = true;
  totals = true;
  answer.to = (request) => {
    const url = new URL(request.url);
    expect(url.origin).toBe(URL_BASE);
    expect(request.headers.get("apikey")).toBe(PUBLIC_KEY);
    return url.pathname.startsWith("/auth/")
      ? loginServer(url)
      : (proxy ?? database)(request, url);
  };
  const { error } = await auth.signInWithPassword({
    email: "nep@example.test",
    password: "geheim",
  });
  expect(error).toBeNull(); // inloggen gaat zonder sessie
  bindSyncUser(USER);
  await L.hydrate(USER);
  expect(onDevice()).toEqual([
    [
      [LISTS[0], 2],
      [LISTS[1], 0],
    ],
    TODO_LISTS,
    TASKS,
  ]);
  requests = [];
  refreshes = 0;
  signedOut = 0;
  auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") signedOut += 1;
  });
  await wait(0);
});

afterEach(async () => {
  loginServerDown = false;
  proxy = null;
  answer.hangs = false;
  await wait(2 * MAX_FLUSH_WAIT_MS);
  L.reset();
  bindSyncUser(null);
  await auth.signOut();
  vi.useRealTimers();
});

const CHANGES: Array<[string, () => unknown]> = [
  ["list.create", () => L.createNewList("Nieuw")],
  ["list.update", () => L.renameList(LISTS[0]!, "Anders")],
  ["list.delete", () => L.deleteList(LISTS[1]!)],
  ["list.reorder", () => L.reorderLists([...LISTS].reverse())],
  ["item.create", () => L.addItem(LISTS[0]!, "brood")],
  ["item.update", () => L.toggleItem(ITEM)],
  ["item.delete", () => L.deleteItem(ITEM)],
  ["item.reorder", () => L.reorderItems(LISTS[0]!, [...ITEMS].reverse())],
  ["task.create", () => T.addTask({ name: "x", todoListId: TODO_LISTS[0]! })],
  ["task.update", () => T.toggleTask(TASKS[0]!)],
  ["task.delete", () => T.deleteTask(TASKS[0]!)],
  ["task.reorder", () => T.reorderTasks([...TASKS].reverse())],
  ["todo_list.create", () => TL.createTodoList("Nieuw")],
  ["todo_list.update", () => TL.renameTodoList(TODO_LISTS[0]!, "Anders")],
  ["todo_list.delete", () => TL.deleteTodoList(TODO_LISTS[1]!)],
  ["todo_list.reorder", () => TL.reorderTodoLists([...TODO_LISTS].reverse())],
];

// Vóór LST-0130: daarna onthoudt de client dat een reorder-functie ontbreekt.
describe.each<[string, () => Response]>([
  ["een 404 zonder inhoud", () => new Response(null, { status: 404 })],
  ["een 200 zonder inhoud", () => new Response(null, { status: 200 })],
  ["een 404 met een lege lijst", () => json([], 404)],
  ["een 200 met andere JSON", () => json({ ok: true })],
  ["een 201 met andere JSON", () => json({ ok: true }, 201)],
  ["een 200 met een lege lijst", () => json([])],
  ["een 200 met null", () => json(null)],
  ["een 404 met null", () => json(null, 404)],
  ["een 500 met false", () => json(false, 500)],
])(
  "useSync — %s komt niet van de database (LST-0135, LST-0136)",
  (_name, answered) => {
    it.each(CHANGES)(
      "%s: blijft in de wachtrij en gaat later alsnog weg",
      async (type, change) => {
        proxy = answered;
        change();
        const changed = onDevice();
        void syncWithServer();
        await wait(5 * 60_000);
        expect(waiting()).toEqual([type]);
        const [entry] = [...loadQueue(USER), ...loadTaskQueue(USER)];
        expect(entry).toMatchObject({ rejections: 0 });
        expect(entry?.parkedAt).toBeUndefined();
        expect(onDevice()).toEqual(changed);
        expect(status.value).toBe("error");

        proxy = null;
        await wait(MAX_FLUSH_WAIT_MS);
        expect(writes()).toHaveLength(1);
        expect(queueLength.value).toBe(0);
        expect(status.value).toBe("synced");
      },
    );
  },
);

describe("useSync — antwoorden zonder inhoud (LST-0135)", () => {
  it.each<[string, () => Response]>([
    ["een 404 zonder inhoud", () => new Response(null, { status: 404 })],
    ["een 200 zonder inhoud", () => new Response(null, { status: 200 })],
    ["een 204", () => new Response(null, { status: 204 })],
    ["een 404 met een lege lijst", () => json([], 404)],
    ["een object in plaats van een lijst", () => json({})],
    ["een 200 met een lege lijst (LST-0136)", () => json([])],
  ])(
    "ophalen, %s: wat op het apparaat staat blijft staan",
    async (_name, answered) => {
      const before = onDevice();
      const syncedAt = lastSyncedAt.value;
      proxy = answered;
      void syncWithServer();
      await wait(60_000);
      expect(onDevice()).toEqual(before);
      expect(status.value).toBe("error");
      expect(lastSyncedAt.value).toBe(syncedAt);

      proxy = null;
      await syncWithServer();
      expect(onDevice()).toEqual(before);
      expect(status.value).toBe("synced");
    },
  );

  it("ophalen, een lege lijst van de database: alles is weg", async () => {
    proxy = () => json([], 200, { "content-range": "*/0" });
    await syncWithServer();
    expect(onDevice()).toEqual([[], [], []]);
    expect(status.value).toBe("synced");
  });

  it.each<[string, boolean, number]>([
    ["leesbaar: geen request extra", true, 1],
    ["onleesbaar: één vraag per lege pull", false, 2],
  ])(
    "ophalen, alles is op een ander apparaat verwijderd: alles is weg (totaal %s)",
    async (_name, readable, times) => {
      await syncWithServer();
      const pulls = requests.length;
      requests = [];
      totals = readable;
      await withRows({ lists: [], todo_lists: [], tasks: [] }, syncWithServer);
      expect(requests).toHaveLength(pulls * times);
      expect(onDevice()).toEqual([[], [], []]);
      expect(status.value).toBe("synced");
    },
  );

  it.each([0, 1, 2, 200])(
    "een onzeker antwoord met %d lijsten op de server: telt als verstuurd",
    async (count) => {
      const lists = Array.from({ length: count }, (_, n) => ({ id: `${n}` }));
      proxy = (request, url) => {
        const real = database(request, url);
        return request.method === "GET" ? real : json(null);
      };
      L.renameList(LISTS[0]!, "Anders");
      await withRows({ lists }, flushNow);
      expect(requests).toEqual(["PATCH lists eigen", "GET lists eigen"]);
      expect(queueLength.value).toBe(0);
    },
  );

  it.each(
    CHANGES.flatMap(([type, change]) => [
      [type, "lege 200", change, () => new Response(null)] as const,
      [type, "200 met null", change, () => json(null)] as const,
    ]),
  )(
    "%s: een %s terwijl de database er is, telt als verstuurd",
    async (_type, _name, change, answered) => {
      proxy = (request, url) => {
        const real = database(request, url);
        return request.method === "GET" ? real : answered();
      };
      change();
      await flushNow();
      expect(writes()).toHaveLength(1);
      expect(queueLength.value).toBe(0);
      expect(status.value).toBe("synced");
    },
  );
});

describe("useSync — de sessie is even niet te verversen (LST-0130)", () => {
  it.each(CHANGES)(
    "%s: vertrekt niet zonder sessie en gaat later alsnog weg",
    async (type, change) => {
      expire();
      change();
      expect(waiting()).toEqual([type]);
      void flushNow();
      await wait(5 * 60_000);
      expect(waiting()).toEqual([type]);
      expect(without()).toEqual([]);
      const [entry] = [...loadQueue(USER), ...loadTaskQueue(USER)];
      // Tijdelijk, zoals een weggevallen verbinding: nooit geparkeerd.
      expect(entry).toMatchObject({ rejections: 0, lastCode: null });
      expect(entry?.parkedAt).toBeUndefined();
      expect(status.value).toBe("error");
      // De tweede als supabase-js nog aan het verversen was (onze timeout).
      expect([NETWORK_ERROR, CONNECTION_DROPPED]).toContain(lastError.value);
      expect(signedOut).toBe(0);

      loginServerDown = false;
      await wait(MAX_FLUSH_WAIT_MS);
      expect(writes()).toHaveLength(1);
      expect(without()).toEqual([]);
      expect(queueLength.value).toBe(0);
      expect(status.value).toBe("synced");
    },
  );

  it("een volgorde zonder databasefunctie: ook geen losse update zonder sessie", async () => {
    taskFunctions = false;
    TL.reorderTodoLists([...TODO_LISTS].reverse());
    await flushNow();
    expect(writes()).toHaveLength(3); // de functie, dan één per rij
    requests = [];
    expire();
    TL.reorderTodoLists(TODO_LISTS);
    void flushNow();
    await wait(5 * 60_000);
    expect(requests).toEqual([]);
    expect(waiting()).toEqual(["todo_list.reorder"]);
  });

  it("ophalen: wat op het apparaat staat blijft staan", async () => {
    const before = onDevice();
    const syncedAt = lastSyncedAt.value;
    expire();
    void syncWithServer();
    await wait(5 * 60_000);
    void syncWithServer(); // nu weet supabase-js al dat verversen niet lukt
    await wait(60_000);
    expect(onDevice()).toEqual(before);
    expect(without()).toEqual([]);
    expect(status.value).toBe("error");
    expect(lastSyncedAt.value).toBe(syncedAt);

    loginServerDown = false;
    await wait(MAX_FLUSH_WAIT_MS);
    await syncWithServer();
    expect(onDevice()).toEqual(before);
    expect(status.value).toBe("synced");
  });

  it("een oudere dag: een fout, geen lege dag", async () => {
    expire();
    void auth.getSession(); // nu weet supabase-js al dat verversen niet lukt
    await wait(40_000);
    const day = T.loadTasksForDay("2026-01-05");
    await wait(60_000);
    expect(await day).toEqual({ ok: false, error: NETWORK_ERROR });
    expect(T.olderDays.value).toEqual({});
  });

  it("met een geldige sessie: geen vraag om een nieuwe", async () => {
    for (let i = 0; i < 5; i += 1) await syncWithServer();
    expect(refreshes).toBe(0);
  });

  it("een lange storing: een paar pogingen per minuut, niet steeds meer", async () => {
    expire();
    L.renameList(LISTS[0]!, "Anders");
    void flushNow();
    const perTenMinutes: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      refreshes = 0;
      await wait(10 * 60_000);
      perTenMinutes.push(refreshes);
    }
    expect(Math.max(...perTenMinutes)).toBeLessThanOrEqual(50);
    expect(perTenMinutes[2]).toBeLessThanOrEqual(perTenMinutes[0]!);
    expect(requests).toEqual([]);
    expect(waiting()).toEqual(["list.update"]);
  });

  it("een klok die uren voorloopt: alles gaat gewoon met de eigen sessie weg", async () => {
    serverBehind = 5 * HOUR;
    vi.setSystemTime(Date.now() + 5 * HOUR);
    L.renameList(LISTS[0]!, "Anders");
    await syncWithServer();
    L.renameList(LISTS[0]!, "Nog eens");
    await syncWithServer();
    expect(writes()).toEqual(["PATCH lists eigen", "PATCH lists eigen"]);
    expect(without()).toEqual([]);
    expect(status.value).toBe("synced");
  });

  it("een klok die uren achterloopt: geweigerd, maar nooit kwijt of geparkeerd", async () => {
    serverBehind = -5 * HOUR; // de server is de verlooptijd al voorbij
    L.renameList(LISTS[0]!, "Anders");
    void flushNow();
    await wait(5 * 60_000);
    expect(without()).toEqual([]);
    expect(waiting()).toEqual(["list.update"]);
    expect(loadQueue(USER)[0]).toMatchObject({ rejections: 0 });
    expect(loadQueue(USER)[0]?.parkedAt).toBeUndefined();

    serverBehind = 0;
    await wait(MAX_FLUSH_WAIT_MS);
    expect(queueLength.value).toBe(0);
  });

  it("de timeout van 10 seconden breekt een request nog steeds af", async () => {
    L.renameList(LISTS[0]!, "Anders");
    answer.hangs = true;
    void flushNow();
    await wait(9_000);
    expect(status.value).toBe("syncing");
    await wait(2_000);
    expect(status.value).toBe("error");
    expect(lastError.value).toBe(CONNECTION_DROPPED);
    expect(waiting()).toEqual(["list.update"]);
  });

  it("een eerder door deze fout geparkeerde create gaat mee met opnieuw proberen", async () => {
    L.createNewList("Nieuw");
    const refused = {
      attempts: 3,
      rejections: 3,
      lastCode: "42501",
      lastError: ACCESS_DENIED,
      parkedAt: START.toISOString(),
    };
    saveQueue(
      USER,
      loadQueue(USER).map((entry) => ({ ...entry, ...refused })),
    );
    await flushNow();
    expect(writes()).toEqual([]);
    await syncWithServer(); // een tik op de pill
    expect(writes()).toEqual(["POST lists eigen"]);
    expect(loadQueue(USER)).toEqual([]);
  });

  it("de fout komt niet als ruwe tekst in beeld, de opslag of de console", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map(
      (name) => vi.spyOn(console, name).mockImplementation(() => {}),
    );
    expire();
    L.renameList(LISTS[0]!, "Geheime naam");
    void syncWithServer();
    await wait(5 * 60_000);
    expect([NETWORK_ERROR, CONNECTION_DROPPED]).toContain(lastError.value);
    expect([NETWORK_ERROR, CONNECTION_DROPPED]).toContain(
      loadQueue(USER)[0]?.lastError,
    );
    const logged = logs
      .flatMap((spy) => spy.mock.calls.flat())
      .map((value) => `${String(value)} ${JSON.stringify(value)}`)
      .join();
    expect(logged).not.toMatch(/eigen-|ververs-|sb_publishable|Geheime naam/);
  });
});
