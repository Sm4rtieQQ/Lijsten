import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Task } from "../types/app";
import type { CreateTaskOp, OutboxOpPayload } from "../types/sync";
import { createOutboxEntry } from "../lib/outbox";
import {
  loadQueue,
  loadTaskQueue,
  saveQueue,
  saveTaskQueue,
  taskQueueKey,
} from "../lib/storage";
import {
  fakeSupabase,
  type FakeSupabaseOptions,
} from "../lib/testing/fakeSupabase";

/**
 * Twee wachtrijen in de scheduler (LST-0039), met de echte flush-engine en
 * opslag tegen een nep-Supabase: onafhankelijk versturen en binnenhalen, de
 * pill en het uitloggen tellen beide, en een ontbrekende `tasks`-tabel laat de
 * lijsten groen en de pill hooguit amber.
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
  bindSyncUser,
  flushBeforeSignOut,
  flushNow,
  getSyncUser,
  onSyncUserChange,
  registerPuller,
  syncWithServer,
  useSync,
} from "./useSync";

const USER = "00000000-0000-4000-8000-0000000000e1";
// UUIDs: `bindSyncUser` geeft elk ander lokaal id een nieuwe UUID (LST-0054).
const L1 = "6f1e2d3c-4b5a-4968-8776-655443322110";
const A = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const B = "b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const { status, queueLength, lastError, lastSyncedAt } = useSync();
const listPuller = vi.fn(() => Promise.resolve<string | null>(null));
const taskPuller = vi.fn(() => Promise.resolve<string | null>(null));

const task = (id: string): Task => ({
  id,
  todoListId: L1,
  name: id,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
});

const op = (payload: OutboxOpPayload) => createOutboxEntry(payload);
const listOps = (...ops: OutboxOpPayload[]) => saveQueue(USER, ops.map(op));
const taskOps = (...ops: OutboxOpPayload[]) => saveTaskQueue(USER, ops.map(op));

function useServer(options: FakeSupabaseOptions = {}) {
  const server = fakeSupabase(options);
  mocks.client = server.client;
  return server;
}

beforeEach(() => {
  localStorage.clear();
  listPuller.mockClear();
  taskPuller.mockClear();
  registerPuller(listPuller);
  registerPuller(taskPuller, "tasks");
});

afterEach(() => {
  bindSyncUser(null);
  registerPuller(null);
  registerPuller(null, "tasks");
  mocks.client = null;
  vi.useRealTimers();
});

describe("useSync — lijsten en taken naast elkaar (LST-0039)", () => {
  it("de pill en de wachtrijlengte tellen beide wachtrijen", () => {
    useServer();
    listOps({ type: "list.delete", listId: L1 });
    taskOps(
      { type: "task.create", task: task(A) },
      { type: "task.delete", taskId: B },
    );

    bindSyncUser(USER);

    expect(queueLength.value).toBe(3);
    expect(status.value).toBe("pending");
  });

  it("alleen taakoperaties in de wachtrij: In wachtrij, en een flush verstuurt ze", async () => {
    const server = useServer();
    taskOps({ type: "task.create", task: task(A) });
    bindSyncUser(USER);
    expect(status.value).toBe("pending");

    await expect(flushNow()).resolves.toBe(true);

    expect(server.rows("tasks").map((r) => r.id)).toEqual([A]);
    expect(status.value).toBe("synced");
  });

  it("een volledige sync verstuurt beide en haalt beide binnen", async () => {
    const server = useServer();
    listOps({ type: "list.create", listId: L1, title: "x" });
    taskOps({ type: "task.create", task: task(A) });
    bindSyncUser(USER);

    await syncWithServer();

    expect(server.requests.map((r) => r.table)).toEqual(["lists", "tasks"]);
    expect(listPuller).toHaveBeenCalledTimes(1);
    expect(taskPuller).toHaveBeenCalledTimes(1);
    expect(status.value).toBe("synced");
  });

  it("een falende taakwachtrij laat de lijsten-flush en -pull groen", async () => {
    const server = useServer({
      errorFor: (r) =>
        r.table === "tasks" ? { code: "PGRST000", message: "db down" } : null,
    });
    listOps({ type: "list.create", listId: L1, title: "x" });
    taskOps({ type: "task.create", task: task(A) });
    bindSyncUser(USER);

    await syncWithServer();

    expect(server.rows("lists").map((r) => r.id)).toEqual([L1]);
    expect(loadQueue(USER)).toEqual([]);
    expect(listPuller).toHaveBeenCalledTimes(1);
    expect(taskPuller).not.toHaveBeenCalled();
    expect(loadTaskQueue(USER)[0]).toMatchObject({ attempts: 1 });
    expect(status.value).toBe("error"); // de taakfout zelf is wel echt
  });

  it("en andersom: een falende lijstenwachtrij houdt de taken niet op", async () => {
    const server = useServer({
      errorFor: (r) =>
        r.table === "lists" ? { code: "PGRST000", message: "db down" } : null,
    });
    listOps({ type: "list.create", listId: L1, title: "x" });
    taskOps({ type: "task.create", task: task(A) });
    bindSyncUser(USER);

    await syncWithServer();

    expect(server.rows("tasks").map((r) => r.id)).toEqual([A]);
    expect(loadTaskQueue(USER)).toEqual([]);
    expect(taskPuller).toHaveBeenCalledTimes(1);
    expect(listPuller).not.toHaveBeenCalled();
    expect(loadQueue(USER)[0]).toMatchObject({ attempts: 1 });
  });

  it("alleen een geparkeerde taak in de wachtrij: beide pulls lopen, de pill blijft rood (LST-0059)", async () => {
    useServer({
      errorFor: (r) =>
        r.table === "tasks"
          ? { code: "42501", message: "permission denied" }
          : null,
    });
    saveTaskQueue(USER, [
      {
        ...op({ type: "task.create", task: task(A) }),
        attempts: 3,
        rejections: 3,
        lastError: "Geen toegang tot deze gegevens.",
        lastCode: "42501",
        parkedAt: "2026-12-18T10:00:00.000Z",
      },
    ]);
    bindSyncUser(USER);

    await syncWithServer();

    expect(loadTaskQueue(USER)).toHaveLength(1); // blijft geparkeerd
    expect(listPuller).toHaveBeenCalledTimes(1);
    expect(taskPuller).toHaveBeenCalledTimes(1);
    expect(status.value).toBe("error");
  });

  it("de pull van de ene wachtrij fout → pill rood; de andere pull loopt wel", async () => {
    useServer();
    bindSyncUser(USER);
    listPuller.mockResolvedValueOnce("Synchronisatie mislukt.");

    await syncWithServer();

    expect(taskPuller).toHaveBeenCalledTimes(1);
    expect(status.value).toBe("error");
    expect(lastError.value).toBe("Synchronisatie mislukt.");
  });
});

describe("useSync — zonder tasks-tabel (deploy-gat, LST-0039)", () => {
  it("lijsten synchroniseren gewoon; taken blijven staan; de pill wordt amber, nooit rood", async () => {
    const server = useServer({ missingTables: ["tasks"] });
    listOps({ type: "list.create", listId: L1, title: "x" });
    taskOps({ type: "task.create", task: task(A) });
    bindSyncUser(USER);

    await syncWithServer();

    expect(server.rows("lists").map((r) => r.id)).toEqual([L1]);
    expect(listPuller).toHaveBeenCalledTimes(1);
    expect(taskPuller).not.toHaveBeenCalled();
    expect(loadTaskQueue(USER)[0]).toMatchObject({
      attempts: 0,
      lastError: null,
    });
    expect(status.value).toBe("pending");
    expect(lastError.value).toBeNull();
    // Niet alles is verstuurd: geen nieuw sync-tijdstip.
    expect(lastSyncedAt.value).toBeNull();
  });

  it("geen retry-lus: pas de volgende flush probeert het weer, en nooit geparkeerd", async () => {
    vi.useFakeTimers();
    const server = useServer({ missingTables: ["tasks"] });
    taskOps({ type: "task.create", task: task(A) });
    bindSyncUser(USER);

    await flushNow();
    const after = server.requests.length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(server.requests.length).toBe(after);

    for (let i = 0; i < 5; i += 1) await syncWithServer();
    expect(loadTaskQueue(USER)[0]).toMatchObject({ attempts: 0 });
    expect(loadTaskQueue(USER)[0]!.parkedAt).toBeUndefined();
    expect(status.value).toBe("pending");
  });

  it("de taakpull meldt een ontbrekende tabel niet als fout (useTasks geeft null terug)", async () => {
    useServer({ missingTables: ["tasks"] });
    bindSyncUser(USER);

    await syncWithServer();

    expect(status.value).toBe("synced");
  });
});

describe("useSync — uitloggen met niet-verstuurde taken (LST-0039, §7.3)", () => {
  it("alleen taken in de wachtrij en geen verbinding → niet veilig ('Toch uitloggen')", async () => {
    useServer({ offline: () => true });
    taskOps({ type: "task.update", task: task(A) });
    bindSyncUser(USER);

    await expect(flushBeforeSignOut()).resolves.toBe(false);
  });

  it("taken die op de tabel wachten tellen ook als niet verstuurd", async () => {
    useServer({ missingTables: ["tasks"] });
    taskOps({ type: "task.create", task: task(A) });
    bindSyncUser(USER);

    await expect(flushBeforeSignOut()).resolves.toBe(false);
  });

  it("lukt het versturen van beide, dan is uitloggen veilig", async () => {
    useServer();
    listOps({ type: "list.delete", listId: L1 });
    taskOps({ type: "task.delete", taskId: A });
    bindSyncUser(USER);

    await expect(flushBeforeSignOut()).resolves.toBe(true);
  });
});

describe("useSync — wisselen van gebruiker en andere tabbladen (LST-0039)", () => {
  it("een wachtrij kan meerdere pulls hebben (taken en takenlijsten, LST-0050), in volgorde", async () => {
    useServer();
    const order: string[] = [];
    const todoListPuller = vi.fn(async () => {
      order.push("todo-lists");
      return null;
    });
    taskPuller.mockImplementationOnce(async () => {
      order.push("tasks");
      return null;
    });
    registerPuller(todoListPuller, "tasks");
    // Dezelfde functie twee keer registreren telt één keer.
    registerPuller(todoListPuller, "tasks");
    bindSyncUser(USER);

    await syncWithServer();

    expect(order).toEqual(["tasks", "todo-lists"]);
    expect(todoListPuller).toHaveBeenCalledTimes(1);
  });

  it("een fout uit de tweede pull van de taakwachtrij maakt de pill rood", async () => {
    useServer();
    registerPuller(async () => "Synchronisatie mislukt.", "tasks");
    bindSyncUser(USER);

    await syncWithServer();

    expect(taskPuller).toHaveBeenCalledTimes(1);
    expect(status.value).toBe("error");
  });

  it("bindSyncUser repareert eerst lokale ids die geen UUID zijn (LST-0054)", () => {
    useServer();
    taskOps({ type: "task.create", task: task("1796726846955-qzucqr43") });
    const seen: string[] = [];
    const stop = onSyncUserChange(() => {
      seen.push(...loadTaskQueue(USER).map((e) => (e as CreateTaskOp).task.id));
    });

    bindSyncUser(USER);
    stop();

    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
  });

  it("onSyncUserChange meldt elke binding; getSyncUser geeft de huidige", () => {
    const seen: Array<string | null> = [];
    const stop = onSyncUserChange((id) => seen.push(id));

    bindSyncUser(USER);
    expect(getSyncUser()).toBe(USER);
    bindSyncUser(null);
    stop();
    bindSyncUser("00000000-0000-4000-8000-0000000000e2");

    expect(seen).toEqual([USER, null]);
  });

  it("een wijziging van de taakwachtrij in een ander tabblad ververst de pill", () => {
    bindSyncUser(USER);
    expect(status.value).toBe("synced");

    taskOps({ type: "task.delete", taskId: A });
    window.dispatchEvent(
      new StorageEvent("storage", { key: taskQueueKey(USER) }),
    );

    expect(status.value).toBe("pending");
    expect(queueLength.value).toBe(1);
  });
});
