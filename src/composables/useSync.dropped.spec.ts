import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watch } from "vue";

import {
  fakeSupabase,
  type PgError,
  type Row,
} from "../lib/testing/fakeSupabase";

/**
 * Een weggegooide pull is geen sync (LST-0080), met de echte `useSync`,
 * `useLists`, `useTasks` en `useTodoLists` tegen een nep-Supabase. Een lokale
 * wijziging tijdens de pull gooit het antwoord terecht weg (§7.4), maar dan is
 * er niets binnengekomen: geen nieuw tijdstip, en de gegevens komen later
 * vanzelf alsnog.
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
  saveQueue,
  saveSyncMeta,
  syncMetaKey,
  taskQueueKey,
} from "../lib/storage";
import { isParked } from "../types/sync";
import { useLists } from "./useLists";
import {
  AUTO_PULL_MIN_INTERVAL_MS,
  FLUSH_DEBOUNCE_MS,
  MAX_FLUSH_WAIT_MS,
  bindSyncUser,
  flushBeforeSignOut,
  flushNow,
  registerPuller,
  syncWithServer,
  syncWithServerIfStale,
  useSync,
} from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

const USER = "00000000-0000-4000-8000-0000000000e1";
const L1 = "6f1e2d3c-4b5a-4968-8776-655443322110";
const T1 = "7f1e2d3c-4b5a-4968-8776-655443322110";
const EARLIER = "2026-12-30T08:00:00.000Z";
const START = new Date("2026-12-30T10:00:00.000Z");

const { status, lastSyncedAt, queueLength, lastError } = useSync();
const L = useLists();
const T = useTasks();
const TL = useTodoLists();

const row = (id: string, title: string): Row => ({
  id,
  owner_id: USER,
  title,
  position: 0,
  created_at: EARLIER,
  updated_at: EARLIER,
});

type Table = "lists" | "tasks" | "todo_lists";
/** Wat er lokaal gebeurt terwijl de server deze tabel beantwoordt (één keer). */
let during: Partial<Record<Table, () => void>> = {};
/** Hoe vaak de lijsten zijn opgehaald (elke ronde pullt ze precies één keer). */
let pulls = 0;
/** Wat er lokaal gebeurt terwijl de server iets opslaat (één keer). */
let duringWrite: (() => void) | null = null;
/** De server geeft op elk request van dit soort een (tijdelijke) fout. */
let failing:
  | "select"
  | `select ${Table}`
  | "write"
  | "write tasks"
  | "write list_items"
  | null = null;
/** Alleen het eerstvolgende ophalen mislukt. */
let failNextSelect = false;
/** De server weigert de taken definitief: die wijziging parkeert (#10). */
let refusing = false;
/** De `tasks`-tabel bestaat nog niet op de server (deploy-gat, LST-0039). */
let withoutTable = false;
/** Hoeveel wijzigingen de server kreeg (elk request, ook een mislukt). */
let writes = 0;
/** Houdt de pull vast tussen de lijsten en de taken, tot `release()`. */
let release: (() => void) | null = null;
let gate: Promise<void> | null = null;
const holdPull = () => {
  gate = new Promise((resolve) => {
    release = () => {
      gate = null;
      resolve();
    };
  });
};
/** Elke stand van de pill sinds `watchPill()`. */
let seen: string[] = [];
let stopWatching: (() => void) | null = null;
const watchPill = () => {
  seen = [];
  stopWatching = watch(status, (value) => seen.push(value), { flush: "sync" });
};
const setOnline = (value: boolean) => {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value,
  });
  window.dispatchEvent(new Event(value ? "online" : "offline"));
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const SERVER_ERROR: PgError = { code: "57014", message: "timeout" };
const REFUSED: PgError = { code: "23514", message: "check" };
const NO_TABLE: PgError = { code: "PGRST205", message: "no table" };
// Telt de pull-rondes en kan er een vasthouden.
registerPuller(async () => {
  pulls += 1;
  await gate;
  return null;
});

const addItem = () => void L.addItem(L1, "melk");
const addTask = () => void T.addTask({ name: "Bellen", todoListId: T1 });
const cases: Array<[string, Table, () => void]> = [
  ["lijsten", "lists", addItem],
  ["taken", "tasks", addTask],
  ["takenlijsten", "todo_lists", addTask],
];

const titles = () => [L.lists.value[0]?.title, TL.todoLists.value[0]?.title];

beforeEach(async () => {
  vi.useFakeTimers({ now: START });
  localStorage.clear();
  during = {};
  pulls = 0;
  failing = null;
  failNextSelect = false;
  refusing = false;
  withoutTable = false;
  writes = 0;
  duringWrite = null;
  gate = null;
  const server = fakeSupabase({
    errorFor: ({ op, table }) => {
      if (op !== "select") {
        const change = duringWrite;
        duringWrite = null;
        writes += 1;
        change?.();
        if (withoutTable && table === "tasks") return NO_TABLE;
        if (refusing && table === "tasks") return REFUSED;
      } else if (failNextSelect) {
        failNextSelect = false;
        return SERVER_ERROR;
      }
      const kind = op === "select" ? "select" : "write";
      return failing === kind || failing === `${kind} ${table}`
        ? SERVER_ERROR
        : null;
    },
    alterSelect: (answer, { table }) => {
      const change = during[table as Table];
      delete during[table as Table];
      change?.();
      return answer;
    },
  });
  server.seed("lists", row(L1, "Lijst"));
  server.seed("todo_lists", row(T1, "Takenlijst"));
  mocks.client = server.client;
  bindSyncUser(USER);
  await L.hydrate(USER);
  expect(titles()).toEqual(["Lijst", "Takenlijst"]);

  // De vorige sync is van eerder; intussen wijzigde een ander apparaat alles.
  saveSyncMeta(
    USER,
    { lastSyncedAt: EARLIER, lastError: null },
    browserStorage,
  );
  bindSyncUser(USER);
  server.rows("lists")[0]!.title = "Nieuw";
  server.rows("todo_lists")[0]!.title = "Nieuw";
  pulls = 0;
});

afterEach(async () => {
  stopWatching?.();
  stopWatching = null;
  release?.(); // ook na een mislukte spec loopt er niets meer
  release = null;
  await wait(0);
  setOnline(true);
  L.reset();
  bindSyncUser(null);
  mocks.client = null;
  vi.useRealTimers();
});

describe("useSync — een weggegooide pull telt niet als sync (LST-0080)", () => {
  it("zonder wijziging tijdens de pull: nieuw tijdstip en alles binnen", async () => {
    await syncWithServer();
    expect(lastSyncedAt.value).toBe(START.toISOString());
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it.each(cases)(
    "%s: een wijziging tijdens de pull geeft geen nieuw tijdstip",
    async (_name, table, change) => {
      during[table] = change;
      await syncWithServer();
      expect(during).toEqual({}); // de wijziging viel echt in de pull
      expect(status.value).toBe("pending");
      expect(lastSyncedAt.value).toBe(EARLIER);
    },
  );

  it.each(cases)(
    "%s: de gegevens komen daarna vanzelf binnen",
    async (_name, table, change) => {
      during[table] = change;
      await syncWithServer();
      expect(titles()).not.toEqual(["Nieuw", "Nieuw"]);
      await vi.advanceTimersByTimeAsync(2 * FLUSH_DEBOUNCE_MS);
      expect(status.value).toBe("synced");
      expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    },
  );

  it("een wijziging tijdens het versturen houdt de pull ook open", async () => {
    addItem();
    duringWrite = addItem;
    await syncWithServer();
    expect(duringWrite).toBeNull();
    expect(pulls).toBe(0);
    expect(lastSyncedAt.value).toBe(EARLIER);
    await wait(FLUSH_DEBOUNCE_MS);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(status.value).toBe("synced");
  });
});

/** Een weggegooide pull waarvan de wijziging al tijdens de pull vertrok. */
async function dropWithNothingLeft(): Promise<void> {
  during.lists = () => {
    addItem();
    void flushNow();
  };
  await syncWithServer();
  await wait(0);
  expect(status.value).toBe("synced");
  expect(queueLength.value).toBe(0);
  expect(lastSyncedAt.value).toBe(EARLIER);
  expect(titles()[0]).toBe("Lijst");
  pulls = 0;
}

describe("useSync — de stille inhaalpull (LST-0080)", () => {
  it("komt ook als er niets meer te versturen is, zonder dat de pill iets toont", async () => {
    await dropWithNothingLeft();
    watchPill();
    const counts: number[] = [];
    const stop = watch(queueLength, (n) => counts.push(n), { flush: "sync" });
    await wait(FLUSH_DEBOUNCE_MS);
    stop();
    expect(pulls).toBe(1);
    expect(seen).toEqual([]);
    expect(counts).toEqual([]);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(lastSyncedAt.value).toBe(new Date().toISOString());
    expect(loadSyncMeta(USER).lastSyncedAt).toBe(lastSyncedAt.value);
  });

  it("de pill loopt met een open pull precies zoals zonder", async () => {
    await syncWithServer();
    addItem();
    watchPill();
    await wait(FLUSH_DEBOUNCE_MS);
    const without = seen;
    stopWatching?.();

    during.lists = addItem;
    await syncWithServer();
    expect(queueLength.value).toBe(1);
    watchPill();
    pulls = 0;
    await wait(FLUSH_DEBOUNCE_MS);
    expect(pulls).toBe(1);
    expect(seen).toEqual(without);
  });

  it("een wijziging uit een ander tabblad: ook dan komt de pull alsnog", async () => {
    during.lists = () => {
      addItem();
      const queue = loadQueue(USER);
      void flushNow();
      // Het andere tabblad verstuurt dezelfde wachtrij; hier staat geen timer.
      saveQueue(USER, queue);
    };
    await syncWithServer();
    await wait(2 * FLUSH_DEBOUNCE_MS);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(status.value).toBe("synced");
  });

  it.each<[string, () => Promise<void> | void]>([
    ["een tik op de pill", () => syncWithServer()],
    [
      "terugkeren naar de app",
      () => {
        vi.setSystemTime(Date.now() + AUTO_PULL_MIN_INTERVAL_MS);
        return syncWithServerIfStale();
      },
    ],
    [
      "weer online",
      () => {
        setOnline(false);
        setOnline(true);
      },
    ],
  ])("%s haalt alles binnen: daarna geen tweede pull", async (_name, act) => {
    await dropWithNothingLeft();
    await act();
    await wait(0);
    expect(pulls).toBe(1);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(lastSyncedAt.value).not.toBe(EARLIER);
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(1);
  });

  it.each([
    ["uitloggen", null],
    ["een ander account", "00000000-0000-4000-8000-0000000000e2"],
  ])("%s wist de open pull en zijn timer", async (_name, next) => {
    await dropWithNothingLeft();
    expect(vi.getTimerCount()).toBe(1);
    bindSyncUser(next);
    expect(vi.getTimerCount()).toBe(0);
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(0);
  });

  it("een antwoord van na het wisselen telt niet voor het andere account", async () => {
    await dropWithNothingLeft();
    holdPull();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(pulls).toBe(1);
    bindSyncUser("00000000-0000-4000-8000-0000000000e2");
    release?.();
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(1);
    expect(lastSyncedAt.value).toBeNull();
    expect(status.value).toBe("synced");
    expect(TL.todoLists.value).toEqual([]);
  });

  it("offline: geen poging; zodra de verbinding terug is alsnog", async () => {
    await dropWithNothingLeft();
    setOnline(false);
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(0);
    expect(lastSyncedAt.value).toBe(EARLIER);

    watchPill();
    setOnline(true);
    await wait(0);
    expect(pulls).toBe(1);
    expect(seen).not.toContain("error");
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it("valt de verbinding tijdens de inhaalpull weg, dan blijft hij open zonder pull-fout", async () => {
    await dropWithNothingLeft();
    holdPull();
    await wait(FLUSH_DEBOUNCE_MS);
    failing = "select";
    setOnline(false);
    release?.();
    await wait(MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(1);

    failing = null;
    watchPill();
    setOnline(true);
    await wait(0);
    expect(seen).not.toContain("error");
    expect(pulls).toBe(2);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it("doorlopend typen: hooguit één inhaalpull per verzending, elke 2 min", async () => {
    during.lists = addItem;
    await syncWithServer();
    expect(pulls).toBe(1);
    pulls = 0;
    let sent = 0;
    const step = 10_000;
    const rounds = 5;
    for (let t = 0; t < rounds * MAX_FLUSH_WAIT_MS; t += step) {
      during.lists = addItem; // ook elke inhaalpull wordt weggegooid
      const before = queueLength.value;
      await wait(step);
      if (queueLength.value < before) sent += 1;
      addItem();
    }
    expect(sent).toBe(rounds);
    expect(pulls).toBe(rounds);
    expect(lastSyncedAt.value).toBe(EARLIER);

    during = {};
    await wait(FLUSH_DEBOUNCE_MS);
    expect(pulls).toBe(rounds + 1);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(rounds + 1);
  });

  it("alleen de taken weggegooid: het tijdstip blijft oud tot alles binnen is", async () => {
    addItem(); // deze sync verstuurt ook echt iets
    during.tasks = addTask;
    await syncWithServer();
    expect(titles()[0]).toBe("Nieuw"); // de lijsten kwamen wel binnen
    expect(lastSyncedAt.value).toBe(EARLIER);
    expect(loadSyncMeta(USER).lastSyncedAt).toBe(EARLIER);

    // Naar de achtergrond: wel verstuurd, maar de inhaalpull wordt weggegooid.
    during.tasks = addTask;
    await flushNow();
    await wait(0);
    expect(during).toEqual({});
    expect(lastSyncedAt.value).toBe(EARLIER);

    await wait(FLUSH_DEBOUNCE_MS);
    expect(lastSyncedAt.value).toBe(new Date().toISOString());
    expect(loadSyncMeta(USER).lastSyncedAt).toBe(lastSyncedAt.value);
  });

  it("één wachtrij mislukt: ook in de opslag blijft het tijdstip oud", async () => {
    during.lists = addItem;
    await syncWithServer();
    addTask();
    failing = "write tasks";
    await wait(FLUSH_DEBOUNCE_MS); // de lijsten gaan goed, de taken niet
    expect(status.value).toBe("error");
    expect(loadSyncMeta(USER).lastSyncedAt).toBe(EARLIER);

    during.lists = addItem; // en hetzelfde bij een volledige sync
    addItem();
    await syncWithServer();
    expect(during).toEqual({});
    expect(status.value).toBe("error");
    expect(lastSyncedAt.value).toBe(EARLIER);
    expect(loadSyncMeta(USER).lastSyncedAt).toBe(EARLIER);
  });

  it("mislukt het versturen, dan wacht de pull op de bestaande retry", async () => {
    during.lists = addItem;
    await syncWithServer();
    pulls = 0;
    failing = "write";
    await wait(FLUSH_DEBOUNCE_MS);
    expect(status.value).toBe("error");
    await wait(MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(0);
    expect(lastSyncedAt.value).toBe(EARLIER);

    failing = null;
    await wait(10 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(1);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it("een echte fout in de inhaalpull: rood zoals elke pull-fout, zonder eigen lus", async () => {
    await dropWithNothingLeft();
    failing = "select";
    await wait(FLUSH_DEBOUNCE_MS);
    expect(status.value).toBe("error");
    expect(pulls).toBe(1);
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(1);

    failing = null;
    await syncWithServer();
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it("na een fout in de inhaalpull haalt de volgende verzending hem alsnog in", async () => {
    await dropWithNothingLeft();
    failing = "select";
    await wait(FLUSH_DEBOUNCE_MS);
    failing = null;
    addItem();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(pulls).toBe(2);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it("een tik tijdens de inhaalpull: meteen de spinner, daarna een volledige sync", async () => {
    watchPill();
    await syncWithServer();
    const ordinary = seen;
    stopWatching?.();
    bindSyncUser(USER);
    lastSyncedAt.value = EARLIER;
    L.lists.value[0]!.title = "Lijst";

    await dropWithNothingLeft();
    holdPull();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(pulls).toBe(1);
    expect(status.value).toBe("synced");

    watchPill();
    const sync = syncWithServer();
    expect(seen).toEqual(["syncing"]);
    release?.();
    await sync;
    expect(seen).toEqual(ordinary);
    expect(pulls).toBe(2);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it("alleen een geparkeerde wijziging over: de inhaalpull laat de pill met rust", async () => {
    refusing = true;
    addTask();
    await wait(5 * MAX_FLUSH_WAIT_MS);
    expect(loadTaskQueue(USER).map(isParked)).toEqual([true]);
    during.lists = () => {
      addItem();
      void flushNow();
    };
    await syncWithServer();
    await wait(0);
    expect(status.value).toBe("error");
    expect(queueLength.value).toBe(1);
    expect(titles()[0]).toBe("Lijst");
    pulls = 0;
    watchPill();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(pulls).toBe(1);
    expect(seen).toEqual([]);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(queueLength.value).toBe(1);
    expect(lastSyncedAt.value).toBe(EARLIER);
  });

  it("na een fout ingehaald terwijl de andere wachtrij faalt: daarna niet meer rood", async () => {
    await dropWithNothingLeft();
    failing = "select";
    await wait(FLUSH_DEBOUNCE_MS);
    expect(status.value).toBe("error");
    failing = "write tasks";
    addTask();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(titles()[0]).toBe("Nieuw");
    expect(status.value).toBe("error"); // de taak is nog niet verstuurd
    failing = null;
    await wait(10 * MAX_FLUSH_WAIT_MS);
    expect(queueLength.value).toBe(0);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it("weer online terwijl de inhaalpull nog loopt: niet rood, en alsnog ingehaald", async () => {
    await dropWithNothingLeft();
    holdPull();
    await wait(FLUSH_DEBOUNCE_MS);
    setOnline(false);
    setOnline(true);
    await wait(0);
    watchPill();
    failNextSelect = true; // de lopende pull faalt nog op de oude verbinding
    release?.();
    await wait(0);
    expect(failNextSelect).toBe(false);
    expect(seen).not.toContain("error");
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(lastSyncedAt.value).not.toBe(EARLIER);
    const done = pulls;
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(done);
  });

  it("een tik tijdens een inhaalpull na een fout: ook dan meteen de spinner", async () => {
    await dropWithNothingLeft();
    failing = "select";
    await wait(FLUSH_DEBOUNCE_MS);
    failing = null;
    addItem();
    holdPull();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(status.value).toBe("error");
    const sync = syncWithServer();
    expect(status.value).toBe("syncing");
    release?.();
    await sync;
    expect(status.value).toBe("synced");
  });

  it("loopt het versturen halverwege vast: ook dan blijft het opgeslagen tijdstip oud", async () => {
    await dropWithNothingLeft();
    addItem();
    addTask();
    const setItem = Storage.prototype.setItem;
    const full = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, key, value) {
        if (key === taskQueueKey(USER)) throw new Error("quota");
        setItem.call(this, key, value);
      });
    await wait(FLUSH_DEBOUNCE_MS); // de lijsten zijn verstuurd, de taken niet
    full.mockRestore();
    expect(loadQueue(USER)).toEqual([]);
    expect(status.value).toBe("error");
    expect(loadSyncMeta(USER).lastSyncedAt).toBe(EARLIER);
  });

  it("slaagt de retry al tijdens een volledige sync: de open pull komt daarna nog", async () => {
    during.todo_lists = addTask;
    await syncWithServer();
    expect(titles()).toEqual(["Nieuw", "Takenlijst"]);
    failing = "write tasks";
    holdPull();
    const sync = syncWithServer(); // de taak mislukt, de lijsten pullen nog
    await wait(0);
    failing = null;
    await wait(MAX_FLUSH_WAIT_MS); // intussen slaagt de retry
    expect(queueLength.value).toBe(0);
    release?.();
    await sync;
    await wait(FLUSH_DEBOUNCE_MS);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(status.value).toBe("synced");
    expect(lastSyncedAt.value).not.toBe(EARLIER);
  });

  it("toch niet uitgelogd: de open pull blijft gepland", async () => {
    refusing = true;
    addTask();
    await wait(5 * MAX_FLUSH_WAIT_MS);
    during.lists = () => {
      addItem();
      void flushNow();
    };
    await syncWithServer();
    await wait(0);
    expect(titles()[0]).toBe("Lijst");
    expect(await flushBeforeSignOut()).toBe(false); // de geparkeerde taak
    await wait(FLUSH_DEBOUNCE_MS);
    expect(titles()[0]).toBe("Nieuw");
  });

  it("elders uitgelogd tijdens het versturen: de sync-meta komt niet terug", async () => {
    await dropWithNothingLeft();
    addItem();
    duringWrite = () => localStorage.clear();
    await syncWithServer();
    expect(duringWrite).toBeNull();
    expect(localStorage.getItem(syncMetaKey(USER))).toBeNull();
  });
});

const OTHER = "00000000-0000-4000-8000-0000000000e2";
/** Het tijdstip op het scherm en in de opslag. */
const times = () => [lastSyncedAt.value, loadSyncMeta(USER).lastSyncedAt];
const OLD = [EARLIER, EARLIER];
const now = () => new Date().toISOString();
/** De app gesloten en weer geopend: alles uit het geheugen is weg. */
const reopen = () => {
  bindSyncUser(null);
  bindSyncUser(USER);
};
/** Eén geparkeerde taak in de wachtrij. */
const parkTask = async () => {
  refusing = true;
  addTask();
  await wait(5 * MAX_FLUSH_WAIT_MS);
  expect(loadTaskQueue(USER).map(isParked)).toEqual([true]);
  pulls = 0;
};

describe("useSync — ophalen mislukt: het oude tijdstip blijft (LST-0104)", () => {
  it.each<Table>(["lists", "tasks", "todo_lists"])(
    "alleen %s komt niet binnen: rood met het oude tijdstip",
    async (table) => {
      addItem(); // het versturen lukt en schrijft zelf al een nieuw tijdstip
      failing = `select ${table}`;
      await syncWithServer();
      expect(queueLength.value).toBe(0);
      expect(status.value).toBe("error");
      expect(times()).toEqual(OLD);
    },
  );

  it("een volgende sync die wel lukt geeft het nieuwe tijdstip", async () => {
    failing = "select";
    await syncWithServer();
    failing = null;
    await wait(1000);
    await syncWithServer();
    expect(status.value).toBe("synced");
    expect(times()).toEqual([now(), now()]);
    pulls = 0;
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(0);
  });

  it("de volgende verzending haalt alsnog op; tot dan blijft het tijdstip oud", async () => {
    failing = "select tasks";
    await syncWithServer();
    addItem();
    await wait(FLUSH_DEBOUNCE_MS); // verstuurd, maar ophalen mislukt weer
    expect(queueLength.value).toBe(0);
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);

    failing = null;
    addItem();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(times()).toEqual([now(), now()]);
  });

  it("twee soorten mislukt: pas groen als allebei binnen zijn", async () => {
    failing = "select";
    await syncWithServer();
    failing = "select tasks"; // de lijsten herstellen, de taken nog niet
    addItem();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(titles()[0]).toBe("Nieuw");
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);

    pulls = 0; // en nu geen eigen poging: pas bij de volgende verzending
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(0);
    failing = null;
    addItem();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(times()).toEqual([now(), now()]);
  });

  it("één soort hersteld terwijl de andere nog niet verstuurd kan worden: rood", async () => {
    failing = "select";
    await syncWithServer();
    failing = "write tasks";
    addItem();
    addTask();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(titles()).toEqual(["Nieuw", "Takenlijst"]);
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);
  });

  it("daarna mislukt ook het versturen: na de retry pas groen als alles binnen is", async () => {
    failing = "select";
    await syncWithServer();
    addItem();
    failing = "write";
    await syncWithServer();
    failing = null;
    holdPull();
    await wait(MAX_FLUSH_WAIT_MS);
    expect(queueLength.value).toBe(0);
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);
    release?.();
    await wait(0);
    expect(status.value).toBe("synced");
    expect(times()).toEqual([now(), now()]);
  });

  it("mislukt in een inhaalpull waar een volledige sync op wacht, die niet kan versturen: ook dan rood", async () => {
    during.lists = addItem;
    await syncWithServer(); // weggegooid: de pull staat open
    failing = "select";
    holdPull();
    await wait(FLUSH_DEBOUNCE_MS); // de inhaalpull mislukt, maar loopt nog
    addItem();
    failing = "write";
    const syncing = syncWithServer();
    release?.();
    await syncing;
    failing = null;
    holdPull();
    await wait(MAX_FLUSH_WAIT_MS);
    expect(queueLength.value).toBe(0);
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);
    release?.();
    await wait(0);
    expect(status.value).toBe("synced");
    expect(times()).toEqual([now(), now()]);
  });

  it("daarna geen taken-tabel meer (deploy-gat): de pill blijft niet rood", async () => {
    failing = "select tasks";
    await syncWithServer();
    expect(status.value).toBe("error");
    failing = null;
    withoutTable = true;
    addTask();
    await syncWithServer();
    expect(status.value).toBe("pending");
    expect(times()).toEqual(OLD);
    expect(vi.getTimerCount()).toBe(0); // geen extra verzending
    await syncWithServer();
    expect(vi.getTimerCount()).toBe(0); // ook niet na een tweede sync
  });

  it("offline overgeslagen en daarna geen taken-tabel (deploy-gat): geen extra verzending", async () => {
    addTask();
    setOnline(false);
    await syncWithServer();
    withoutTable = true;
    setOnline(true);
    await wait(0);
    await syncWithServer();
    expect(status.value).toBe("pending");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("viel in de inhaalpull alleen de verbinding weg, dan is een volgende sync die niet kan versturen niet rood", async () => {
    during.lists = addItem;
    await syncWithServer(); // weggegooid: de pull staat open
    holdPull();
    await wait(FLUSH_DEBOUNCE_MS);
    failing = "select";
    setOnline(false);
    release?.();
    await wait(0);
    addItem();
    await syncWithServer(); // offline: niets verstuurd
    failing = null;
    holdPull();
    watchPill();
    setOnline(true);
    await wait(0);
    expect(seen).not.toContain("error");
    expect(times()).toEqual(OLD);
    release?.();
    await wait(0);
    expect(status.value).toBe("synced");
    expect(times()).toEqual([now(), now()]);
  });

  it("daarna een weggegooide pull: rood tot de inhaalpull binnen is", async () => {
    failing = "select";
    await syncWithServer();
    failing = null;
    during.lists = addItem;
    await syncWithServer();
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);
    await wait(FLUSH_DEBOUNCE_MS);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
  });

  it("daarna een volledige sync: de pill is tijdens het ophalen niet rood", async () => {
    failing = "select";
    await syncWithServer();
    failing = null;
    watchPill();
    await syncWithServer();
    expect(seen).toContain("syncing");
    expect(seen).not.toContain("error");
    expect(status.value).toBe("synced");
  });

  it.each([
    ["uitgelogd", null],
    ["een ander account", OTHER],
  ])(
    "%s tijdens het versturen: in de opslag blijft het oude tijdstip",
    async (_name, next) => {
      addItem();
      duringWrite = () => bindSyncUser(next);
      await syncWithServer();
      await wait(0);
      // Dit antwoord telt niet (LST-0128): het gaat bij USER nog eens mee.
      expect(loadQueue(USER)).toHaveLength(1);
      expect(loadSyncMeta(USER).lastSyncedAt).toBe(EARLIER);
    },
  );

  it("geen eigen lus, en bij doortypen hooguit één poging per verzending", async () => {
    failing = "select";
    await syncWithServer();
    expect(pulls).toBe(1);
    await wait(5 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(1);

    pulls = 0;
    const rounds = 3;
    for (let t = 0; t < rounds * MAX_FLUSH_WAIT_MS; t += 10_000) {
      addItem();
      await wait(10_000);
    }
    expect(pulls).toBe(rounds);
    expect(times()).toEqual(OLD);
  });

  it("nog nooit gesynchroniseerd: er komt geen tijdstip", async () => {
    saveSyncMeta(USER, { lastSyncedAt: null, lastError: null }, browserStorage);
    bindSyncUser(USER);
    addItem();
    failing = "select";
    await syncWithServer();
    expect(status.value).toBe("error");
    expect(times()).toEqual([null, null]);
    failing = null;
    await syncWithServer();
    expect(times()).toEqual([now(), now()]);
  });

  it("offline tijdens het ophalen: weer online komt alles alsnog binnen", async () => {
    addItem();
    holdPull();
    const sync = syncWithServer();
    await wait(0);
    failing = "select";
    setOnline(false);
    release?.();
    await sync;
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);

    failing = null;
    setOnline(true);
    await wait(0);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(times()).toEqual([now(), now()]);
  });

  it("alleen een geparkeerde wijziging over: ook dan het oude tijdstip", async () => {
    await parkTask();
    failing = "select";
    await syncWithServer();
    expect(times()).toEqual(OLD);
    failing = null;
    addItem();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(queueLength.value).toBe(1);
    expect(times()).toEqual(OLD); // een geparkeerde wijziging is geen schone sync
  });

  it.each([
    ["uitloggen", null],
    ["een ander account", OTHER],
  ])("%s: de mislukte pull gaat niet mee", async (_name, next) => {
    failing = "select";
    await syncWithServer();
    failing = null;
    pulls = 0;
    bindSyncUser(next);
    expect(status.value).toBe("synced");
    expect(lastSyncedAt.value).toBeNull();
    await flushNow();
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(0);
  });

  it("de app gesloten en weer geopend: het oude tijdstip tot de sync bij het openen klaar is", async () => {
    addItem();
    failing = "select";
    await syncWithServer();
    failing = null;
    pulls = 0;
    L.reset({ keepStoredData: true });
    reopen();
    expect(times()).toEqual(OLD);
    holdPull();
    const opened = L.hydrate(USER); // wat `App.vue` bij het openen doet
    await wait(0);
    expect(pulls).toBe(1);
    expect(times()).toEqual(OLD);
    release?.();
    await opened;
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(times()).toEqual([now(), now()]);
  });

  it("de opslag heeft al tijdens het versturen van de taken weer het oude tijdstip", async () => {
    addItem();
    addTask();
    let stored: string | null = null;
    // De eerste schrijfactie is de lijst, de tweede de taak.
    duringWrite = () => {
      duringWrite = () => {
        stored = loadSyncMeta(USER).lastSyncedAt;
      };
    };
    await syncWithServer();
    expect(stored).toBe(EARLIER);
    expect(times()).toEqual([now(), now()]);
  });

  it("de app gesloten tijdens het ophalen: ook dan het oude tijdstip", async () => {
    addItem();
    holdPull();
    void syncWithServer();
    await wait(0);
    expect(queueLength.value).toBe(0);
    reopen();
    expect(times()).toEqual(OLD);
  });
});

describe("useSync — versturen mislukt in een volledige sync (LST-0105)", () => {
  /** Een volledige sync waarvan het versturen mislukt; er is niets opgehaald. */
  const failSend = async () => {
    addItem();
    failing = "write";
    await syncWithServer();
    expect(status.value).toBe("error");
    expect(pulls).toBe(0);
    expect(times()).toEqual(OLD);
  };

  it("de retry haalt ook op, en pas daarna is het tijdstip nieuw", async () => {
    await failSend();
    failing = null;
    holdPull();
    await wait(MAX_FLUSH_WAIT_MS);
    expect(queueLength.value).toBe(0);
    expect(pulls).toBe(1);
    expect(times()).toEqual(OLD);

    release?.();
    await wait(0);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(times()).toEqual([now(), now()]);
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(1);
  });

  it("alleen de taken mislukken: na de retry komen ook de taken binnen", async () => {
    addItem();
    addTask();
    failing = "write tasks";
    await syncWithServer();
    expect(titles()).toEqual(["Nieuw", "Takenlijst"]);
    expect(times()).toEqual(OLD);
    failing = null;
    await wait(MAX_FLUSH_WAIT_MS);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(status.value).toBe("synced");
    expect(lastSyncedAt.value).not.toBe(EARLIER);
  });

  it("blijft het versturen mislukken: niets ophalen en geen extra verzendingen", async () => {
    await failSend();
    expect(vi.getTimerCount()).toBe(1); // alleen de bestaande retry
    writes = 0;
    await wait(MAX_FLUSH_WAIT_MS);
    // De bestaande backoff: na 4, 8, 16, 32 en 60 s.
    expect(writes).toBe(5);
    expect(pulls).toBe(0);
    expect(times()).toEqual(OLD);
  });

  it("mislukt het ophalen na de retry: rood, het oude tijdstip en geen lus", async () => {
    await failSend();
    failing = "select";
    await wait(5 * MAX_FLUSH_WAIT_MS);
    expect(queueLength.value).toBe(0);
    expect(pulls).toBe(1);
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);
  });

  it("nog nooit gesynchroniseerd: pas een tijdstip als alles binnen is", async () => {
    saveSyncMeta(USER, { lastSyncedAt: null, lastError: null }, browserStorage);
    bindSyncUser(USER);
    addItem();
    failing = "write";
    await syncWithServer();
    failing = null;
    holdPull();
    await wait(MAX_FLUSH_WAIT_MS);
    expect(times()).toEqual([null, null]);
    release?.();
    await wait(0);
    expect(times()).toEqual([now(), now()]);
  });

  it.each([
    ["al offline vóór de sync", () => setOnline(false)],
    [
      "offline tijdens het versturen",
      () => {
        duringWrite = () => setOnline(false);
        failing = "write";
      },
    ],
  ])("%s: weer online komt ook de server binnen", async (_name, act) => {
    addItem();
    act();
    await syncWithServer();
    expect(pulls).toBe(0);
    expect(status.value).toBe("error");
    failing = null;
    setOnline(true);
    await wait(0);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(times()).toEqual([now(), now()]);
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(1);
  });

  it("offline gestart zonder wijzigingen: weer online geen tijdstip zonder gegevens", async () => {
    setOnline(false);
    await syncWithServer();
    holdPull();
    setOnline(true);
    await wait(0);
    expect(pulls).toBe(1);
    expect(times()).toEqual(OLD);
    release?.();
    await wait(0);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(times()).toEqual([now(), now()]);
  });

  it("loopt het versturen vast op een onverwachte fout: ook dan alsnog ophalen", async () => {
    addItem();
    addTask();
    const setItem = Storage.prototype.setItem;
    const full = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, key, value) {
        if (key === taskQueueKey(USER)) throw new Error("quota");
        setItem.call(this, key, value);
      });
    await syncWithServer();
    full.mockRestore();
    expect(times()).toEqual(OLD);
    await wait(MAX_FLUSH_WAIT_MS);
    expect(status.value).toBe("synced");
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(lastSyncedAt.value).not.toBe(EARLIER);
  });

  it("naast een geparkeerde wijziging: de gegevens komen na de retry", async () => {
    await parkTask();
    addItem();
    failing = "write";
    await syncWithServer();
    expect(titles()).toEqual(["Lijst", "Nieuw"]); // de taken mochten wel
    failing = null;
    await wait(MAX_FLUSH_WAIT_MS);
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(queueLength.value).toBe(1);
    expect(times()).toEqual(OLD);
  });

  it.each([
    ["uitloggen", null],
    ["een ander account", OTHER],
  ])("%s vóór de retry: er wordt niets meer opgehaald", async (_name, next) => {
    await failSend();
    failing = null;
    bindSyncUser(next);
    expect(vi.getTimerCount()).toBe(0);
    await flushNow();
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(0);
  });

  it("de app gesloten en weer geopend vóór de retry: nog het oude tijdstip", async () => {
    addItem();
    addTask();
    failing = "write tasks"; // de lijsten zijn wel verstuurd
    await syncWithServer();
    reopen();
    expect(times()).toEqual(OLD);
    failing = null;
    await syncWithServer(); // wat `hydrate` bij het openen doet
    expect(titles()).toEqual(["Nieuw", "Nieuw"]);
    expect(times()).toEqual([now(), now()]);
  });

  it("zonder taken-tabel (deploy-gat): geen extra verzending", async () => {
    withoutTable = true;
    addTask();
    await syncWithServer();
    expect(status.value).toBe("pending");
    expect(vi.getTimerCount()).toBe(0);
    writes = 0;
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(writes).toBe(0);
  });

  it("elders uitgelogd tijdens het versturen: daarna niets meer ophalen", async () => {
    addItem();
    duringWrite = () => localStorage.clear();
    await syncWithServer();
    await wait(2 * MAX_FLUSH_WAIT_MS);
    expect(pulls).toBe(0);
    expect(localStorage.getItem(syncMetaKey(USER))).toBeNull();
  });
});

describe("useSync — gewoon versturen, half gelukt: het oude tijdstip blijft (LST-0120)", () => {
  /** Een lijstitem en een taak, gewoon verstuurd: geen volledige sync, geen open pull. */
  const sendBoth = async () => {
    addItem();
    addTask();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(pulls).toBe(0);
  };

  it("de lijsten verstuurd, de taken niet: oud op het scherm, in de opslag en na heropenen", async () => {
    failing = "write tasks";
    await sendBoth();
    expect(loadQueue(USER)).toEqual([]);
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);
    reopen();
    expect(times()).toEqual(OLD);
  });

  it.each<[string, () => void]>([
    ["alleen lijsten", addItem],
    ["alleen taken", addTask],
    [
      "allebei",
      () => {
        addItem();
        addTask();
      },
    ],
  ])(
    "%s, alles verstuurd: overal het nieuwe tijdstip",
    async (_name, change) => {
      change();
      await wait(FLUSH_DEBOUNCE_MS);
      expect(status.value).toBe("synced");
      expect(times()).toEqual([now(), now()]);
      reopen();
      expect(times()).toEqual([now(), now()]);
    },
  );

  it("past het nieuwe tijdstip niet in de opslag, dan is er toch gewoon verstuurd", async () => {
    const setItem = Storage.prototype.setItem;
    let refused = 0;
    const full = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, key, value) {
        if (key === syncMetaKey(USER) && !value.includes(EARLIER)) {
          refused += 1;
          throw new Error("quota");
        }
        setItem.call(this, key, value);
      });
    await sendBoth();
    full.mockRestore();
    expect(refused).toBe(1);
    expect(queueLength.value).toBe(0);
    expect(status.value).toBe("synced");
    expect(vi.getTimerCount()).toBe(0); // geen retry
    expect(times()).toEqual([now(), EARLIER]);
  });

  it("slaagt de retry, dan is het tijdstip op beide plekken nieuw", async () => {
    failing = "write tasks";
    await sendBoth();
    failing = null;
    await wait(MAX_FLUSH_WAIT_MS);
    expect(status.value).toBe("synced");
    expect(lastSyncedAt.value).not.toBe(EARLIER);
    expect(loadSyncMeta(USER).lastSyncedAt).toBe(lastSyncedAt.value);
  });

  it("de opslag krijgt het nieuwe tijdstip pas als ook de taken verstuurd zijn", async () => {
    let stored: string | null = null;
    // De eerste schrijfactie is de lijst, de tweede de taak.
    duringWrite = () => {
      duringWrite = () => {
        stored = loadSyncMeta(USER).lastSyncedAt;
      };
    };
    await sendBoth();
    expect(stored).toBe(EARLIER);
    expect(times()).toEqual([now(), now()]);
  });

  it.each([
    ["de taken verstuurd, de lijsten niet", "write list_items"],
    ["allebei mislukt", "write"],
  ] as const)("%s: het oude tijdstip", async (_name, what) => {
    failing = what;
    await sendBoth();
    expect(loadTaskQueue(USER)).toHaveLength(what === "write" ? 1 : 0);
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);
    reopen();
    expect(times()).toEqual(OLD);
  });

  it("nog nooit gesynchroniseerd: er komt geen tijdstip", async () => {
    saveSyncMeta(USER, { lastSyncedAt: null, lastError: null }, browserStorage);
    bindSyncUser(USER);
    failing = "write tasks";
    await sendBoth();
    expect(times()).toEqual([null, null]);
    reopen();
    expect(times()).toEqual([null, null]);
  });

  it("alleen een geparkeerde taak over: het oude tijdstip", async () => {
    await parkTask();
    addItem();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(loadQueue(USER)).toEqual([]);
    expect(queueLength.value).toBe(1);
    expect(times()).toEqual(OLD);
    reopen();
    expect(times()).toEqual(OLD);
  });

  it("zonder taken-tabel (deploy-gat): het oude tijdstip", async () => {
    withoutTable = true;
    await sendBoth();
    expect(loadTaskQueue(USER)).toHaveLength(1);
    expect(times()).toEqual(OLD);
    reopen();
    expect(times()).toEqual(OLD);
  });

  it("loopt het versturen halverwege vast: het oude tijdstip", async () => {
    const setItem = Storage.prototype.setItem;
    addItem();
    addTask();
    const full = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, key, value) {
        if (key === taskQueueKey(USER)) throw new Error("quota");
        setItem.call(this, key, value);
      });
    await wait(FLUSH_DEBOUNCE_MS);
    full.mockRestore();
    expect(loadQueue(USER)).toEqual([]);
    expect(status.value).toBe("error");
    expect(times()).toEqual(OLD);
  });
});

describe("useSync — de spinner draait alleen zolang er iets loopt (LST-0121)", () => {
  /** Gewoon versturen (geen volledige sync), met alle standen van de pill. */
  const send = async () => {
    watchPill();
    await wait(FLUSH_DEBOUNCE_MS);
  };

  it.each([
    ["een lijstitem", addItem],
    ["een taak", addTask],
  ])(
    "%s gewijzigd tijdens het versturen: meteen In wachtrij, en één eigen verzending",
    async (_name, change) => {
      change();
      duringWrite = change;
      await send();
      expect(duringWrite).toBeNull();
      expect(seen).toEqual(["syncing", "pending"]);
      expect(queueLength.value).toBe(1);
      expect(vi.getTimerCount()).toBe(1); // de verzending van die wijziging
      expect(writes).toBe(1);
      await wait(FLUSH_DEBOUNCE_MS);
      expect(seen).toEqual(["syncing", "pending", "syncing", "synced"]);
      await wait(5 * MAX_FLUSH_WAIT_MS);
      expect(writes).toBe(2);
    },
  );

  it("zonder taken-tabel (deploy-gat): In wachtrij, zonder timer", async () => {
    withoutTable = true;
    addTask();
    await send();
    expect(seen).toEqual(["syncing", "pending"]);
    expect(vi.getTimerCount()).toBe(0);
    await wait(10 * MAX_FLUSH_WAIT_MS);
    expect(writes).toBe(1);
    expect(status.value).toBe("pending");
  });

  it("een volledige sync zonder taken-tabel: één keer de spinner, dan In wachtrij", async () => {
    withoutTable = true;
    addTask();
    watchPill();
    await syncWithServer();
    expect(pulls).toBe(1);
    expect(seen).toEqual(["syncing", "pending"]);
  });

  it("een volledige sync toont tussen versturen en ophalen niets anders", async () => {
    addItem();
    watchPill();
    await syncWithServer();
    expect(pulls).toBe(1);
    expect(seen).toEqual(["syncing", "synced"]);
  });

  it("de taken mislukt, de lijsten nog op te halen: pas aan het eind rood", async () => {
    failing = "write tasks";
    addTask();
    watchPill();
    await syncWithServer();
    expect(pulls).toBe(1);
    expect(seen).toEqual(["syncing", "error"]);
  });

  it("een wijziging tijdens het versturen in een volledige sync: daarna In wachtrij", async () => {
    addItem();
    duringWrite = addItem;
    watchPill();
    await syncWithServer();
    expect(seen).toEqual(["syncing", "pending"]);
  });

  it("een volledige sync die op een lopende verzending wacht: één keer de spinner", async () => {
    addItem();
    let sync: Promise<void> | null = null;
    duringWrite = () => {
      sync = syncWithServer();
      addItem();
    };
    await send();
    await sync;
    expect(pulls).toBe(1);
    expect(seen).toEqual(["syncing", "synced"]);
  });

  it("een wijziging tijdens de retry van een mislukte: de spinner blijft tot hij klaar is", async () => {
    failing = "write";
    addItem();
    await wait(FLUSH_DEBOUNCE_MS);
    expect(status.value).toBe("error");
    failing = null;
    duringWrite = addItem;
    watchPill();
    await flushNow();
    expect(seen).toEqual(["syncing", "pending"]);
  });

  it("even offline tijdens het versturen: weer online ook weer de spinner", async () => {
    addItem();
    duringWrite = () => {
      setOnline(false);
      setOnline(true);
    };
    await send();
    expect(seen).toEqual(["syncing", "error", "syncing", "synced"]);
  });

  it("even mislukt ophalen: de stille inhaalpull laat de pill rood tot alles binnen is", async () => {
    failNextSelect = true;
    await syncWithServer();
    addItem();
    holdPull();
    await send();
    expect(seen).toEqual(["syncing", "error"]); // de inhaalpull loopt nog
    release?.();
    await wait(0);
    expect(seen).toEqual(["syncing", "error", "synced"]);
  });

  it.each([
    ["gewoon versturen", flushNow],
    ["een volledige sync", syncWithServer],
  ])("%s, de server antwoordt nooit: de spinner stopt", async (_name, run) => {
    // Elk request blijft hangen tot de app het na haar timeout afbreekt.
    type Fail = (reason: Error) => void;
    const hanging = (signal?: AbortSignal): unknown =>
      new Proxy(
        {},
        {
          get: (_target, key) => {
            if (key === "abortSignal") return hanging;
            if (key !== "then") return () => hanging(signal);
            return (_ok: unknown, fail: Fail) =>
              signal?.addEventListener("abort", () => fail(new Error("abort")));
          },
        },
      );
    addItem();
    const client = mocks.client as { from: unknown };
    const { from } = client;
    client.from = () => hanging();
    watchPill();
    const done = run();
    await wait(9_000);
    expect(seen).toEqual(["syncing"]);
    await wait(21_000);
    await done;
    expect(seen.slice(0, 2)).toEqual(["syncing", "error"]);
    client.from = from;
    await wait(MAX_FLUSH_WAIT_MS); // de server antwoordt weer: de retry maakt het af
    expect(status.value).toBe("synced");
  });

  /** Een volledige sync die stukloopt: de takenwachtrij kan niet opgeslagen worden. */
  const crashFullSync = async () => {
    addItem();
    addTask();
    const setItem = Storage.prototype.setItem;
    const full = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(function (this: Storage, key, value) {
        if (key === taskQueueKey(USER)) throw new Error("quota");
        setItem.call(this, key, value);
      });
    watchPill();
    await syncWithServer();
    full.mockRestore();
  };

  it("een onverwachte fout in een volledige sync eindigt rood, tot de retry (LST-0123)", async () => {
    await crashFullSync();
    addItem(); // ook een wijziging vóór de retry maakt hem niet amber
    expect(seen).toEqual(["syncing", "error"]);
    await wait(MAX_FLUSH_WAIT_MS);
    expect(seen).toEqual(["syncing", "error", "syncing", "synced"]);
  });

  it.each([
    ["in ontwikkeling: één waarschuwing met alleen het soort fout", true],
    ["in productie: niets in de console", false],
  ])("een onverwachte fout %s (LST-0126)", async (_name, dev) => {
    vi.stubEnv("DEV", dev);
    const logs = (["warn", "log", "error"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}),
    );
    await crashFullSync();
    const lines = logs.flatMap((log) => log.mock.calls);
    logs.forEach((log) => log.mockRestore());
    vi.unstubAllEnvs();
    // Niet de melding: daar kan inhoud van de gebruiker in staan.
    expect(lines).toEqual(
      dev ? [["useSync: onverwachte fout bij het versturen", "Error"]] : [],
    );
    expect(lastError.value).toBe(
      "Synchronisatie mislukt. Probeer het opnieuw.",
    );
  });

  it("die fout blijft bij zijn eigen account (LST-0123)", async () => {
    await crashFullSync();
    expect(status.value).toBe("error");
    bindSyncUser(null);
    bindSyncUser("00000000-0000-4000-8000-0000000000e2");
    expect(status.value).toBe("synced");
  });

  describe("een ander account tijdens het versturen", () => {
    const other = "00000000-0000-4000-8000-0000000000e2";
    /** Wisselt terwijl de wijziging van USER onderweg is. */
    const switchDuringSend = async (then: () => void) => {
      addItem();
      const waiting = loadQueue(USER);
      duringWrite = () => {
        saveQueue(other, waiting);
        bindSyncUser(null);
        bindSyncUser(other);
        watchPill();
        then();
      };
      await wait(FLUSH_DEBOUNCE_MS);
      expect(duringWrite).toBeNull();
    };

    it("dat niets verstuurt: geen spinner", async () => {
      let first = "";
      await switchDuringSend(() => (first = status.value));
      expect([first, ...seen]).toEqual(["pending"]);
    });

    it("dat zelf synchroniseert: zijn spinner stopt pas als dat klaar is", async () => {
      holdPull();
      let sync: Promise<void> | null = null;
      await switchDuringSend(() => (sync = syncWithServer()));
      expect(pulls).toBe(1); // het versturen van USER is al klaar
      expect(seen).toEqual(["syncing"]);
      release?.();
      await sync;
      expect(seen).toEqual(["syncing", "synced"]);
    });

    it("en weer terug: de spinner is van de nieuwe sync, niet van de oude (LST-0103)", async () => {
      let sync: Promise<void> | null = null;
      let back = "";
      await switchDuringSend(() => {
        bindSyncUser(null);
        bindSyncUser(USER);
        back = status.value;
        sync = syncWithServer();
      });
      expect(back).toBe("pending");
      await sync;
      expect(seen.slice(-2)).toEqual(["syncing", "synced"]);
      expect(loadQueue(USER)).toEqual([]);
    });
  });
});
