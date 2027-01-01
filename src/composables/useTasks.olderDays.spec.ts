import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SYNC_GENERIC_ERROR } from "../lib/errorMessages";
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
  /** Wat er tijdens het laden van een dag gebeurt: één per request. */
  duringLoad: [] as (() => unknown)[],
  dayRequests: 0,
  /** Is het antwoord van vóór `duringLoad`, of van erna? */
  answerFirst: true,
}));

vi.mock("../lib/supabase", () => ({
  get supabase() {
    return mocks.client;
  },
  isSupabaseConfigured: true,
}));
vi.mock("../lib/sync", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/sync")>();
  return {
    ...real,
    pullTasksForDay: async (
      ...args: Parameters<typeof real.pullTasksForDay>
    ) => {
      mocks.dayRequests += 1;
      const change = mocks.duringLoad.shift();
      if (!mocks.answerFirst) await change?.();
      const answer = await real.pullTasksForDay(...args);
      if (mocks.answerFirst) await change?.();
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
/** Vanaf het hoeveelste dagrequest lezen mislukt. */
let readsFailFrom = Infinity;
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
  readsFailFrom = Infinity;
  mocks.duringLoad = [];
  mocks.answerFirst = true;
  server = fakeSupabase({
    errorFor: (request) => {
      if (request.op !== "select") return refuse;
      return mocks.dayRequests >= readsFailFrom ? TEMPORARY : null;
    },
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
  mocks.dayRequests = 0;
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

describe.each([
  ["van ervoor", true],
  ["van erna", false],
])(
  "een wijziging terwijl de oudere dag laadt, antwoord %s (LST-0107)",
  (_, answerFirst) => {
    beforeEach(() => {
      mocks.answerFirst = answerFirst;
    });

    /** Verstuurt alles; de wachtrij is daarna leeg. */
    async function send(): Promise<void> {
      await flushNow();
      expect(loadTaskQueue(USER)).toEqual([]);
    }

    it("wachtend en dan verstuurd", async () => {
      T.updateTask(A, { name: "Ramen lappen" });
      T.deleteTask(B);
      restart();
      mocks.duringLoad = [send];
      await open(OLD);
      expect(names(OLD)).toEqual(["Ramen lappen"]);
    });

    it("verstuurd en daarna weer gewijzigd: de laatste lokale stand telt", async () => {
      T.updateTask(A, { name: "Ramen lappen" });
      mocks.duringLoad = [
        async () => {
          await send();
          T.updateTask(A, { name: "Ramen boven" });
        },
      ];
      await open(OLD);
      expect(names(OLD)).toEqual(["Dweilen", "Ramen boven"]);
      expect(loadTaskQueue(USER)).toHaveLength(1);
    });

    it("weer gewijzigd en niet verstuurd: de nieuwste wint", async () => {
      refuse = TEMPORARY;
      T.updateTask(A, { name: "Ramen lappen" });
      mocks.duringLoad = [() => T.updateTask(A, { name: "Ramen boven" })];
      await open(OLD);
      expect(names(OLD)).toEqual(["Dweilen", "Ramen boven"]);
    });

    it("weer gewijzigd en alles verstuurd: de nieuwste wint", async () => {
      T.updateTask(A, { name: "Ramen lappen" });
      mocks.duringLoad = [
        async () => {
          T.updateTask(A, { name: "Ramen boven" });
          await send();
        },
      ];
      await open(OLD);
      expect(names(OLD)).toEqual(["Dweilen", "Ramen boven"]);
    });

    it("verwijderd en alles verstuurd: de taak blijft weg", async () => {
      T.updateTask(A, { name: "Ramen lappen" });
      mocks.duringLoad = [
        async () => {
          T.deleteTask(A);
          await send();
        },
      ];
      await open(OLD);
      expect(names(OLD)).toEqual(["Dweilen"]);
    });

    it("pas tijdens het laden gemaakt en verstuurd", async () => {
      mocks.duringLoad = [
        async () => {
          T.updateTask(A, { name: "Ramen lappen" });
          await send();
        },
      ];
      await open(OLD);
      expect(names(OLD)).toEqual(["Dweilen", "Ramen lappen"]);
    });

    it("een weggehaalde operatie telt niet meer mee (LST-0070)", async () => {
      refuse = TEMPORARY;
      T.updateTask(A, { name: "Ramen lappen" });
      mocks.duringLoad = [() => saveTaskQueue(USER, [])];
      await open(OLD);
      expect(names(OLD)).toEqual(["Dweilen", "Ramen"]);
    });

    it("van gebruiker gewisseld: geen tweede request, niets van de vorige", async () => {
      refuse = TEMPORARY;
      T.updateTask(A, { name: "Ramen lappen" });
      restart();
      mocks.duringLoad = [
        () => {
          T.addTask({
            todoListId: LIST,
            name: "Stofzuigen",
            plannedDate: null,
          });
          bindSyncUser(OTHER);
        },
      ];
      await open(OLD);
      expect(mocks.dayRequests).toBe(1);
      expect(T.olderDays.value).toEqual({});
      expect(T.tasks.value).toEqual([]);
    });

    it("andere dag geopend: geen tweede request, het antwoord telt niet", async () => {
      restart();
      let shown = OLD;
      mocks.duringLoad = [
        async () => {
          T.addTask({
            todoListId: LIST,
            name: "Stofzuigen",
            plannedDate: null,
          });
          await send();
          shown = NEXT;
        },
      ];
      await T.loadTasksForDay(OLD, () => shown === OLD);
      expect(mocks.dayRequests).toBe(1);
      expect(T.olderDays.value).toEqual({});
    });

    it("tweede request mislukt: de gewone fout, en opnieuw openen werkt", async () => {
      readsFailFrom = 2;
      T.updateTask(A, { name: "Ramen lappen" });
      mocks.duringLoad = [
        async () => {
          T.deleteTask(A);
          await send();
        },
      ];
      await expect(T.loadTasksForDay(OLD)).resolves.toEqual({
        ok: false,
        error: SYNC_GENERIC_ERROR,
      });
      expect(mocks.dayRequests).toBe(2);
      expect(names(OLD)).toEqual(["Dweilen"]);

      readsFailFrom = Infinity;
      await open(OLD);
      expect(names(OLD)).toEqual(["Dweilen"]);
    });

    it("bij elk request verandert er iets: na drie keer een fout, met de eigen wijzigingen", async () => {
      T.updateTask(B, { name: "Dweilen 0" });
      mocks.duringLoad = [
        async () => {
          T.deleteTask(A);
          await send();
        },
        async () => {
          T.updateTask(B, { name: "Dweilen 1" });
          await send();
        },
        async () => {
          T.updateTask(B, { name: "Dweilen 2" });
          await send();
        },
      ];
      await expect(T.loadTasksForDay(OLD)).resolves.toEqual({
        ok: false,
        error: SYNC_GENERIC_ERROR,
      });
      expect(mocks.dayRequests).toBe(3);
      expect(names(OLD)).toEqual(["Dweilen 2"]);
    });
  },
);

describe("wachten is geen wijziging tijdens het laden (LST-0107)", () => {
  it("samenvoegen vlak voor het versturen telt niet als verstuurd", async () => {
    refuse = TEMPORARY;
    T.updateTask(A, { name: "Ramen lappen" });
    T.updateTask(A, { name: "Ramen boven" });
    mocks.duringLoad = [
      async () => {
        await syncWithServer();
        expect(loadTaskQueue(USER)).toHaveLength(1);
      },
    ];

    await open(OLD);

    expect(mocks.dayRequests).toBe(1);
    expect(names(OLD)).toEqual(["Dweilen", "Ramen boven"]);
  });

  it("gemaakt en verwijderd, en allebei verstuurd: wel opnieuw vragen", async () => {
    const task = { ...T.olderDays.value[OLD]![0]!, id: C, name: "Stofzuigen" };
    saveTaskQueue(USER, [
      createOutboxEntry({ type: "task.create", task }),
      createOutboxEntry({ type: "task.delete", taskId: C }),
    ]);
    mocks.duringLoad = [() => saveTaskQueue(USER, [])];

    await open(OLD);

    expect(mocks.dayRequests).toBe(2);
  });

  it("een onleesbare operatie houdt de dag niet tegen", async () => {
    const broken = createOutboxEntry({ type: "task.delete", taskId: A });
    saveTaskQueue(USER, [
      { ...broken, type: "task.update" } as unknown as typeof broken,
    ]);
    await open(OLD);
    expect(mocks.dayRequests).toBe(1);
    expect(names(OLD)).toEqual(["Dweilen", "Ramen"]);
  });

  it.each([
    ["wachtend", TEMPORARY, false],
    ["geparkeerd", PERMANENT, true],
  ])(
    "%s: één request, ook als versturen weer mislukt",
    async (_, error, isStuck) => {
      refuse = error;
      T.updateTask(A, { name: "Ramen lappen" });
      for (let i = 0; i < 3; i += 1) await syncWithServer();
      expect(loadTaskQueue(USER).map(isParked)).toEqual([isStuck]);
      mocks.duringLoad = [() => syncWithServer()];

      await open(OLD);

      expect(mocks.dayRequests).toBe(1);
      expect(names(OLD)).toEqual(["Dweilen", "Ramen lappen"]);
    },
  );
});
