import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createOutboxEntry } from "../lib/outbox";
import {
  loadTaskQueue,
  loadTasks,
  saveTaskQueue,
  saveTasks,
} from "../lib/storage";
import { fakeSupabase, type PgError } from "../lib/testing/fakeSupabase";
import type { Task } from "../types/app";
import { isParked } from "../types/sync";

/**
 * Een oudere dag openen terwijl er nog een wijziging van een taak van die dag
 * wacht (LST-0098), met de echte sync en opslag tegen een nep-Supabase.
 */
const mocks = vi.hoisted(() => ({
  client: null as unknown,
  duringLoad: null as (() => unknown) | null,
}));

vi.mock("../lib/supabase", () => ({
  get supabase() {
    return mocks.client;
  },
  isSupabaseConfigured: true,
}));
// Het antwoord is van vóór `duringLoad`: zo verandert er iets tijdens het laden.
vi.mock("../lib/sync", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/sync")>();
  return {
    ...real,
    pullTasksForDay: async (
      ...args: Parameters<typeof real.pullTasksForDay>
    ) => {
      const answer = await real.pullTasksForDay(...args);
      await mocks.duringLoad?.();
      return answer;
    },
  };
});
vi.mock("../lib/flushLock", () => ({
  withFlushLock: (_userId: string, fn: () => Promise<unknown>) => fn(),
}));

import { bindSyncUser, flushNow, syncWithServer } from "./useSync";
import { useTasks } from "./useTasks";
import { useTodoLists } from "./useTodoLists";

const USER = "00000000-0000-4000-8000-0000000000e1";
const LIST = "6f1e2d3c-4b5a-4968-8776-655443322110";
const A = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const B = "b1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const C = "c1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const OTHER = "00000000-0000-4000-8000-0000000000e2";
/** Twee dagen van vóór het 90-dagenvenster (vandaag is 7 december). */
const OLD = "2026-08-01";
const NEXT = "2026-08-20";

const T = useTasks();
useTodoLists();

/** Wat de server op een schrijfrequest antwoordt; `null`: gewoon opslaan. */
let refuse: PgError | null = null;
let server: ReturnType<typeof fakeSupabase>;

const TEMPORARY: PgError = { code: "PGRST001", message: "geen verbinding" };
const PERMANENT: PgError = { code: "42501", message: "geen toegang" };

const row = (id: string, name: string) => ({
  id,
  owner_id: USER,
  todo_list_id: LIST,
  name,
  description: null,
  planned_date: null,
  position: 0,
  completed_at: `${OLD}T10:00:00.000Z`,
  completed_on: OLD,
  created_at: "2026-07-01T09:00:00.000Z",
  updated_at: `${OLD}T10:00:00.000Z`,
});

/** Wat het scherm op een dag toont (`useTaskDay`): de kopie plus de geladen dag. */
const names = (day: string): string[] =>
  [...T.tasks.value, ...(T.olderDays.value[day] ?? [])]
    .filter((t) => t.completedOn === day)
    .map((t) => t.name)
    .sort();

/** De app sluit en start opnieuw; de opslag blijft zoals hij is. */
function restart(): void {
  bindSyncUser(null);
  bindSyncUser(USER);
}

async function open(day: string): Promise<void> {
  await expect(T.loadTasksForDay(day)).resolves.toEqual({ ok: true });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-07T10:00:00") });
  localStorage.clear();
  refuse = null;
  mocks.duringLoad = null;
  server = fakeSupabase({
    errorFor: (request) => (request.op === "select" ? null : refuse),
  });
  server.seed("todo_lists", {
    id: LIST,
    owner_id: USER,
    title: "Huis",
    position: 0,
    created_at: "2026-07-01T09:00:00.000Z",
    updated_at: "2026-07-01T09:00:00.000Z",
  });
  server.seed("tasks", row(A, "Ramen"));
  server.seed("tasks", row(B, "Dweilen"));
  mocks.client = server.client;
  bindSyncUser(USER);
  await syncWithServer();
  await open(OLD);
  expect(names(OLD)).toEqual(["Dweilen", "Ramen"]);
});

afterEach(() => {
  bindSyncUser(null);
  mocks.client = null;
  vi.useRealTimers();
});

describe("een oudere dag met een wachtende wijziging, na opnieuw starten (LST-0098)", () => {
  it("toont de gewijzigde taak op zijn dag, en bewaart hem niet in de kopie", async () => {
    refuse = TEMPORARY;
    T.updateTask(A, { name: "Ramen lappen" });

    restart();
    await open(OLD);

    expect(names(OLD)).toEqual(["Dweilen", "Ramen lappen"]);
    expect(T.tasks.value).toEqual([]);
    expect(loadTasks(USER)).toEqual([]);
    // Een volgende wijziging bouwt erop voort.
    T.updateTask(A, { description: "ook buiten" });
    expect(loadTaskQueue(USER).at(-1)).toMatchObject({
      type: "task.update",
      task: { id: A, name: "Ramen lappen", description: "ook buiten" },
    });
  });

  it("een taak met een wachtende verwijdering blijft weg", async () => {
    refuse = TEMPORARY;
    T.updateTask(A, { name: "Ramen lappen" });
    T.deleteTask(A);

    restart();
    await open(OLD);

    expect(names(OLD)).toEqual(["Dweilen"]);
  });

  it.each([
    ["in de kopie", false],
    ["alleen in de wachtrij", true],
  ])(
    "een taak die naar een andere dag ging, staat alleen op de nieuwe dag: %s",
    async (_, copyIsBehind) => {
      refuse = TEMPORARY;
      const copy = loadTasks(USER)!;
      // Uitgevinkt en op 20 augustus weer afgevinkt; intussen is die dag ook oud.
      vi.setSystemTime(new Date(`${NEXT}T10:00:00`));
      T.setTaskCompleted(A, false);
      T.setTaskCompleted(A, true);
      vi.setSystemTime(new Date("2026-12-07T10:00:00"));
      if (copyIsBehind) saveTasks(USER, copy);

      restart();
      await open(OLD);
      await open(NEXT);

      expect(names(OLD)).toEqual(["Dweilen"]);
      expect(names(NEXT)).toEqual(["Ramen"]);
    },
  );

  it("een dag toont geen taken van een takenlijst waarvan de verwijdering wacht", async () => {
    refuse = TEMPORARY;
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "todo_list.delete", todoListId: LIST }),
    ]);

    restart();
    await open(OLD);

    expect(names(OLD)).toEqual([]);
  });

  it("een uitgevinkte taak staat niet meer op de dag, wel bij de open taken", async () => {
    refuse = TEMPORARY;
    T.setTaskCompleted(A, false);

    restart();
    await open(OLD);

    expect(names(OLD)).toEqual(["Dweilen"]);
    expect(T.tasks.value.map((t) => t.id)).toEqual([A]);
  });

  it("een geparkeerde wijziging staat op zijn dag", async () => {
    refuse = PERMANENT;
    T.updateTask(A, { name: "Ramen lappen" });
    for (let i = 0; i < 3; i += 1) await syncWithServer();
    expect(loadTaskQueue(USER).map(isParked)).toEqual([true]);

    restart();
    await open(OLD);

    expect(names(OLD)).toEqual(["Dweilen", "Ramen lappen"]);
  });

  it.each([
    ["nog niet op de server", false],
    ["al op de server", true],
  ])("een wachtende nieuwe taak staat er één keer: %s", async (_, onServer) => {
    const task: Task = {
      id: C,
      todoListId: LIST,
      name: "Stofzuigen",
      description: null,
      plannedDate: null,
      position: 1,
      completedAt: `${OLD}T11:00:00.000Z`,
      completedOn: OLD,
      createdAt: `${OLD}T09:00:00.000Z`,
      updatedAt: `${OLD}T11:00:00.000Z`,
    };
    refuse = TEMPORARY;
    saveTaskQueue(USER, [createOutboxEntry({ type: "task.create", task })]);
    if (onServer) server.seed("tasks", row(C, "Stofzuigen"));

    restart();
    await open(OLD);

    expect(names(OLD)).toEqual(["Dweilen", "Ramen", "Stofzuigen"]);
  });
});

describe("een wijziging terwijl de oudere dag laadt (LST-0098)", () => {
  it("verstuurd tijdens het laden: het oudere antwoord gaat er niet overheen", async () => {
    T.updateTask(A, { name: "Ramen lappen" });
    T.deleteTask(B);
    restart();
    mocks.duringLoad = async () => {
      await flushNow();
      expect(loadTaskQueue(USER)).toEqual([]);
    };

    await open(OLD);

    expect(names(OLD)).toEqual(["Ramen lappen"]);
  });

  it("verstuurd en daarna weer gewijzigd: de laatste lokale stand telt", async () => {
    T.updateTask(A, { name: "Ramen lappen" });
    mocks.duringLoad = async () => {
      await flushNow();
      T.updateTask(A, { name: "Ramen boven" });
      expect(loadTaskQueue(USER)).toHaveLength(1);
    };

    await open(OLD);

    expect(names(OLD)).toEqual(["Dweilen", "Ramen boven"]);
  });

  it("nog niet verstuurd en weer gewijzigd: elke operatie telt één keer, de nieuwste wint", async () => {
    refuse = TEMPORARY;
    T.updateTask(A, { name: "Ramen lappen" });
    mocks.duringLoad = () => T.updateTask(A, { name: "Ramen boven" });

    await open(OLD);

    expect(names(OLD)).toEqual(["Dweilen", "Ramen boven"]);
    expect(loadTaskQueue(USER)).toHaveLength(2);
  });

  it("van gebruiker gewisseld: niets van de vorige gebruiker", async () => {
    refuse = TEMPORARY;
    T.updateTask(A, { name: "Ramen lappen" });
    restart();
    mocks.duringLoad = () => bindSyncUser(OTHER);

    await open(OLD);

    expect(T.olderDays.value).toEqual({});
    expect(T.tasks.value).toEqual([]);
  });
});
