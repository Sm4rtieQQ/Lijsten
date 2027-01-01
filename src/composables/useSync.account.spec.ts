import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watch } from "vue";

import {
  fakeSupabase,
  type FakeRequest,
  type PgError,
  type Row,
} from "../lib/testing/fakeSupabase";

/**
 * Een ander account terwijl er voor het vorige nog iets loopt (LST-0103), met
 * de echte `useSync`, `useLists`, `useTasks` en `useTodoLists` tegen een
 * nep-Supabase die bijhoudt met welke sessie elk request vertrekt.
 */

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
  browserStorage,
  loadQueue,
  loadSyncMeta,
  loadTaskQueue,
  saveSyncMeta,
} from "../lib/storage";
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

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
/** Per account één lijst en één takenlijst, met een id dat van hem is. */
const listOf = (user: string) => user.replace("8000", "8001");
const todoListOf = (user: string) => user.replace("8000", "8002");
const EARLIER = "2026-12-30T08:00:00.000Z";
const START = new Date("2026-12-30T10:00:00.000Z");

const { status, lastSyncedAt, lastError, queueLength } = useSync();
const L = useLists();
const T = useTasks();
const TL = useTodoLists();

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Wie er nu ingelogd is: met die sessie vertrekt een request. */
let session: string | null = null;
let server: ReturnType<typeof fakeSupabase>;
/** Elke wijziging die vertrok: `tabel`, van wie hij is en met welke sessie. */
let writes: Array<{ table: string; session: string | null }> = [];
/**
 * Houdt het antwoord op het eerste request dat past vast, tot `release()`; met
 * een fout is die het antwoord.
 */
let holding: ((request: FakeRequest) => boolean) | null = null;
let release: ((error?: PgError) => void) | null = null;
let failing = false;
/** Weigert de server een bundel, zoals bij één rij die er al staat? */
let refusesBundles = false;
let seen: string[] = [];
let stopWatching: (() => void) | null = null;

const isWrite = ({ op }: FakeRequest) => op !== "select";
const isPull =
  (table: string) =>
  ({ op, table: from }: FakeRequest) =>
    op === "select" && from === table;

/** Inloggen zoals `App.vue` het doet; de volledige sync loopt meteen. */
const signIn = (user: string): Promise<void> => {
  session = user;
  bindSyncUser(user);
  return L.hydrate(user);
};
/** Uitloggen zoals `App.vue`; `kept`: buiten de gebruiker om, alles blijft staan. */
const signOut = (kept = false) => {
  session = null;
  L.reset({ keepStoredData: kept });
  bindSyncUser(null);
};
const addItem = (user: string, text = "melk") =>
  void L.addItem(listOf(user), text);
const addTask = (user: string) =>
  void T.addTask({ name: "Bellen", todoListId: todoListOf(user) });
/** Wat er in beide wachtrijen wacht, met de pogingen en de fout. */
const waitingFor = (user: string) =>
  [...loadQueue(user), ...loadTaskQueue(user)].map((entry) => [
    entry.type,
    entry.attempts,
    entry.lastError || null,
  ]);
const titles = () => [L.lists.value[0]?.title, TL.todoLists.value[0]?.title];

beforeEach(async () => {
  vi.useFakeTimers({ now: START });
  localStorage.clear();
  writes = [];
  holding = null;
  release = null;
  failing = false;
  refusesBundles = false;
  server = fakeSupabase({
    errorFor: (request) => {
      if (isWrite(request)) writes.push({ table: request.table, session });
      if (refusesBundles && request.rows.length > 1)
        return { code: "23505", message: "duplicate key value" };
      return failing ? { code: "57014", message: "timeout" } : null;
    },
    hold: (request) => {
      if (!holding?.(request)) return null;
      holding = null;
      return new Promise((resolve) => (release = resolve));
    },
  });
  for (const user of [A, B]) {
    const row = (id: string): Row => ({
      id,
      owner_id: user,
      title: user === A ? "Van A" : "Van B",
      position: 0,
      created_at: EARLIER,
      updated_at: EARLIER,
    });
    server.seed("lists", row(listOf(user)));
    server.seed("todo_lists", row(todoListOf(user)));
  }
  mocks.client = server.client;
  await signIn(A);
  expect(titles()).toEqual(["Van A", "Van A"]);
  saveSyncMeta(A, { lastSyncedAt: EARLIER, lastError: null }, browserStorage);
});

afterEach(async () => {
  stopWatching?.();
  stopWatching = null;
  release?.();
  await wait(0);
  signOut();
  mocks.client = null;
  vi.useRealTimers();
});

const watchPill = () => {
  seen = [];
  stopWatching = watch(status, (value) => seen.push(value), { flush: "sync" });
};

describe("useSync — een ander account tijdens een lopende sync (LST-0103)", () => {
  it.each(["lists", "tasks", "todo_lists"])(
    "tijdens het ophalen (%s): alles van het nieuwe account komt meteen binnen",
    async (table) => {
      holding = isPull(table);
      const old = syncWithServer();
      await wait(0);
      expect(release).not.toBeNull();
      signOut();
      const own = signIn(B);
      watchPill();
      await wait(0); // het antwoord aan A is er nog steeds niet
      expect(titles()).toEqual(["Van B", "Van B"]);
      expect(seen).toEqual(["synced"]);
      expect(lastSyncedAt.value).toBe(START.toISOString());

      release?.();
      await Promise.all([old, own]);
      await wait(2 * MAX_FLUSH_WAIT_MS);
      expect(titles()).toEqual(["Van B", "Van B"]);
      expect(seen).toEqual(["synced"]);
      expect(lastError.value).toBeNull();
    },
  );

  it("tijdens het versturen van een volledige sync: ook dan een eigen sync", async () => {
    addItem(A);
    holding = isWrite;
    const old = syncWithServer();
    await wait(0);
    expect(writes).toEqual([{ table: "list_items", session: A }]);
    signOut();
    const own = signIn(B);
    watchPill();
    await wait(0);
    expect(titles()).toEqual(["Van B", "Van B"]);
    release?.();
    await Promise.all([old, own]);
    expect(seen).toEqual(["synced"]);
    expect(writes).toHaveLength(1);
  });

  it("de spinner van het nieuwe account loopt tot zijn eigen sync klaar is", async () => {
    holding = isPull("lists");
    const old = syncWithServer();
    await wait(0);
    const releaseOld = release;
    signOut();
    holding = isPull("lists");
    const own = signIn(B);
    expect(status.value).toBe("syncing");
    watchPill();
    releaseOld?.();
    await old;
    await wait(0);
    expect(seen).toEqual([]); // het einde van de oude sync stopt hem niet
    expect(syncWithServer()).toBe(syncWithServer()); // nog steeds één tegelijk
    release?.();
    await own;
    expect(seen).toEqual(["synced"]);
  });

  it("gewoon versturen: het nieuwe account verstuurt zelf, na het lopende request", async () => {
    signOut();
    await signIn(B);
    signOut();
    await signIn(A);
    addItem(A);
    holding = isWrite;
    const old = flushNow();
    await wait(0);
    signOut();
    void signIn(B);
    await wait(0);
    addItem(B);
    const own = flushNow();
    await wait(0);
    // Nooit twee schrijfrequests naast elkaar (§7.3).
    expect(writes).toEqual([{ table: "list_items", session: A }]);
    expect(status.value).toBe("syncing");
    release?.();
    expect(await own).toBe(true);
    expect(await old).toBe(false);
    expect(writes.map((write) => write.session)).toEqual([A, B]);
    expect(queueLength.value).toBe(0);
    expect(status.value).toBe("synced");
  });

  it("een mislukt antwoord aan het vorige account raakt het nieuwe niet", async () => {
    addItem(A);
    holding = isWrite;
    failing = true;
    const old = syncWithServer();
    await wait(0);
    failing = false;
    signOut(true);
    const own = signIn(B);
    watchPill();
    release?.();
    await Promise.all([old, own]);
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(seen).toEqual(["synced"]);
    expect(lastError.value).toBeNull();
    expect(loadQueue(B)).toEqual([]);
    // Voor A geen poging, geen fout en geen nieuw tijdstip: het telt niet.
    expect(waitingFor(A)).toEqual([["item.create", 0, null]]);
    expect(loadSyncMeta(A)).toEqual({ lastSyncedAt: EARLIER, lastError: null });
  });

  it.each([
    ["met de sessie van een ander", B],
    ["zonder sessie", null],
  ])(
    "de rest van de wachtrij gaat nooit %s weg (LST-0128)",
    async (_name, next) => {
      L.renameList(listOf(A), "Nieuwe naam");
      addItem(A);
      addTask(A);
      holding = isWrite;
      const old = syncWithServer();
      await wait(0);
      signOut(true); // de sessie verliep: wat nog niet weg is blijft bewaard
      const own = next && signIn(next);
      release?.();
      await Promise.all([old, own]);
      expect(writes).toEqual([{ table: "lists", session: A }]);
      // Ook wat onderweg was blijft: dat request kan zonder sessie vertrokken
      // zijn, en dan raakt een update niets zonder dat de server een fout geeft.
      expect(waitingFor(A)).toEqual([
        ["list.update", 0, null],
        ["item.create", 0, null],
        ["task.create", 0, null],
      ]);
      expect(loadSyncMeta(A).lastSyncedAt).toBe(EARLIER);

      signOut();
      await signIn(A);
      expect(writes.slice(1).map((write) => write.session)).toEqual([A, A, A]);
      expect(loadQueue(A)).toEqual([]);
      expect(loadTaskQueue(A)).toEqual([]);
      expect(L.lists.value[0]?.title).toBe("Nieuwe naam");
    },
  );

  it("ook de taakwachtrij stopt bij het wisselen (LST-0128)", async () => {
    TL.renameTodoList(todoListOf(A), "Nieuwe naam");
    addTask(A);
    holding = isWrite;
    const old = syncWithServer();
    await wait(0);
    signOut(true);
    const own = signIn(B);
    release?.();
    await Promise.all([old, own]);
    expect(writes).toEqual([{ table: "todo_lists", session: A }]);
    expect(waitingFor(A)).toEqual([
      ["todo_list.update", 0, null],
      ["task.create", 0, null],
    ]);
  });

  it("ook een bundel die los opnieuw gaat stopt bij het wisselen (LST-0128)", async () => {
    addItem(A, "melk");
    addItem(A, "brood");
    refusesBundles = true;
    holding = ({ op, rows }) => op !== "select" && rows.length === 1;
    const old = syncWithServer();
    await wait(0);
    signOut(true);
    const own = signIn(B);
    release?.();
    await Promise.all([old, own]);
    expect(writes.map((write) => write.session)).toEqual([A, A]);
    expect(waitingFor(A)).toEqual([["item.create", 0, null]]);
  });

  // Een create die aankwam mag niet als "nooit geprobeerd" blijven wachten: dan
  // verdwijnt een latere wijziging in een create die niets meer doet.
  describe.each([
    ["gewijzigd", "karnemelk"],
    ["verwijderd", undefined],
  ])("een item dat al onderweg was en daarna is %s (LST-0128)", (_, text) => {
    let old: Promise<unknown>;

    beforeEach(async () => {
      addItem(A);
      const { id } = L.lists.value[0]!.items[0]!;
      holding = isWrite;
      old = syncWithServer();
      await wait(0);
      if (text) L.renameItem(id, text);
      else L.deleteItem(id);
      signOut(true);
    });

    const expectArrived = () => {
      const texts = text ? [text] : [];
      expect(server.rows("list_items").map((row) => row.text)).toEqual(texts);
      expect(L.lists.value[0]!.items.map((item) => item.text)).toEqual(texts);
      expect(loadQueue(A)).toEqual([]);
    };

    it("het antwoord komt na het wisselen", async () => {
      const own = signIn(B);
      release?.();
      await Promise.all([old, own]);
      expect(writes).toHaveLength(1);
      signOut();
      await signIn(A);
      expectArrived();
    });

    // Zo meldt supabase-js een weggevallen verbinding: een fout zonder code.
    const lost = { message: "TypeError: Failed to fetch", code: "" };

    it.each([
      ["een timeout", 10_000, undefined],
      ["de verbinding valt weg", 0, lost],
    ])("er komt geen antwoord: %s", async (_, ms, error) => {
      const own = signIn(B);
      await wait(ms);
      release?.(error);
      await Promise.all([old, own]);
      expect(waitingFor(A)[0]).toEqual(["item.create", 1, expect.any(String)]);
      signOut();
      await signIn(A);
      expectArrived();
    });

    it("terug naar hetzelfde account vóór het antwoord", async () => {
      void signIn(B);
      signOut();
      const back = signIn(A);
      await wait(0);
      release?.();
      await Promise.all([old, back]);
      expectArrived();
    });
  });

  it("wat op een lopend request wacht, vertrekt na het wisselen niet meer", async () => {
    addItem(A);
    holding = isWrite;
    const first = syncWithServer();
    await wait(0);
    signOut(true);
    void signIn(B);
    await wait(0);
    addItem(B);
    const second = flushNow(); // wacht op het request van A
    await wait(0);
    signOut(true);
    const own = signIn(A);
    await wait(0);
    expect(writes).toHaveLength(1); // ook A zelf wacht op zijn oude request
    release?.();
    await Promise.all([first, second, own]);
    expect(writes.filter((write) => write.session !== A)).toEqual([]);
    // Nooit verstuurd, dus geen poging; gaat mee als B weer inlogt.
    expect(waitingFor(B)).toEqual([["item.create", 0, null]]);
    expect(loadQueue(A)).toEqual([]);
  });

  it("hetzelfde account opnieuw gebonden: de lopende sync loopt gewoon door", async () => {
    addItem(A);
    holding = isWrite;
    const running = syncWithServer();
    await wait(0);
    bindSyncUser(A);
    expect(status.value).toBe("syncing");
    expect(syncWithServer()).toBe(running);
    release?.();
    await running;
    expect(writes).toHaveLength(1);
    expect(loadQueue(A)).toEqual([]);
    expect(status.value).toBe("synced");
  });

  it("en weer terug: de oude sync verandert niets meer aan de nieuwe", async () => {
    holding = isPull("lists");
    const old = syncWithServer();
    await wait(0);
    const releaseOld = release;
    signOut();
    void signIn(B);
    signOut();
    const own = signIn(A);
    await own;
    expect(titles()).toEqual(["Van A", "Van A"]);
    expect(lastSyncedAt.value).toBe(START.toISOString());
    watchPill();
    await wait(1_000);
    releaseOld?.();
    await old;
    const pulls = server.requests.length;
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(server.requests).toHaveLength(pulls); // geen pull meer open
    expect(seen).toEqual([]);
    expect(lastSyncedAt.value).toBe(START.toISOString());
  });
});
