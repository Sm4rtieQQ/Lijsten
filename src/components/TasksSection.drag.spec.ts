import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick, ref, type Ref } from "vue";

import type { Task } from "../types/app";

const mocks = vi.hoisted(() => ({
  tasks: null as unknown as Ref<Task[]>,
  olderDays: null as unknown as Ref<Record<string, Task[]>>,
  today: null as unknown as Ref<string>,
  reorderTasks: vi.fn(),
  moveTask: vi.fn(),
  moveTaskToDate: vi.fn(),
  toggleTask: vi.fn(),
}));

vi.mock("../composables/useTasks", () => ({
  useTasks: () => ({
    tasks: mocks.tasks,
    tasksKnown: ref(true),
    olderDays: mocks.olderDays,
    addTask: vi.fn(),
    toggleTask: mocks.toggleTask,
    deleteTask: vi.fn(),
    updateTask: vi.fn(),
    loadTasksForDay: vi.fn().mockResolvedValue({ ok: true }),
    reorderTasks: mocks.reorderTasks,
    moveTask: mocks.moveTask,
    moveTaskToDate: mocks.moveTaskToDate,
  }),
}));
vi.mock("../composables/useTodoLists", () => ({
  useTodoLists: () => ({ todoLists: ref([]) }),
}));
vi.mock("../composables/useToday", () => ({
  useToday: () => ({ today: mocks.today, startClock: () => () => undefined }),
}));
vi.mock("../lib/sync", () => ({ TASK_WINDOW_DAYS: 90 }));

import { SUPPRESS_CLICK_MS } from "../composables/useDragMove";
import TasksSection from "./TasksSection.vue";
import { stubDialog } from "../lib/testing/dialogStub";

const TODAY = "2026-12-07";
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  todoListId: "L",
  name: id,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-01T08:00:00.000Z",
  updatedAt: "2026-12-01T08:00:00.000Z",
  ...patch,
});

/** jsdom kent geen `PointerEvent`; een MouseEvent met `pointerId` volstaat. */
function pointer(type: string, y: number): MouseEvent {
  const event = new MouseEvent(type, {
    clientX: 10,
    clientY: y,
    button: 0,
    bubbles: true,
    cancelable: true,
  });
  Object.defineProperty(event, "pointerId", { value: 1 });
  return event;
}

let wrapper: VueWrapper | undefined;
let restoreDialog: () => void;
/** Het element dat `elementFromPoint` teruggeeft: waar de sleep boven hangt. */
let under: Element | null = null;
const realElementFromPoint = document.elementFromPoint;

beforeEach(() => {
  restoreDialog = stubDialog();
  mocks.today = ref(TODAY);
  mocks.olderDays = ref({});
  mocks.tasks = ref([
    task("d1", { plannedDate: TODAY, position: 0 }),
    task("d2", { plannedDate: TODAY, position: 1 }),
    task("done", {
      plannedDate: TODAY,
      position: 2,
      completedAt: "2026-12-07T09:00:00.000Z",
      completedOn: TODAY,
    }),
    task("u1", { position: 0 }),
    task("rolled", { plannedDate: "2026-12-04", position: 1 }),
  ]);
  mocks.reorderTasks.mockReset();
  mocks.toggleTask.mockReset();
  mocks.moveTask.mockReset().mockReturnValue({ ok: true, id: "x" });
  mocks.moveTaskToDate.mockReset().mockReturnValue({ ok: true, id: "x" });
  document.elementFromPoint = () => under;
  wrapper = mount(TasksSection, {
    props: { active: true, todoListId: "L" },
    attachTo: document.body,
  });
});
afterEach(async () => {
  wrapper?.unmount();
  wrapper = undefined;
  restoreDialog();
  document.elementFromPoint = realElementFromPoint;
  under = null;
  await new Promise((resolve) => setTimeout(resolve, SUPPRESS_CLICK_MS + 10));
});

const w = () => wrapper!;
const row = (id: string) => w().get(`[data-task-id="${id}"]`);
const zone = (name: string) => w().get(`[data-drop-zone="${name}"]`);

/** Pakt het handvat van `id` en sleept tot boven `target`. */
async function dragOver(id: string, target: Element): Promise<void> {
  row(id)
    .get("[data-drag-handle]")
    .element.dispatchEvent(pointer("pointerdown", 0));
  under = target;
  window.dispatchEvent(pointer("pointermove", 100));
  await nextTick();
}
async function drop(): Promise<void> {
  window.dispatchEvent(pointer("pointerup", 100));
  await nextTick();
}

describe("TasksSection — slepen (LST-0043)", () => {
  it("binnen de dag herschikken: één reorderTasks met de nieuwe volgorde", async () => {
    await dragOver("d1", row("done").element);
    expect(row("done").attributes("data-drop")).toBe("after");
    await drop();
    expect(mocks.reorderTasks).toHaveBeenCalledWith(["d2", "done", "d1"]);
    expect(mocks.moveTask).not.toHaveBeenCalled();
  });

  it("de ruimte boven en onder de dag hoort er tijdens een sleep bij (LST-0153)", async () => {
    const strips =
      "relative before:absolute before:inset-x-0 before:bottom-full before:h-4 after:absolute after:inset-x-0 after:top-full after:h-9".split(
        " ",
      );
    const all = expect.arrayContaining(strips);
    // Niet zonder sleep: dan pakken ze een tik op de knoppen ernaast af.
    expect(zone("day").classes()).not.toContain("before:h-4");
    expect(zone("day").classes()).not.toContain("after:h-9");
    await dragOver("d1", row("d2").element);
    expect(zone("day").classes()).toEqual(all);
    expect(zone("unassigned").classes()).not.toContain("after:h-9");
    // Even hoog als de marges die ze vullen.
    expect(w().get("[data-testid=day-header]").classes()).toContain("mb-4");
    expect(zone("unassigned").classes()).toContain("mt-9");
  });

  it("dag → de kop `Niet ingepland`: vooraan, met de lijn boven de eerste taak (LST-0153, d46)", async () => {
    // De rijen staan onder de vinger (die hangt op y = 100).
    const rect = { left: 0, right: 300, top: 200, bottom: 250 } as DOMRect;
    row("u1").element.getBoundingClientRect = () => rect;
    await dragOver("d1", w().get("[data-testid=unassigned-heading]").element);
    expect(row("u1").attributes("data-drop")).toBe("before");
    expect(zone("unassigned").attributes("data-drop-active")).toBeUndefined();
    await drop();
    expect(mocks.moveTask).toHaveBeenCalledWith("d1", null, [
      "d1",
      "u1",
      "rolled",
    ]);
  });

  it("de klik aan het eind van een sleep vinkt de taak eronder niet af (LST-0079)", async () => {
    const name = row("d2").get("[data-testid=task-name]");
    await dragOver("d1", name.element);
    await drop();
    await name.trigger("click");
    expect(mocks.toggleTask).not.toHaveBeenCalled();
    // Alleen die ene klik: een tik daarna werkt weer.
    await name.trigger("click");
    expect(mocks.toggleTask).toHaveBeenCalledWith("d2");
  });

  it("dag → Niet ingepland (achteraan): moveTask met datum null; het blok licht gestippeld op", async () => {
    await dragOver("d1", w().get("[data-testid=unassigned-add]").element);
    expect(zone("unassigned").attributes("data-drop-active")).toBe("true");
    await drop();
    expect(mocks.moveTask).toHaveBeenCalledWith("d1", null, [
      "u1",
      "rolled",
      "d1",
    ]);
    expect(w().get("[data-testid=drag-status]").text()).toBe(
      "Verplaatst naar Niet ingepland",
    );
  });

  it("Niet ingepland → de dag, vóór een rij: een doorgerolde taak krijgt de getoonde datum", async () => {
    await dragOver("rolled", row("d2").element);
    expect(row("d2").attributes("data-drop")).toBe("before");
    await drop();
    expect(mocks.moveTask).toHaveBeenCalledWith("rolled", TODAY, [
      "d1",
      "rolled",
      "d2",
      "done",
    ]);
  });

  it("op de pijl Volgende dag: moveTaskToDate(+1), de view blijft op vandaag, de pijl licht op", async () => {
    vi.useFakeTimers();
    const next = zone("next");
    await dragOver("d1", next.element.querySelector("svg")!);
    expect(next.attributes("data-drop-active")).toBe("true");
    // Boven een pijl is de kopie doorzichtig (de gevulde pijl blijft zichtbaar).
    expect(
      document
        .querySelector("[data-drag-ghost]")
        ?.getAttribute("data-over-arrow"),
    ).toBe("true");
    await drop();
    expect(mocks.moveTaskToDate).toHaveBeenCalledWith("d1", "2026-12-08");
    expect(w().get("[data-testid=period-subtitle]").text()).toBe("07-12");
    expect(next.attributes("data-flash")).toBe("true");
    expect(w().get("[data-testid=drag-status]").text()).toBe(
      "Verplaatst naar dinsdag 08-12",
    );
    vi.advanceTimersByTime(300);
    await nextTick();
    expect(next.attributes("data-flash")).toBeUndefined();
    vi.useRealTimers();
  });

  it("een tweede drop naar dezelfde dag wordt opnieuw gemeld (de melding is leeg zodra een sleep begint)", async () => {
    await dragOver("d1", zone("unassigned").element);
    await drop();
    const status = () => w().get("[data-testid=drag-status]").text();
    expect(status()).toBe("Verplaatst naar Niet ingepland");
    await dragOver("d2", zone("unassigned").element);
    expect(status()).toBe("");
    await drop();
    expect(status()).toBe("Verplaatst naar Niet ingepland");
  });

  it("op de pijl Vorige dag (vanaf morgen): moveTaskToDate(−1)", async () => {
    await w().get("[aria-label='Volgende dag']").trigger("click");
    mocks.tasks.value = [
      ...mocks.tasks.value,
      task("m1", { plannedDate: "2026-12-08", position: 3 }),
    ];
    await nextTick();
    await dragOver("m1", zone("prev").element);
    await drop();
    expect(mocks.moveTaskToDate).toHaveBeenCalledWith("m1", TODAY);
    expect(w().get("[data-testid=period-subtitle]").text()).toBe("08-12");
  });

  it("tijdens een sleep: de pijlen die de taak aannemen zijn doel; gisteren niet (keuze B), de dagkop plakt", async () => {
    await dragOver("d1", row("d2").element);
    expect(w().get("section").attributes("data-dragging")).toBe("true");
    expect(zone("next").attributes("data-drop-target")).toBe("true");
    expect(zone("prev").attributes("data-drop-target")).toBeUndefined();
    expect(zone("unassigned").attributes("data-drop-target")).toBe("true");
    expect(document.querySelector("[data-drag-ghost]")).not.toBeNull();
    await drop();
  });

  it("een afgeronde taak herschikt alleen binnen zijn dag (keuze C)", async () => {
    await dragOver("done", zone("next").element);
    expect(zone("next").attributes("data-drop-target")).toBeUndefined();
    expect(zone("unassigned").attributes("data-drop-target")).toBeUndefined();
    expect(zone("next").attributes("data-drop-active")).toBeUndefined();
    await drop();
    expect(mocks.moveTaskToDate).not.toHaveBeenCalled();
  });

  it("een oudere dag (buiten het venster, alleen in olderDays) biedt geen herschikking aan", async () => {
    const old = "2026-08-01";
    const done = (id: string) =>
      task(id, {
        plannedDate: old,
        completedAt: "2026-08-01T09:00:00.000Z",
        completedOn: old,
      });
    mocks.olderDays.value = { [old]: [done("o1"), done("o2")] };
    for (let i = 0; i < 128; i++) {
      await w().get("[aria-label='Vorige dag']").trigger("click");
    }
    await nextTick();
    expect(w().get("[data-testid=period-subtitle]").text()).toBe("01-08");
    await dragOver("o1", row("o2").element);
    expect(row("o2").attributes("data-drop")).toBeUndefined();
    expect(zone("day").attributes("data-drop-target")).toBeUndefined();
    await drop();
    expect(mocks.reorderTasks).not.toHaveBeenCalled();
  });

  it("een afgebroken sleep (ESC) verandert niets en ruimt op", async () => {
    await dragOver("d1", zone("unassigned").element);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await nextTick();
    expect(w().get("section").attributes("data-dragging")).toBeUndefined();
    expect(document.querySelector("[data-drag-ghost]")).toBeNull();
    await drop();
    expect(mocks.moveTask).not.toHaveBeenCalled();
    expect(mocks.reorderTasks).not.toHaveBeenCalled();
  });

  it("de pijlen zelf (UiIconButton, 44px-klikvlak) zijn de zones en houden hun naam", () => {
    for (const name of ["prev", "next"]) {
      const arrow = zone(name);
      expect(arrow.element.tagName).toBe("BUTTON");
      expect(arrow.attributes("aria-label")).toMatch(/dag$/);
    }
  });
});
