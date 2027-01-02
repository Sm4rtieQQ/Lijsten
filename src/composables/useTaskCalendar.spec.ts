import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, type EffectScope } from "vue";

import type { Task } from "../types/app";

const mocks = vi.hoisted(() => ({
  state: null as null | {
    tasks: import("vue").Ref<Task[]>;
    tasksKnown: import("vue").Ref<boolean>;
    today: import("vue").Ref<string>;
  },
}));

// Alleen `tasks` en `tasksKnown`: `olderDays` of een laadactie lezen zou hier
// stukgaan.
vi.mock("./useTasks", () => ({
  useTasks: () => ({
    tasks: mocks.state!.tasks,
    tasksKnown: mocks.state!.tasksKnown,
  }),
}));
vi.mock("./useToday", () => ({
  useToday: () => ({ today: mocks.state!.today, startClock: () => () => {} }),
}));
vi.mock("../lib/sync", () => ({ TASK_WINDOW_DAYS: 90 }));
// Echt, maar per spec te vervangen: met 90 dagen is de grens altijd -2.
vi.mock("../lib/calendar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/calendar")>();
  return { ...actual, earliestPage: vi.fn(actual.earliestPage) };
});

import { earliestPage } from "../lib/calendar";
import { useTaskCalendar } from "./useTaskCalendar";

const TODAY = "2026-12-30";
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
function setup(tasks: Task[] = [], changedDays: string[] = []) {
  mocks.state!.tasks.value = tasks;
  scope = effectScope();
  const calendar = scope.run(() => useTaskCalendar("L", changedDays))!;
  const day = (date: string) =>
    calendar.days.value.find((d) => d.date === date);
  return { calendar, day };
}

beforeEach(() => {
  mocks.state = {
    tasks: ref([]),
    tasksKnown: ref(true),
    today: ref(TODAY),
  };
});
afterEach(() => {
  scope?.stop();
  vi.mocked(earliestPage).mockReset(); // terug naar de echte
});

describe("useTaskCalendar — dagen (LST-0086)", () => {
  it("toont vijf weken vanaf maandag van deze week", () => {
    const { calendar, day } = setup();
    expect(calendar.days.value).toHaveLength(35);
    expect(calendar.days.value[0]?.date).toBe("2026-12-28");
    expect(calendar.days.value[34]?.date).toBe("2027-01-31");
    expect(calendar.rangeTitle.value).toBe("28 dec – 31 jan 2027");
    expect(day(TODAY)).toMatchObject({ text: "30", today: true, past: false });
    expect(day("2026-12-29")).toMatchObject({ today: false, past: true });
    expect(day("2027-01-01")).toMatchObject({ text: "1 jan", past: false });
  });

  it("nog nooit opgehaald: geen aantal of vinkje, en een label zonder 'geen taken' (LST-0077)", () => {
    mocks.state!.tasksKnown.value = false;
    const { calendar, day } = setup([
      task({ plannedDate: TODAY }),
      done("2026-12-29"),
    ]);
    expect(calendar.days.value.every((d) => !d.open && !d.done)).toBe(true);
    expect(day(TODAY)?.label).toBe("woensdag 30 december");
    expect(calendar.dayTasks.value).toHaveLength(1);

    mocks.state!.tasksKnown.value = true;
    expect(day(TODAY)).toMatchObject({ open: 1, done: 0 });
    expect(day("2026-12-29")).toMatchObject({ open: 0, done: 1 });
    expect(day(TODAY)?.label).toBe("woensdag 30 december, 1 open taak");
  });

  it("geeft door welke dagen net gewijzigd zijn (LST-0087)", () => {
    const { calendar } = setup([], ["2027-01-04"]);
    const changed = calendar.days.value.filter((d) => d.changed);
    expect(changed.map((d) => d.date)).toEqual(["2027-01-04"]);
  });

  it("telt open en afgerond per dag, alleen van deze takenlijst", () => {
    const { day } = setup([
      task({ plannedDate: TODAY }),
      task({ plannedDate: TODAY }),
      task({ plannedDate: TODAY, todoListId: "ander" }),
      done(TODAY),
      done("2026-12-29"),
      task({ plannedDate: "2027-01-02" }),
    ]);
    expect(day(TODAY)).toMatchObject({
      open: 2,
      done: 1,
      label: "woensdag 30 december, 2 open taken, 1 afgerond",
    });
    expect(day("2026-12-29")).toMatchObject({ open: 0, done: 1 });
    expect(day("2027-01-02")).toMatchObject({ open: 1, done: 0 });
    expect(day("2027-01-03")).toMatchObject({ open: 0, done: 0 });
  });

  it("volgt een wijziging in de cache meteen", () => {
    const { calendar, day } = setup([task({ id: "a", plannedDate: TODAY })]);
    expect(day(TODAY)).toMatchObject({ open: 1, done: 0 });
    mocks.state!.tasks.value = [done(TODAY, { id: "a", plannedDate: TODAY })];
    expect(day(TODAY)).toMatchObject({ open: 0, done: 1 });
    expect(ids(calendar.dayTasks.value)).toEqual(["a"]);
  });
});

describe("useTaskCalendar — bladeren", () => {
  it("per vijf weken, terug tot de oudste hele pagina", () => {
    const { calendar } = setup();
    expect(calendar.canGoBack.value).toBe(true);
    calendar.goBack();
    calendar.goBack();
    expect(calendar.days.value[0]?.date).toBe("2026-10-19");
    expect(calendar.canGoBack.value).toBe(false);
    calendar.goBack();
    expect(calendar.days.value[0]?.date).toBe("2026-10-19");
    calendar.goAhead();
    expect(calendar.canGoBack.value).toBe(true);
  });

  it("laat de keuze staan, en vooruit is er geen grens", () => {
    const { calendar } = setup();
    calendar.selectDay("2027-01-05");
    for (let i = 0; i < 20; i += 1) calendar.goAhead();
    expect(calendar.days.value[0]?.date).toBe("2028-11-27");
    expect(calendar.selectedDay.value).toBe("2027-01-05");
  });
});

describe("useTaskCalendar — keuze", () => {
  it("begint op vandaag; een dag kiezen geeft de taken van die dag", () => {
    const { calendar } = setup([
      task({ id: "nu", plannedDate: TODAY }),
      task({ id: "later", plannedDate: "2027-01-05" }),
    ]);
    expect(calendar.selectedDay.value).toBe(TODAY);
    expect(ids(calendar.dayTasks.value)).toEqual(["nu"]);
    calendar.selectDay("2027-01-05");
    expect(ids(calendar.dayTasks.value)).toEqual(["later"]);
  });

  it("Niet ingepland: zonder datum en doorgerold", () => {
    const { calendar } = setup([
      task({ id: "los" }),
      task({ id: "oud", plannedDate: "2026-12-20" }),
      task({ id: "nu", plannedDate: TODAY }),
    ]);
    calendar.selectUnassigned();
    expect(calendar.selectedDay.value).toBeNull();
    expect(calendar.dayTasks.value).toEqual([]);
    expect(ids(calendar.unassigned.value).sort()).toEqual(["los", "oud"]);
  });

  it("goHome: deze week en vandaag, ook als maar één van de twee afwijkt", () => {
    const { calendar } = setup();
    expect(calendar.isHome.value).toBe(true);
    calendar.goAhead();
    expect(calendar.isHome.value).toBe(false);
    calendar.goHome();
    expect(calendar.isHome.value).toBe(true);
    calendar.selectUnassigned();
    expect(calendar.isHome.value).toBe(false);
    calendar.goHome();
    expect(calendar.selectedDay.value).toBe(TODAY);
    expect(calendar.days.value[0]?.date).toBe("2026-12-28");
  });
});

describe("useTaskCalendar — middernacht", () => {
  it("vandaag gekozen: de nieuwe dag wordt gekozen, en de week schuift mee", async () => {
    mocks.state!.today.value = "2027-01-03"; // zondag
    const { calendar, day } = setup();
    expect(calendar.days.value[0]?.date).toBe("2026-12-28");
    mocks.state!.today.value = "2027-01-04";
    await nextTick();
    expect(calendar.selectedDay.value).toBe("2027-01-04");
    expect(calendar.days.value[0]?.date).toBe("2027-01-04");
    expect(day("2027-01-04")?.today).toBe(true);
    expect(calendar.isHome.value).toBe(true);
  });

  it("een andere keuze blijft staan", async () => {
    const { calendar } = setup();
    calendar.selectDay("2027-01-05");
    mocks.state!.today.value = "2026-12-31";
    await nextTick();
    expect(calendar.selectedDay.value).toBe("2027-01-05");
    calendar.selectUnassigned();
    mocks.state!.today.value = "2027-01-01";
    await nextTick();
    expect(calendar.selectedDay.value).toBeNull();
  });

  // Van zondag op maandag: de oudste pagina begint dan een week later.
  it("een gekozen dag van vóór de oudste pagina: terug naar vandaag", async () => {
    mocks.state!.today.value = "2027-01-03";
    const { calendar } = setup();
    calendar.goBack();
    calendar.goBack();
    expect(calendar.days.value[0]?.date).toBe("2026-10-19");
    calendar.selectDay("2026-10-25");

    mocks.state!.today.value = "2027-01-04";
    await nextTick();
    expect(calendar.days.value[0]?.date).toBe("2026-10-26");
    expect(calendar.selectedDay.value).toBe("2027-01-04");
  });

  it("de eerste dag van de oudste pagina blijft gekozen", async () => {
    mocks.state!.today.value = "2027-01-03";
    const { calendar } = setup();
    calendar.selectDay("2026-10-26");
    mocks.state!.today.value = "2027-01-04";
    await nextTick();
    expect(calendar.selectedDay.value).toBe("2026-10-26");
  });

  it("een pagina ouder dan de grens schuift naar de oudste toegestane", async () => {
    const { calendar } = setup();
    calendar.goBack();
    calendar.goBack();
    vi.mocked(earliestPage).mockReturnValue(-1);
    mocks.state!.today.value = "2026-12-31";
    await nextTick();
    expect(calendar.days.value[0]?.date).toBe("2026-11-23");
    expect(calendar.canGoBack.value).toBe(false);
  });
});
