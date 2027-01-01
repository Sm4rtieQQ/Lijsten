import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick, ref, shallowRef, type Ref, type ShallowRef } from "vue";

import type { Task } from "../types/app";

const mocks = vi.hoisted(() => ({
  tasks: null as unknown as Ref<Task[]>,
  tasksKnown: null as unknown as Ref<boolean>,
  lastPull: null as unknown as ShallowRef<{
    before: readonly Task[];
    after: readonly Task[];
  } | null>,
  today: null as unknown as Ref<string>,
  toggleTask: vi.fn(),
  deleteTask: vi.fn(),
  updateTask: vi.fn(),
  stopClock: vi.fn(),
  startClock: vi.fn(),
}));

vi.mock("../composables/useTasks", () => ({
  useTasks: () => ({
    tasks: mocks.tasks,
    tasksKnown: mocks.tasksKnown,
    lastPull: mocks.lastPull,
    toggleTask: mocks.toggleTask,
    deleteTask: mocks.deleteTask,
    updateTask: mocks.updateTask,
  }),
}));
vi.mock("../composables/useTodoLists", () => ({
  useTodoLists: () => ({ todoLists: ref([]) }),
}));
vi.mock("../composables/useToday", () => ({
  useToday: () => ({ today: mocks.today, startClock: mocks.startClock }),
}));
vi.mock("../lib/sync", () => ({ TASK_WINDOW_DAYS: 90 }));

import { stubDialog } from "../lib/testing/dialogStub";
import TaskCalendar from "./TaskCalendar.vue";

const TODAY = "2026-12-30";
let counter = 0;
function task(overrides: Partial<Task> = {}): Task {
  counter += 1;
  return {
    id: `t${counter}`,
    todoListId: "L",
    name: `Taak ${counter}`,
    description: null,
    plannedDate: TODAY,
    position: counter,
    completedAt: null,
    completedOn: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
    ...overrides,
  };
}
const many = (count: number, overrides: Partial<Task> = {}): Task[] =>
  Array.from({ length: count }, () => task(overrides));

let wrapper: VueWrapper | undefined;
function setup(tasks: Task[] = []) {
  mocks.tasks.value = tasks;
  const w = mount(TaskCalendar, {
    props: { todoListId: "L", active: true },
    attachTo: document.body,
  });
  wrapper = w;
  const testid = (id: string) => w.find(`[data-testid=${id}]`);
  return {
    w,
    testid,
    cell: (date: string) => w.get(`[data-date="${date}"]`),
    range: () => testid("calendar-range").get("span").text(),
    heading: () => testid("calendar-heading").text(),
    rowIds: () =>
      w.findAll("[data-task-id]").map((r) => r.attributes("data-task-id")),
    unassigned: testid("calendar-unassigned"),
    back: w.get('button[aria-label="Vijf weken eerder"]'),
    ahead: w.get('button[aria-label="Vijf weken later"]'),
    handleBack: () =>
      (w.vm as unknown as { handleBack(): boolean }).handleBack(),
  };
}

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = stubDialog();
  mocks.tasks = ref([]);
  mocks.tasksKnown = ref(true);
  mocks.lastPull = shallowRef(null);
  mocks.today = ref(TODAY);
  mocks.toggleTask.mockReset().mockImplementation((id: string) => {
    mocks.tasks.value = mocks.tasks.value.map((t) =>
      t.id === id
        ? { ...t, completedAt: `${TODAY}T10:00:00.000Z`, completedOn: TODAY }
        : t,
    );
  });
  mocks.deleteTask.mockReset().mockImplementation((id: string) => {
    mocks.tasks.value = mocks.tasks.value.filter((t) => t.id !== id);
  });
  mocks.stopClock.mockReset();
  mocks.startClock.mockReset().mockReturnValue(mocks.stopClock);
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  restoreDialog();
});

describe("TaskCalendar — kalender (LST-0086)", () => {
  it("start de gedeelde klok bij mounten en stopt hem bij unmounten (§8.17)", () => {
    const { w } = setup();
    expect(mocks.startClock).toHaveBeenCalledTimes(1);
    w.unmount();
    wrapper = undefined;
    expect(mocks.stopClock).toHaveBeenCalledTimes(1);
  });

  it("toont vijf weken met vandaag gekozen, en per dag het aantal of het vinkje", () => {
    const { w, cell, range, testid } = setup([
      ...many(3),
      task({
        completedAt: "2026-12-29T10:00:00.000Z",
        completedOn: "2026-12-29",
      }),
    ]);
    expect(w.findAll("[data-date]")).toHaveLength(35);
    expect(range()).toBe("28 dec – 31 jan 2027");
    expect(testid("calendar-range").text()).toContain("5 weken");
    expect(cell(TODAY).attributes("aria-pressed")).toBe("true");
    expect(cell(TODAY).attributes("aria-current")).toBe("date");
    expect(cell(TODAY).text()).toBe("303");
    expect(cell("2026-12-29").text()).toBe("29");
    expect(cell("2026-12-29").find("svg").exists()).toBe(true);
    expect(cell("2026-12-29").attributes("data-past")).toBeDefined();
    expect(cell("2026-12-31").find("svg").exists()).toBe(false);
  });

  it("een lege takenlijst: lege dagen, niets gepland en alles ingepland", async () => {
    const { heading, testid, unassigned, w } = setup();
    expect(heading()).toBe("Woensdag 30 december (0)");
    expect(testid("calendar-empty").text()).toBe("Niets gepland.");
    expect(w.find("ul").exists()).toBe(false);
    expect(testid("calendar-open-day").exists()).toBe(true);
    await unassigned.trigger("click");
    expect(heading()).toBe("Niet ingepland (0)");
    expect(testid("calendar-empty").text()).toBe("Alles is ingepland.");
  });
});

describe("TaskCalendar — nog nooit opgehaald (LST-0077)", () => {
  it("ophalen in plaats van leeg; nergens een aantal of 'geen taken'", async () => {
    mocks.tasksKnown.value = false;
    const { cell, heading, testid, unassigned, w } = setup();
    expect(heading()).toBe("Woensdag 30 december");
    expect(testid("calendar-fetching").text()).toBe("Taken ophalen…");
    expect(testid("calendar-empty").exists()).toBe(false);
    expect(cell(TODAY).attributes("aria-label")).toBe("woensdag 30 december");
    expect(unassigned.text()).toBe("Niet ingepland");
    expect(unassigned.attributes("aria-label")).toBe("Niet ingepland");
    expect(w.html()).not.toContain("geen taken");

    await unassigned.trigger("click");
    expect(heading()).toBe("Niet ingepland");
    expect(testid("calendar-fetching").text()).toBe("Taken ophalen…");
  });

  it("eigen taken staan er, zonder aantal; na het ophalen komen de aantallen", async () => {
    mocks.tasksKnown.value = false;
    const { cell, heading, rowIds, testid, unassigned } = setup([
      ...many(9),
      task({ plannedDate: null }),
    ]);
    expect(rowIds()).toHaveLength(8);
    expect(testid("calendar-more").text()).toBe("Toon alle");
    expect(cell(TODAY).text()).toBe("30");
    expect(heading()).toBe("Woensdag 30 december");
    expect(unassigned.text()).toBe("Niet ingepland");

    mocks.tasksKnown.value = true;
    await nextTick();
    expect(testid("calendar-more").text()).toBe("Toon alle 9");
    expect(cell(TODAY).text()).toBe("309");
    expect(heading()).toBe("Woensdag 30 december (9)");
    expect(unassigned.text()).toBe("Niet ingepland1");
    expect(unassigned.attributes("aria-label")).toBe("Niet ingepland, 1 taak");
  });
});

describe("TaskCalendar — bladeren", () => {
  it("per vijf weken; de keuze en haar taken blijven staan", async () => {
    const { w, ahead, back, range, heading, rowIds, cell } = setup([
      task({ id: "a" }),
    ]);
    await ahead.trigger("click");
    expect(range()).toBe("1 feb – 7 mrt 2027");
    expect(w.findAll('[data-date][aria-pressed="true"]')).toHaveLength(0);
    expect(heading()).toBe("Woensdag 30 december (1)");
    expect(rowIds()).toEqual(["a"]);
    await back.trigger("click");
    expect(cell(TODAY).attributes("aria-pressed")).toBe("true");
  });

  it("de pijl terug is uit op de oudste pagina, en de focus gaat naar de periode", async () => {
    const { back, testid, range } = setup();
    (back.element as HTMLElement).focus();
    await back.trigger("click");
    expect(back.attributes("disabled")).toBeUndefined();
    expect(document.activeElement).toBe(back.element);
    await back.trigger("click");
    await nextTick();
    expect(back.attributes("disabled")).toBeDefined();
    expect(range()).toBe("19 okt – 22 nov");
    expect(document.activeElement).toBe(testid("calendar-range").element);
  });

  it("met de toetsen over de rand: bladert, en de focus gaat mee", async () => {
    const { cell, range } = setup();
    (cell("2026-12-28").element as HTMLElement).focus();
    await cell("2026-12-28").trigger("keydown", { key: "ArrowLeft" });
    await nextTick();
    expect(range()).toBe("23 nov – 27 dec");
    expect(document.activeElement).toBe(cell("2026-12-27").element);
    await cell("2026-12-27").trigger("keydown", { key: "PageDown" });
    await nextTick();
    expect(document.activeElement).toBe(cell("2027-01-31").element);
  });

  it("op de oudste pagina doet verder terug niets en blijft de focus staan", async () => {
    const { cell, back, range } = setup();
    await back.trigger("click");
    await back.trigger("click");
    const before = range();
    (cell("2026-10-20").element as HTMLElement).focus();
    await cell("2026-10-20").trigger("keydown", { key: "PageUp" });
    await nextTick();
    expect(range()).toBe(before);
    expect(document.activeElement).toBe(cell("2026-10-20").element);
  });
});

describe("TaskCalendar — taken van de keuze", () => {
  it("een tik op een dag toont die dag; Open deze dag meldt de datum", async () => {
    const { w, cell, heading, rowIds, testid } = setup([
      task({ id: "nu" }),
      task({ id: "later", plannedDate: "2027-01-01" }),
    ]);
    expect(rowIds()).toEqual(["nu"]);
    await cell("2027-01-01").trigger("click");
    expect(heading()).toBe("Vrijdag 1 januari 2027 (1)");
    expect(rowIds()).toEqual(["later"]);
    expect(w.find("[data-drag-handle]").exists()).toBe(false);
    await testid("calendar-open-day").trigger("click");
    expect(w.emitted("open-day")).toEqual([["2027-01-01"]]);
  });

  it("Niet ingepland: het aantal, de taken en geen Open deze dag", async () => {
    const { w, unassigned, heading, rowIds, testid } = setup([
      task({ id: "los", plannedDate: null }),
      task({ id: "oud", plannedDate: "2026-12-20" }),
    ]);
    expect(unassigned.attributes("aria-label")).toBe("Niet ingepland, 2 taken");
    expect(unassigned.attributes("aria-pressed")).toBe("false");
    await unassigned.trigger("click");
    expect(unassigned.attributes("aria-pressed")).toBe("true");
    expect(w.findAll('[data-date][aria-pressed="true"]')).toHaveLength(0);
    expect(heading()).toBe("Niet ingepland (2)");
    expect(rowIds().sort()).toEqual(["los", "oud"]);
    expect(testid("calendar-open-day").exists()).toBe(false);
  });

  it("precies acht taken: allemaal, zonder Toon alle", () => {
    const { rowIds, testid } = setup(many(8));
    expect(rowIds()).toHaveLength(8);
    expect(testid("calendar-more").exists()).toBe(false);
  });

  it("een heel lange lijst: acht rijen, Toon alle en Toon minder, en weer dicht bij een andere keuze", async () => {
    const { cell, rowIds, testid } = setup(many(120));
    const more = () => testid("calendar-more");
    expect(cell(TODAY).text()).toBe("30120");
    expect(rowIds()).toHaveLength(8);
    expect(more().text()).toBe("Toon alle 120");
    expect(more().attributes("aria-expanded")).toBe("false");
    await more().trigger("click");
    expect(rowIds()).toHaveLength(120);
    expect(more().text()).toBe("Toon minder");
    expect(more().attributes("aria-expanded")).toBe("true");
    await more().trigger("click");
    expect(rowIds()).toHaveLength(8);
    await more().trigger("click");
    await cell("2026-12-31").trigger("click");
    await cell(TODAY).trigger("click");
    expect(rowIds()).toHaveLength(8);
  });
});

describe("TaskCalendar — rijen", () => {
  it("afvinken werkt het vak en de kop meteen bij", async () => {
    const { w, cell, heading } = setup([task({ id: "a" })]);
    expect(cell(TODAY).text()).toBe("301");
    await w.get('button[aria-label="Taak afvinken"]').trigger("click");
    expect(mocks.toggleTask).toHaveBeenCalledWith("a");
    expect(cell(TODAY).text()).toBe("30");
    expect(cell(TODAY).find("svg").exists()).toBe(true);
    expect(heading()).toBe("Woensdag 30 december (0)");
    expect(w.get("[data-task-id=a]").attributes("data-done")).toBeDefined();
  });

  it("verwijderen in twee tikken; een andere keuze trekt de eerste in", async () => {
    const { w, cell, rowIds } = setup([task({ id: "a" })]);
    const remove = () => w.get("[data-testid=task-delete]");
    await remove().trigger("click");
    expect(remove().attributes("aria-pressed")).toBe("true");
    await cell("2026-12-31").trigger("click");
    await cell(TODAY).trigger("click");
    expect(remove().attributes("aria-pressed")).toBe("false");
    await remove().trigger("click");
    expect(mocks.deleteTask).not.toHaveBeenCalled();
    await remove().trigger("click");
    expect(mocks.deleteTask).toHaveBeenCalledWith("a");
    expect(rowIds()).toEqual([]);
  });

  it("het potlood opent de details; naar een andere dag verhuisd sluit ze voorgoed", async () => {
    const { w } = setup([task({ id: "a" })]);
    const dialog = () => document.querySelector("dialog[open]");
    await w.get("[data-testid=task-edit]").trigger("click");
    expect(dialog()).not.toBeNull();
    const before = mocks.tasks.value;
    mocks.tasks.value = [task({ id: "a", plannedDate: "2027-01-05" })];
    await nextTick();
    expect(dialog()).toBeNull();
    mocks.tasks.value = before;
    await nextTick();
    expect(dialog()).toBeNull();
  });

  it("niet meer zichtbaar: de details sluiten en de bevestiging vervalt", async () => {
    const { w } = setup([task({ id: "a" })]);
    await w.get("[data-testid=task-delete]").trigger("click");
    await w.get("[data-testid=task-edit]").trigger("click");
    await w.setProps({ active: false });
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(w.get("[data-testid=task-delete]").attributes("aria-pressed")).toBe(
      "false",
    );
  });
});

describe("TaskCalendar — terugknop (§8.13)", () => {
  it("eerst de bevestiging, dan naar vandaag, dan verder naar de pagina", async () => {
    const { w, ahead, cell, handleBack } = setup([
      task({ plannedDate: "2027-01-05" }),
    ]);
    await cell("2027-01-05").trigger("click");
    await ahead.trigger("click");
    await w.get("[data-testid=task-delete]").trigger("click");

    expect(handleBack()).toBe(true);
    await nextTick();
    expect(w.get("[data-testid=task-delete]").attributes("aria-pressed")).toBe(
      "false",
    );

    expect(handleBack()).toBe(true);
    await nextTick();
    expect(cell(TODAY).attributes("aria-pressed")).toBe("true");

    expect(handleBack()).toBe(false);
  });
});

describe("TaskCalendar — middernacht", () => {
  it("vandaag schuift mee, open taken rollen door en open details blijven open", async () => {
    const { w, cell, heading, unassigned } = setup([task({ id: "a" })]);
    await w.get("[data-testid=task-edit]").trigger("click");
    mocks.today.value = "2026-12-31";
    await nextTick();
    expect(cell("2026-12-31").attributes("aria-current")).toBe("date");
    expect(cell("2026-12-31").attributes("aria-pressed")).toBe("true");
    expect(cell(TODAY).attributes("data-past")).toBeDefined();
    expect(heading()).toBe("Donderdag 31 december (0)");
    expect(unassigned.attributes("aria-label")).toBe("Niet ingepland, 1 taak");
    expect(document.querySelector("dialog[open]")).not.toBeNull();
  });
});

describe("TaskCalendar — tint na een synchronisatie (LST-0087)", () => {
  /** Wat `pullFromServer` doet: `lastPull` zetten en de taken vervangen. */
  async function pull(after: Task[]): Promise<void> {
    mocks.lastPull.value = { before: mocks.tasks.value, after };
    mocks.tasks.value = after;
    await nextTick();
  }
  const changedDates = (w: VueWrapper) =>
    w
      .findAll("[data-date][data-changed]")
      .map((c) => c.attributes("data-date"));
  const changedRows = (w: VueWrapper) =>
    w
      .findAll("[data-task-id][data-changed]")
      .map((r) => r.attributes("data-task-id"));

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("een dag die niet gekozen is krijgt data-changed, en is het na 2000 ms kwijt", async () => {
    const a = task({ id: "a" });
    const { w, cell, unassigned, rowIds } = setup([a]);
    await pull([a, task({ plannedDate: "2027-01-05" })]);
    expect(changedDates(w)).toEqual(["2027-01-05"]);
    expect(cell("2027-01-05").attributes("aria-pressed")).toBe("false");
    expect(unassigned.attributes("data-changed")).toBeUndefined();
    expect(rowIds()).toEqual(["a"]);
    expect(changedRows(w)).toEqual([]);

    vi.advanceTimersByTime(1999);
    await nextTick();
    expect(changedDates(w)).toEqual(["2027-01-05"]);
    vi.advanceTimersByTime(1);
    await nextTick();
    expect(changedDates(w)).toEqual([]);
  });

  it("Niet ingepland en de gewijzigde rijen, ook na het kiezen van een andere dag", async () => {
    const a = task({ id: "a" });
    const { w, unassigned } = setup([a]);
    await pull([a, task({ id: "b" }), task({ id: "c", plannedDate: null })]);
    expect(changedDates(w)).toEqual([TODAY]);
    expect(changedRows(w)).toEqual(["b"]);
    expect(unassigned.attributes("data-changed")).toBeDefined();

    await unassigned.trigger("click");
    expect(changedRows(w)).toEqual(["c"]);

    vi.advanceTimersByTime(2000);
    await nextTick();
    expect(changedRows(w)).toEqual([]);
    expect(unassigned.attributes("data-changed")).toBeUndefined();
  });

  it("met minder beweging: dezelfde attributen, even lang", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("reduce"),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { w } = setup([task({ id: "a" })]);
    await pull([...mocks.tasks.value, task({ id: "b" })]);
    expect(changedDates(w)).toEqual([TODAY]);
    expect(changedRows(w)).toEqual(["b"]);
    vi.advanceTimersByTime(2000);
    await nextTick();
    expect(changedDates(w)).toEqual([]);
    expect(changedRows(w)).toEqual([]);
  });

  it("afvinken op dit apparaat en de eerste vulling tinten niet", async () => {
    const { w } = setup([]);
    await pull([task({ id: "a" })]);
    expect(changedDates(w)).toEqual([]);
    await w.get("[data-task-id=a] button").trigger("click");
    expect(mocks.toggleTask).toHaveBeenCalledWith("a");
    // De server stuurt dezelfde wijziging terug, met een nieuwe tijd.
    await pull(
      mocks.tasks.value.map((t) => ({
        ...t,
        updatedAt: "2026-12-30T12:00:00.000Z",
      })),
    );
    expect(changedDates(w)).toEqual([]);
    expect(changedRows(w)).toEqual([]);
  });

  it("verborgen: de tint verdwijnt meteen", async () => {
    const { w } = setup([task({ id: "a" })]);
    await pull([...mocks.tasks.value, task({ id: "b" })]);
    expect(changedDates(w)).toEqual([TODAY]);
    await w.setProps({ active: false });
    expect(changedDates(w)).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});
