import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, type EffectScope } from "vue";

import type { Task } from "../types/app";

const mocks = vi.hoisted(() => ({
  state: null as null | {
    tasks: import("vue").Ref<Task[]>;
    olderDays: import("vue").Ref<Record<string, Task[]>>;
    today: import("vue").Ref<string>;
  },
  addTask: vi.fn(),
  loadTasksForDay: vi.fn(),
}));

vi.mock("./useTasks", () => ({
  useTasks: () => ({
    tasks: mocks.state!.tasks,
    olderDays: mocks.state!.olderDays,
    addTask: mocks.addTask,
    loadTasksForDay: mocks.loadTasksForDay,
  }),
}));
vi.mock("./useToday", () => ({
  useToday: () => ({ today: mocks.state!.today, startClock: () => () => {} }),
}));
vi.mock("../lib/sync", () => ({ TASK_WINDOW_DAYS: 90 }));

import { NETWORK_ERROR } from "../lib/errorMessages";
import { OLDER_DAY_OFFLINE, useTaskDay } from "./useTaskDay";

let counter = 0;
function task(overrides: Partial<Task> = {}): Task {
  counter += 1;
  return {
    id: `t${counter}`,
    todoListId: "L",
    name: `Taak ${counter}`,
    description: null,
    plannedDate: null,
    position: counter,
    completedAt: null,
    completedOn: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
    ...overrides,
  };
}
const done = (completedOn: string, overrides: Partial<Task> = {}): Task =>
  task({
    completedAt: `${completedOn}T10:00:00.000Z`,
    completedOn,
    ...overrides,
  });
const ids = (list: readonly Task[]): string[] => list.map((t) => t.id);

let scope: EffectScope;
/** De getoonde takenlijst; een spec kan hem wisselen. */
const listId = ref("L");
function setup() {
  scope = effectScope();
  return scope.run(() => useTaskDay(() => listId.value))!;
}

beforeEach(() => {
  mocks.state = {
    tasks: ref([]),
    olderDays: ref({}),
    today: ref("2026-12-07"),
  };
  listId.value = "L";
  mocks.addTask.mockReset().mockReturnValue({ ok: true, id: "new" });
  mocks.loadTasksForDay.mockReset().mockResolvedValue({ ok: true });
});
afterEach(() => scope?.stop());

describe("useTaskDay — getoonde dag (LST-0041)", () => {
  it("begint op vandaag", () => {
    const day = setup();
    expect(day.shownDate.value).toBe("2026-12-07");
    expect(day.isToday.value).toBe(true);
  });

  it("vorige, volgende en terug naar vandaag", () => {
    const day = setup();
    day.goPrev();
    expect(day.shownDate.value).toBe("2026-12-06");
    expect(day.isToday.value).toBe(false);
    day.goNext();
    day.goNext();
    expect(day.shownDate.value).toBe("2026-12-08");
    day.goToday();
    expect(day.shownDate.value).toBe("2026-12-07");
  });

  it("een datum van buiten tonen: verleden, vandaag en ver vooruit (LST-0088)", async () => {
    const day = setup();
    day.showDate("2027-11-15");
    expect(day.shownDate.value).toBe("2027-11-15");
    expect(day.canAddToShownDay.value).toBe(true);
    day.showDate("2026-10-19");
    expect(day.shownDate.value).toBe("2026-10-19");
    expect(day.canAddToShownDay.value).toBe(false);
    day.showDate("2026-12-07");
    expect(day.isToday.value).toBe(true);
  });

  it("na middernacht volgt de dag vandaag, als vandaag getoond werd", async () => {
    const day = setup();
    mocks.state!.today.value = "2026-12-08";
    await nextTick();
    expect(day.shownDate.value).toBe("2026-12-08");
  });

  it("na middernacht blijft een andere getoonde dag staan", async () => {
    const day = setup();
    day.goNext();
    day.goNext();
    mocks.state!.today.value = "2026-12-08";
    await nextTick();
    expect(day.shownDate.value).toBe("2026-12-09");
  });
});

describe("useTaskDay — inhoud van de dag en Niet ingepland", () => {
  it("de dag toont zijn open en afgeronde taken; Niet ingepland de rest", () => {
    const today = task({ id: "today", plannedDate: "2026-12-07" });
    const doneToday = done("2026-12-07", { id: "doneToday" });
    const late = task({ id: "late", plannedDate: "2026-12-04" });
    const undated = task({ id: "undated" });
    const tomorrow = task({ id: "tomorrow", plannedDate: "2026-12-08" });
    mocks.state!.tasks.value = [today, doneToday, late, undated, tomorrow];

    const day = setup();
    expect(ids(day.dayTasks.value)).toEqual(["today", "doneToday"]);
    expect(ids(day.unassigned.value)).toEqual(["late", "undated"]);
    day.goNext();
    expect(ids(day.dayTasks.value)).toEqual(["tomorrow"]);
  });

  it("een verleden dag toont alleen wat toen is afgerond, niet de doorgerolde taak", () => {
    mocks.state!.tasks.value = [
      task({ id: "late", plannedDate: "2026-12-04" }),
      done("2026-12-04", { id: "doneThen" }),
    ];
    const day = setup();
    day.goPrev();
    day.goPrev();
    day.goPrev();
    expect(ids(day.dayTasks.value)).toEqual(["doneThen"]);
  });

  it("een oudere dag toont ook de geladen taken van buiten het venster", () => {
    const old = "2026-08-01";
    mocks.state!.olderDays.value = { [old]: [done(old, { id: "old" })] };
    const day = setup();
    day.shownDate.value = old;
    expect(ids(day.dayTasks.value)).toEqual(["old"]);
  });
});

describe("useTaskDay — per takenlijst (LST-0050)", () => {
  it("toont alleen de taken van de getoonde lijst, en volgt een wissel", async () => {
    const mine = task({ id: "mine", plannedDate: "2026-12-07" });
    const other = task({
      id: "other",
      todoListId: "B",
      plannedDate: "2026-12-07",
    });
    const otherUnassigned = task({ id: "otherU", todoListId: "B" });
    mocks.state!.tasks.value = [mine, other, otherUnassigned];
    const day = setup();

    expect(ids(day.dayTasks.value)).toEqual(["mine"]);
    expect(day.unassigned.value).toEqual([]);

    listId.value = "B";
    await nextTick();
    expect(ids(day.dayTasks.value)).toEqual(["other"]);
    expect(ids(day.unassigned.value)).toEqual(["otherU"]);
  });

  it("toevoegen gaat naar de getoonde lijst", () => {
    listId.value = "B";
    const day = setup();
    day.addUnassigned("x");
    expect(mocks.addTask).toHaveBeenCalledWith({
      todoListId: "B",
      name: "x",
      plannedDate: null,
    });
  });
});

describe("useTaskDay — oudere dagen laden (buiten 90 dagen)", () => {
  it("een dag binnen het venster laadt nooit", async () => {
    const day = setup();
    day.shownDate.value = "2026-09-08"; // precies 90 dagen terug
    await nextTick();
    expect(mocks.loadTasksForDay).not.toHaveBeenCalled();
    expect(day.olderState.value).toBe("idle");
  });

  it("een oudere dag laadt één keer per bezoek, met een laadstand", async () => {
    let resolve!: (v: { ok: true }) => void;
    mocks.loadTasksForDay.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const day = setup();
    day.shownDate.value = "2026-09-07";
    await nextTick();
    expect(mocks.loadTasksForDay).toHaveBeenCalledTimes(1);
    const [date, isShown] = mocks.loadTasksForDay.mock.calls[0]!;
    expect(date).toBe("2026-09-07");
    expect(isShown()).toBe(true);
    expect(day.olderState.value).toBe("loading");
    resolve({ ok: true });
    await Promise.resolve();
    await nextTick();
    expect(day.olderState.value).toBe("idle");
  });

  it("offline: een gewone NL-melding", async () => {
    mocks.loadTasksForDay.mockResolvedValue({
      ok: false,
      error: NETWORK_ERROR,
    });
    const day = setup();
    day.shownDate.value = "2026-01-05";
    await vi.waitFor(() => expect(day.olderState.value).toBe("error"));
    expect(day.olderMessage.value).toBe(OLDER_DAY_OFFLINE);
    expect(OLDER_DAY_OFFLINE).toBe(
      "Oudere dagen zijn alleen online te bekijken.",
    );
  });

  it("een andere fout toont de NL-tekst van loadTasksForDay", async () => {
    mocks.loadTasksForDay.mockResolvedValue({
      ok: false,
      error: "Synchronisatie mislukt. Probeer het opnieuw.",
    });
    const day = setup();
    day.shownDate.value = "2026-01-05";
    await vi.waitFor(() => expect(day.olderState.value).toBe("error"));
    expect(day.olderMessage.value).toBe(
      "Synchronisatie mislukt. Probeer het opnieuw.",
    );
  });

  it("een antwoord voor een dag die niet meer getoond wordt telt niet", async () => {
    let resolve!: (v: { ok: false; error: string }) => void;
    mocks.loadTasksForDay.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const day = setup();
    day.shownDate.value = "2026-01-05";
    await nextTick();
    day.goToday();
    await nextTick();
    resolve({ ok: false, error: NETWORK_ERROR });
    await Promise.resolve();
    await nextTick();
    expect(day.olderState.value).toBe("idle");
    expect(day.olderMessage.value).toBeNull();
  });

  it.each([{ ok: true }, { ok: false, error: NETWORK_ERROR }])(
    "terug op dezelfde dag: het antwoord van het vorige bezoek telt niet (%o)",
    async (previous) => {
      const answers: ((v: unknown) => void)[] = [];
      mocks.loadTasksForDay.mockImplementation(
        () => new Promise((r) => answers.push(r)),
      );
      const day = setup();
      for (const date of ["2026-01-05", "2026-12-07", "2026-01-05"]) {
        day.shownDate.value = date;
        await nextTick();
      }
      answers[0]!(previous);
      await Promise.resolve();
      await nextTick();
      expect(day.olderState.value).toBe("loading");
      answers[1]!({ ok: true });
      await Promise.resolve();
      await nextTick();
      expect(day.olderState.value).toBe("idle");
      expect(day.olderMessage.value).toBeNull();
    },
  );

  it("vraagt alleen voor het lopende bezoek opnieuw (LST-0107)", async () => {
    mocks.loadTasksForDay.mockReturnValue(new Promise(() => {}));
    const stillShown = (): boolean[] =>
      mocks.loadTasksForDay.mock.calls.map(([, isShown]) => isShown());
    const day = setup();
    day.shownDate.value = "2026-01-05";
    await nextTick();
    expect(stillShown()).toEqual([true]);
    day.goToday();
    await nextTick();
    expect(stillShown()).toEqual([false]);
    day.shownDate.value = "2026-01-05";
    await nextTick();
    expect(stillShown()).toEqual([false, true]);
    scope.stop(); // scherm weg
    expect(stillShown()).toEqual([false, false]);
  });
});

describe("useTaskDay — toevoegen", () => {
  it("aan de getoonde dag", () => {
    const day = setup();
    day.goNext();
    expect(day.addToShownDay("Pakket ophalen")).toEqual({
      ok: true,
      id: "new",
    });
    expect(mocks.addTask).toHaveBeenCalledWith({
      todoListId: "L",
      name: "Pakket ophalen",
      plannedDate: "2026-12-08",
    });
  });

  it("niet aan een verleden dag: die toont alleen wat toen is afgerond", () => {
    const day = setup();
    day.goPrev();
    expect(day.canAddToShownDay.value).toBe(false);
    expect(day.addToShownDay("Te laat")).toEqual({ ok: false, error: null });
    expect(mocks.addTask).not.toHaveBeenCalled();
    day.goToday();
    expect(day.canAddToShownDay.value).toBe(true);
    day.goNext();
    expect(day.canAddToShownDay.value).toBe(true);
  });

  it("aan Niet ingepland", () => {
    const day = setup();
    day.addUnassigned("Cadeau Sanne");
    expect(mocks.addTask).toHaveBeenCalledWith({
      todoListId: "L",
      name: "Cadeau Sanne",
      plannedDate: null,
    });
  });
});
