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

import { loadQueue, loadTaskQueue, saveQueue } from "../lib/storage";
import {
  fakeSupabase,
  type FakeRequest,
  type PgError,
} from "../lib/testing/fakeSupabase";
import { useLists } from "./useLists";
import { bindSyncUser, flushNow, useSync } from "./useSync";
import { useTodoLists } from "./useTodoLists";

/**
 * Versturen mislukt terwijl de opslag vol is (LST-0119, LST-0122). Echte sync en
 * opslag, tegen een nep-Supabase.
 */
const USER = "00000000-0000-4000-8000-0000000000e9";
const COPIES = /:(data|tasks|todo-lists):/;
const OFFLINE = { code: "", message: "Failed to fetch" };
const REFUSED = { code: "42501", message: "geweigerd" };

const LISTS = useLists();
const TODO = useTodoLists();
const { status, syncNow } = useSync();

let copiesFull = false;
/** Zoveel tekens passen er in de opslag (keys en waarden samen). */
let limit = Infinity;
let errorFor: (request: FakeRequest) => PgError | null = () => null;
let server: ReturnType<typeof fakeSupabase>;

const used = (): number =>
  Object.entries({ ...localStorage }).reduce(
    (sum, [key, value]) => sum + key.length + String(value).length,
    0,
  );

async function start(): Promise<void> {
  bindSyncUser(USER);
  await LISTS.hydrate(USER);
}

function stop(): void {
  LISTS.reset({ keepStoredData: true });
  bindSyncUser(null);
}

/** Eén lijst met Melk en Brood, verstuurd. Geeft de id's. */
async function setUp(): Promise<{ listId: string; itemId: string }> {
  stop();
  localStorage.clear();
  limit = Infinity;
  errorFor = () => null;
  server = fakeSupabase({ errorFor: (request) => errorFor(request) });
  mocks.client = server.client;
  await start();
  LISTS.createNewList("Boodschappen");
  const listId = LISTS.lists.value[0]!.id;
  LISTS.addItem(listId, "Melk");
  LISTS.addItem(listId, "Brood");
  expect(await flushNow()).toBe(true);
  return { listId, itemId: LISTS.lists.value[0]!.items[0]!.id };
}

/** Past nog in de wachtrij en niet in de kopie; daarna zijn er `free` tekens vrij. */
function changeWhileFull(change: () => void, free = 0): void {
  copiesFull = true;
  change();
  copiesFull = false;
  limit = used() + free;
}

const serverItem = (id: string) =>
  server.rows("list_items").find((row) => row.id === id);

beforeEach(() => {
  const realSetItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    key: string,
    value: string,
  ) {
    const old = this.getItem(key);
    const others = used() - (old === null ? 0 : key.length + old.length);
    if (
      (copiesFull && COPIES.test(key)) ||
      others + key.length + value.length > limit
    )
      throw new DOMException("vol", "QuotaExceededError");
    realSetItem.call(this, key, value);
  });
});

afterEach(() => {
  stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("versturen mislukt met een volle opslag (LST-0119)", () => {
  it("de wachttijd tussen de pogingen groeit tot 60 seconden", async () => {
    const { itemId } = await setUp();
    vi.useFakeTimers();
    const times: number[] = [];
    errorFor = () => {
      times.push(Date.now());
      return OFFLINE;
    };
    changeWhileFull(() => LISTS.renameItem(itemId, "Volkoren"));

    await flushNow();
    await vi.advanceTimersByTimeAsync(600_000);

    const waits = times.slice(1).map((t, i) => (t - times[i]!) / 1000);
    expect(waits.slice(0, 5)).toEqual([4, 8, 16, 32, 60]);
    expect(new Set(waits.slice(4))).toEqual(new Set([60]));
    expect(times.length).toBeGreaterThan(11); // voorbij poging 9
  });

  it("de taken gaan door en de pill is rood na een tik", async () => {
    const { itemId } = await setUp();
    errorFor = ({ table }) => (table === "list_items" ? OFFLINE : null);
    changeWhileFull(() => {
      LISTS.renameItem(itemId, "Volkoren");
      TODO.createTodoList("Huis");
    });

    await syncNow();

    expect(loadTaskQueue(USER)).toEqual([]);
    expect(server.rows("todo_lists")).toHaveLength(1);
    expect(status.value).toBe("error");
  });

  it("past parkeren niet, dan haalt de pull de wijziging niet weg en volgt er een retry", async () => {
    const { itemId } = await setUp();
    vi.useFakeTimers();
    let sent = 0;
    errorFor = ({ op }) => {
      if (op !== "update") return null;
      sent += 1;
      return REFUSED;
    };
    changeWhileFull(() => {
      LISTS.renameItem(itemId, "Volkoren");
      const [entry] = loadQueue(USER);
      saveQueue(USER, [
        { ...entry!, attempts: 2, rejections: 2, lastError: "x" },
      ]);
    });

    await syncNow();

    expect(LISTS.lists.value[0]!.items[0]!.text).toBe("Volkoren");
    expect(status.value).toBe("error");
    await vi.advanceTimersByTimeAsync(15_000);
    expect(sent).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000); // 2^4 s na poging 3
    expect(sent).toBe(2);
  });
});

describe("een verstuurde wijziging en de volle kopie (LST-0122)", () => {
  it.each([
    ["een netwerkfout", OFFLINE],
    ["een weigering", REFUSED],
  ])(
    "de oude waarde gaat er nooit overheen, bij %s en elke vrije ruimte",
    async (_name, error) => {
      const name = "Havermelk ".repeat(8).trim();
      const overwritten: number[] = [];
      for (let free = 0; free <= 300; free += 10) {
        const { listId, itemId } = await setUp();
        changeWhileFull(() => {
          LISTS.renameItem(itemId, name);
          for (let n = 1; n <= 6; n += 1) LISTS.addItem(listId, `Nieuw${n}`);
        }, free);
        errorFor = ({ op }) => (op === "update" ? null : error);
        await flushNow();
        expect(serverItem(itemId)?.text).toBe(name);

        stop();
        errorFor = () => OFFLINE;
        await start();
        limit = Infinity;
        LISTS.toggleItem(itemId);
        errorFor = () => null;
        await flushNow();

        expect(serverItem(itemId)?.done).toBe(true);
        if (serverItem(itemId)?.text !== name) overwritten.push(free);
      }
      expect(overwritten).toEqual([]);
    },
  );
});
