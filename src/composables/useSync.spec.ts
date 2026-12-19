import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NETWORK_ERROR } from "../lib/errorMessages";

const { mockFlushOutbox, mockLoadQueue, mockLoadSyncMeta, mockSaveSyncMeta } =
  vi.hoisted(() => ({
    mockFlushOutbox: vi.fn(),
    mockLoadQueue: vi.fn(),
    mockLoadSyncMeta: vi.fn(),
    mockSaveSyncMeta: vi.fn(),
  }));

vi.mock("../lib/sync", () => ({
  flushOutbox: mockFlushOutbox,
  backoffMs: () => 0,
  pullListsFromServer: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

vi.mock("../lib/storage", () => ({
  loadSyncMeta: mockLoadSyncMeta,
  saveSyncMeta: mockSaveSyncMeta,
  loadQueue: mockLoadQueue,
  browserStorage: {},
  queueKey: (userId: string) => `lijstjes:queue:${userId}`,
  syncMetaKey: (userId: string) => `lijstjes:sync:${userId}`,
  // De taakwachtrij (LST-0039) is hier leeg; zie useSync.tasks.spec.ts.
  loadTaskQueue: () => [],
  taskQueueKey: (userId: string) => `lijstjes:task-queue:${userId}`,
}));

// Het slot over tabbladen heen staat in useSync.multitab.spec.ts; hier geldt
// één instantie, dus gewoon doorlopen.
vi.mock("../lib/flushLock", () => ({
  withFlushLock: (_userId: string, fn: () => Promise<unknown>) => fn(),
}));

vi.mock("../lib/supabase", () => ({
  supabase: { auth: {} },
  isSupabaseConfigured: true,
}));

import {
  AUTO_PULL_MIN_INTERVAL_MS,
  FLUSH_DEBOUNCE_MS,
  MAX_FLUSH_WAIT_MS,
  bindSyncUser,
  flushBeforeSignOut,
  flushNow,
  markDirty,
  registerPuller,
  syncWithServer,
  syncWithServerIfStale,
  useSync,
} from "./useSync";

const { status, lastError, lastSyncedAt, syncNow } = useSync();

/** jsdom kent `navigator.onLine`; per test overschrijven op het instance-object. */
function setOnline(value: boolean): void {
  Object.defineProperty(window.navigator, "onLine", {
    configurable: true,
    value,
  });
}

describe("useSync — offline fast-path (D6, AGENTS.md §7.4)", () => {
  beforeEach(() => {
    setOnline(true);
    mockFlushOutbox.mockReset();
    mockLoadQueue.mockReset();
    mockLoadSyncMeta.mockReset();
    mockLoadQueue.mockReturnValue([]);
    mockLoadSyncMeta.mockReturnValue({ lastSyncedAt: null });
  });

  afterEach(() => {
    bindSyncUser(null);
    vi.useRealTimers();
  });

  it("bindt een gebruiker die offline start direct op error, zonder flushpoging", () => {
    setOnline(false);

    bindSyncUser("user-1");

    expect(status.value).toBe("error");
    // bindSyncUser zet bewust géén lastError: refreshStatus leidt alleen status
    // af; een echte flush/offline-event vult lastError wel in (D6).
    expect(mockFlushOutbox).not.toHaveBeenCalled();
  });

  it("zet bij het offline-event de pill onmiddellijk op error", () => {
    bindSyncUser("user-1");
    expect(status.value).toBe("synced"); // eerst normaal gesynchroniseerd

    window.dispatchEvent(new Event("offline"));

    expect(status.value).toBe("error");
    expect(lastError.value).toBe(NETWORK_ERROR);
  });

  it("flusht automatisch zodra de verbinding terug is (online-event)", async () => {
    mockFlushOutbox.mockResolvedValue({ ok: true, queue: [], error: null });
    bindSyncUser("user-1");
    window.dispatchEvent(new Event("offline"));
    expect(status.value).toBe("error");

    window.dispatchEvent(new Event("online"));

    await vi.waitFor(() => expect(mockFlushOutbox).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(status.value).toBe("synced"));
  });

  it("markDirty blijft error bij offline navigator en flusht niet (geen hangende spinner)", () => {
    vi.useFakeTimers();
    setOnline(false);
    bindSyncUser("user-1");
    expect(status.value).toBe("error");

    mockLoadQueue.mockReturnValue([{ opId: "op-1" }]);
    markDirty();

    // De 700ms-flush mag de offline short-circuit nooit voorbijgaan.
    vi.advanceTimersByTime(1000);
    expect(status.value).toBe("error");
    expect(mockFlushOutbox).not.toHaveBeenCalled();
  });

  it("markDirty online met lege wachtrij blijft synced (geen valse pending)", () => {
    bindSyncUser("user-1");
    markDirty();
    expect(status.value).toBe("synced");
  });
});

describe("useSync — volledige sync: pushen en dan binnenhalen (AGENTS.md §7.4)", () => {
  const puller = vi.fn<() => Promise<string | null>>();

  beforeEach(() => {
    setOnline(true);
    mockFlushOutbox.mockReset();
    mockLoadQueue.mockReset();
    mockLoadSyncMeta.mockReset();
    mockLoadQueue.mockReturnValue([]);
    mockLoadSyncMeta.mockReturnValue({ lastSyncedAt: null });
    mockFlushOutbox.mockResolvedValue({ ok: true, queue: [], error: null });
    puller.mockReset();
    puller.mockResolvedValue(null);
    registerPuller(puller);
    bindSyncUser("user-1");
  });

  afterEach(() => {
    registerPuller(null);
    bindSyncUser(null);
  });

  it("pusht eerst, haalt dan binnen; spinner tijdens de pull, daarna groen", async () => {
    let finishPull: (value: string | null) => void = () => {};
    puller.mockImplementation(
      () => new Promise((resolve) => (finishPull = resolve)),
    );

    const run = syncWithServer();
    await vi.waitFor(() => expect(puller).toHaveBeenCalledOnce());
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
    expect(status.value).toBe("syncing");

    finishPull(null);
    await run;
    expect(status.value).toBe("synced");
    expect(lastSyncedAt.value).not.toBeNull();
  });

  it("haalt niet binnen als de outbox na het pushen niet leeg is", async () => {
    mockFlushOutbox.mockResolvedValue({
      ok: false,
      queue: [{ opId: "op-1", attempts: 1, lastError: "x" }],
      error: "Synchronisatie mislukt. Probeer het opnieuw.",
    });
    await syncWithServer();
    expect(puller).not.toHaveBeenCalled();
  });

  it("twee aanroepen tegelijk = één sync", async () => {
    await Promise.all([syncWithServer(), syncWithServer()]);
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
    expect(puller).toHaveBeenCalledOnce();
  });

  it("een mislukte pull maakt de pill rood; de volgende sync herstelt", async () => {
    puller.mockResolvedValueOnce(NETWORK_ERROR);
    await syncWithServer();
    expect(status.value).toBe("error");
    expect(lastError.value).toBe(NETWORK_ERROR);

    await syncWithServer();
    expect(status.value).toBe("synced");
    expect(lastError.value).toBeNull();
  });

  it("een gooiende pull wordt afgevangen (reject nooit, §7.5)", async () => {
    puller.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await expect(syncWithServer()).resolves.toBeUndefined();
    expect(status.value).toBe("error");
    expect(lastError.value).toBe(NETWORK_ERROR);
  });

  it("een volle opslag laat de volledige sync niet rejecten (§7.5, LST-0058)", async () => {
    mockSaveSyncMeta.mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    try {
      await expect(syncWithServer()).resolves.toBeUndefined();
      expect(puller).toHaveBeenCalledOnce();
      expect(status.value).toBe("synced");
      expect(lastError.value).toBeNull();
    } finally {
      mockSaveSyncMeta.mockReset();
    }
  });

  it("de pill (syncNow) doet de volledige sync", async () => {
    await syncNow();
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
    expect(puller).toHaveBeenCalledOnce();
  });
});

describe("useSync — versturen 30 s na de laatste wijziging (AGENTS.md §7.3)", () => {
  const pendingOp = [{ opId: "op-1", attempts: 0, lastError: null }];

  beforeEach(() => {
    vi.useFakeTimers();
    setOnline(true);
    mockFlushOutbox.mockReset();
    mockLoadQueue.mockReset();
    mockLoadSyncMeta.mockReset();
    mockLoadSyncMeta.mockReturnValue({ lastSyncedAt: null });
    mockLoadQueue.mockReturnValue(pendingOp);
    mockFlushOutbox.mockImplementation(async () => {
      mockLoadQueue.mockReturnValue([]);
      return { ok: true, queue: [], error: null };
    });
    bindSyncUser("user-1");
  });

  afterEach(() => {
    bindSyncUser(null);
    vi.useRealTimers();
  });

  it("wacht 30 s na de laatste wijziging; de pill staat zolang op In wachtrij", async () => {
    markDirty();
    expect(status.value).toBe("pending");

    await vi.advanceTimersByTimeAsync(FLUSH_DEBOUNCE_MS - 1);
    expect(mockFlushOutbox).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
    expect(status.value).toBe("synced");
  });

  it("elke wijziging start de timer opnieuw: een reeks gaat samen in één keer", async () => {
    for (let i = 0; i < 5; i += 1) {
      markDirty();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(mockFlushOutbox).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(FLUSH_DEBOUNCE_MS);
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
  });

  it("bij doorlopend bewerken toch uiterlijk na 2 minuten", async () => {
    for (let elapsed = 0; elapsed < MAX_FLUSH_WAIT_MS; elapsed += 20_000) {
      markDirty();
      await vi.advanceTimersByTimeAsync(20_000);
    }
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
  });

  it("flushNow verstuurt meteen en de geplande verzending vervalt", async () => {
    markDirty();
    await flushNow();
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(FLUSH_DEBOUNCE_MS);
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
  });

  it("de pill (volledige sync) verstuurt meteen", async () => {
    markDirty();
    await syncNow();
    expect(mockFlushOutbox).toHaveBeenCalledOnce();
  });
});

describe("useSync — vóór het uitloggen (AGENTS.md §7.3)", () => {
  beforeEach(() => {
    setOnline(true);
    mockFlushOutbox.mockReset();
    mockLoadQueue.mockReset();
    mockLoadSyncMeta.mockReturnValue({ lastSyncedAt: null });
    mockLoadQueue.mockReturnValue([]);
    bindSyncUser("user-1");
  });
  afterEach(() => bindSyncUser(null));

  it("lege outbox → veilig, zonder te versturen", async () => {
    await expect(flushBeforeSignOut()).resolves.toBe(true);
    expect(mockFlushOutbox).not.toHaveBeenCalled();
  });

  it("wachtende wijzigingen die lukken → veilig", async () => {
    mockLoadQueue.mockReturnValue([
      { opId: "op-1", attempts: 0, lastError: null },
    ]);
    mockFlushOutbox.mockImplementation(async () => {
      mockLoadQueue.mockReturnValue([]);
      return { ok: true, queue: [], error: null };
    });
    await expect(flushBeforeSignOut()).resolves.toBe(true);
  });

  it("versturen mislukt (offline) → niet veilig, de UI vraagt bevestiging", async () => {
    mockLoadQueue.mockReturnValue([
      { opId: "op-1", attempts: 0, lastError: null },
    ]);
    setOnline(false);
    await expect(flushBeforeSignOut()).resolves.toBe(false);
  });
});

describe("useSync — automatische pull hooguit één keer per 30 s (AGENTS.md §7.4)", () => {
  const puller = vi.fn<() => Promise<string | null>>();

  beforeEach(() => {
    vi.useFakeTimers();
    setOnline(true);
    mockFlushOutbox.mockReset();
    mockLoadQueue.mockReset();
    mockLoadQueue.mockReturnValue([]);
    mockLoadSyncMeta.mockReturnValue({ lastSyncedAt: null });
    mockFlushOutbox.mockResolvedValue({ ok: true, queue: [], error: null });
    puller.mockReset();
    puller.mockResolvedValue(null);
    registerPuller(puller);
    bindSyncUser("user-1");
  });
  afterEach(() => {
    registerPuller(null);
    bindSyncUser(null);
    vi.useRealTimers();
  });

  it("slaat over binnen 30 s na de vorige sync, ook na een handmatige", async () => {
    await syncWithServer(); // bv. de pill of het opstarten
    await syncWithServerIfStale();
    expect(puller).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(AUTO_PULL_MIN_INTERVAL_MS);
    await syncWithServerIfStale();
    expect(puller).toHaveBeenCalledTimes(2);
  });

  it("de pill is niet begrensd", async () => {
    await syncWithServer();
    await syncNow();
    expect(puller).toHaveBeenCalledTimes(2);
  });
});

describe("useSync — sync-tijdstip bewaren na een flush (issue #7)", () => {
  beforeEach(() => {
    setOnline(true);
    mockFlushOutbox.mockReset();
    mockLoadQueue.mockReset();
    mockLoadSyncMeta.mockReset();
    mockSaveSyncMeta.mockReset();
    mockLoadQueue.mockReturnValue([]);
    mockLoadSyncMeta.mockReturnValue({ lastSyncedAt: null });
    mockFlushOutbox.mockResolvedValue({ ok: true, queue: [], error: null });
    bindSyncUser("user-1");
  });

  afterEach(() => {
    bindSyncUser(null);
  });

  it("bewaart het tijdstip van een geslaagde flush voor andere tabbladen", async () => {
    await expect(flushNow()).resolves.toBe(true);
    expect(mockSaveSyncMeta).toHaveBeenCalledWith(
      "user-1",
      { lastSyncedAt: lastSyncedAt.value, lastError: null },
      expect.anything(),
    );
  });

  it("een volle opslag maakt een geslaagde flush niet tot een fout", async () => {
    mockSaveSyncMeta.mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    await expect(flushNow()).resolves.toBe(true);
    expect(status.value).toBe("synced");
    expect(lastError.value).toBeNull();
    expect(mockFlushOutbox).toHaveBeenCalledTimes(1);
  });
});

describe("useSync — onverwachte fout tijdens het versturen (vangnet)", () => {
  beforeEach(() => {
    setOnline(true);
    mockFlushOutbox.mockReset();
    mockLoadQueue.mockReset();
    mockLoadSyncMeta.mockReset();
    mockLoadQueue.mockReturnValue([{ id: "e1" }]);
    mockLoadSyncMeta.mockReturnValue({ lastSyncedAt: null });
    bindSyncUser("user-1");
  });

  afterEach(() => {
    bindSyncUser(null);
  });

  it("zet de pill op error met een Nederlandse tekst, en geeft het slot vrij", async () => {
    mockFlushOutbox.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    await expect(flushNow()).resolves.toBe(false);
    expect(status.value).toBe("error");
    expect(lastError.value).toBe(NETWORK_ERROR);

    // `flushing` is vrijgegeven: een volgende flush gaat gewoon door.
    mockFlushOutbox.mockResolvedValue({ ok: true, queue: [], error: null });
    mockLoadQueue.mockReturnValue([]);
    await expect(flushNow()).resolves.toBe(true);
    expect(status.value).toBe("synced");
  });

  it("plant een nieuwe poging in na de fout", async () => {
    mockFlushOutbox.mockRejectedValueOnce(new Error("boom"));
    mockFlushOutbox.mockResolvedValue({ ok: true, queue: [], error: null });

    await flushNow();

    // `backoffMs` is hier 0: de ingeplande retry vuurt direct.
    await vi.waitFor(() => expect(mockFlushOutbox).toHaveBeenCalledTimes(2));
  });
});

describe("useSync — wisselt de gebruiker tijdens een flush (LST-0058)", () => {
  type Outcome = {
    ok: boolean;
    queue: unknown[];
    error: string | null;
    cleared?: boolean;
  };
  let answer: (value: Outcome) => void = () => {};
  let fail: (reason: unknown) => void = () => {};

  beforeEach(() => {
    setOnline(true);
    mockFlushOutbox.mockReset();
    mockLoadQueue.mockReset();
    mockLoadSyncMeta.mockReset();
    mockSaveSyncMeta.mockReset();
    mockLoadSyncMeta.mockReturnValue({ lastSyncedAt: null });
    mockLoadQueue.mockReturnValue([
      { opId: "op-1", attempts: 0, lastError: null },
    ]);
    mockFlushOutbox.mockImplementation(
      () =>
        new Promise<Outcome>((resolve, reject) => {
          answer = resolve;
          fail = reject;
        }),
    );
    bindSyncUser("user-1");
  });
  afterEach(() => bindSyncUser(null));

  /** Een flush voor user-1 loopt; daarna logt die uit en user-2 in. */
  async function switchDuringFlush(): Promise<{ run: Promise<boolean> }> {
    const run = flushNow();
    await vi.waitFor(() => expect(mockFlushOutbox).toHaveBeenCalledOnce());
    bindSyncUser(null);
    mockLoadQueue.mockReturnValue([]);
    bindSyncUser("user-2");
    return { run };
  }

  it.each([
    ["gelukt", { ok: true, queue: [], error: null }],
    ["mislukt", { ok: false, queue: [{ opId: "op-1" }], error: "Kapot" }],
  ])(
    "een %s resultaat van user-1 raakt de status van user-2 niet",
    async (_label, outcome) => {
      const { run } = await switchDuringFlush();

      answer(outcome);

      await expect(run).resolves.toBe(false);
      expect(mockSaveSyncMeta).not.toHaveBeenCalled();
      expect(status.value).toBe("synced");
      expect(lastError.value).toBeNull();
      expect(lastSyncedAt.value).toBeNull();
      expect(useSync().queueLength.value).toBe(0);
    },
  );

  it("een ander tabblad wist de opslag tijdens de flush: geen meta en geen pull", async () => {
    const puller = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValue(null);
    registerPuller(puller);
    try {
      const run = syncWithServer();
      await vi.waitFor(() => expect(mockFlushOutbox).toHaveBeenCalledOnce());
      mockLoadQueue.mockReturnValue([]);

      answer({ ok: true, queue: [], error: null, cleared: true });

      await run;
      expect(mockSaveSyncMeta).not.toHaveBeenCalled();
      expect(puller).not.toHaveBeenCalled();
      expect(lastSyncedAt.value).toBeNull();
    } finally {
      registerPuller(null);
    }
  });

  it("een ander tabblad wist de opslag tijdens een losse flush: de status blijft niet op syncing", async () => {
    const run = flushNow();
    await vi.waitFor(() => expect(mockFlushOutbox).toHaveBeenCalledOnce());
    mockLoadQueue.mockReturnValue([]);

    answer({ ok: true, queue: [], error: null, cleared: true });

    await expect(run).resolves.toBe(false);
    expect(status.value).toBe("synced");
  });

  it("ook een onverwachte fout van user-1 laat user-2 met rust", async () => {
    const { run } = await switchDuringFlush();

    fail(new Error("onverwacht"));

    await expect(run).resolves.toBe(false);
    expect(status.value).toBe("synced");
    expect(lastError.value).toBeNull();
  });
});
