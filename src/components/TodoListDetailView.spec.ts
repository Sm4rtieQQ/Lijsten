import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";

import type { TodoList } from "../types/app";

const mocks = vi.hoisted(() => ({ renameTodoList: vi.fn() }));
vi.mock("../composables/useTodoLists", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../composables/useTodoLists")>();
  return {
    useTodoLists: () => ({ ...real.useTodoLists(), ...mocks }),
  };
});

import TodoListDetailView from "./TodoListDetailView.vue";
import { stubDialog } from "../lib/testing/dialogStub";
import { handleBack } from "../composables/useBackNavigation";
import { useLists } from "../composables/useLists";
import { useTasks } from "../composables/useTasks";
import { refreshToday } from "../composables/useToday";
import { useTodoLists } from "../composables/useTodoLists";

const TODO = useTodoLists();
const L = useLists();
const NOW = "2026-12-07T10:00:00.000Z";
const TITLE = 'input[aria-label="Naam van de takenlijst"]';

function todoList(id: string, title = id): TodoList {
  return { id, title, createdAt: NOW, updatedAt: NOW };
}

describe("TodoListDetailView — de pagina van een takenlijst (LST-0051)", () => {
  let wrapper: VueWrapper | undefined;

  beforeEach(() => {
    TODO.todoLists.value = [todoList("A", "Werk"), todoList("B", "Thuis")];
    TODO.todoListsKnown.value = true;
    mocks.renameTodoList.mockReset().mockReturnValue({ ok: true, id: "A" });
    L.setActiveTodoList("A");
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    L.setActiveSection("lists");
    L.setActiveTodoTab("day");
    TODO.todoLists.value = [];
    TODO.todoListsKnown.value = false;
  });

  it("de titel, dan '< Mijn taken' en de pill, dan de dagweergave van deze lijst", () => {
    wrapper = mount(TodoListDetailView);
    const title = wrapper.get(TITLE);
    expect((title.element as HTMLInputElement).value).toBe("Werk");
    expect(title.attributes("maxlength")).toBe("24");
    expect(title.attributes("data-title-size")).toBe("lg");

    const back = wrapper.get('[data-testid="back-row"] button');
    expect(back.text()).toBe("Mijn taken");

    const section = wrapper.getComponent({ name: "TasksSection" });
    expect(section.props("todoListId")).toBe("A");
    expect(section.props("active")).toBe(true);
    // Geen sectieknop op de lijstpagina.
    expect(wrapper.find('[data-testid="section-toggle"]').exists()).toBe(false);
  });

  it("'< Mijn taken' gaat naar het takenoverzicht", async () => {
    wrapper = mount(TodoListDetailView);
    await wrapper.get('[data-testid="back-row"] button').trigger("click");
    expect(L.activeTodoListId.value).toBeNull();
    expect(L.activeSection.value).toBe("tasks");
  });

  it("hernoemen bij 'change'; leeg zet de oude naam terug", async () => {
    wrapper = mount(TodoListDetailView);
    const title = wrapper.get(TITLE);
    await title.setValue("  Kantoor "); // setValue vuurt ook 'change'

    expect(mocks.renameTodoList).toHaveBeenCalledWith("A", "Kantoor");

    mocks.renameTodoList.mockClear();
    await title.setValue("   ");
    expect(mocks.renameTodoList).not.toHaveBeenCalled();
    expect((title.element as HTMLInputElement).value).toBe("Werk");
  });

  it("de titel volgt een andere takenlijst, en de dag begint weer op vandaag", async () => {
    wrapper = mount(TodoListDetailView);
    await wrapper.get('button[aria-label="Volgende dag"]').trigger("click");
    expect(
      wrapper.get('[data-testid="day-today"]').attributes("aria-hidden"),
    ).toBeUndefined();

    L.setActiveTodoList("B");
    await nextTick();
    expect((wrapper.get(TITLE).element as HTMLInputElement).value).toBe(
      "Thuis",
    );
    expect(
      wrapper.getComponent({ name: "TasksSection" }).props("todoListId"),
    ).toBe("B");
    expect(
      wrapper.get('[data-testid="day-today"]').attributes("aria-hidden"),
    ).toBe("true");
  });

  it("terugknop: eerst de dagweergave (andere dag → vandaag), dan het takenoverzicht (§8.13)", async () => {
    wrapper = mount(TodoListDetailView);
    await wrapper.get('button[aria-label="Volgende dag"]').trigger("click");

    expect(handleBack()).toBe(true); // andere dag → vandaag
    await nextTick();
    expect(L.activeTodoListId.value).toBe("A");
    expect(
      wrapper.get('[data-testid="day-today"]').attributes("aria-hidden"),
    ).toBe("true");

    expect(handleBack()).toBe(true); // lijstpagina → takenoverzicht
    expect(L.activeTodoListId.value).toBeNull();
    expect(L.activeSection.value).toBe("tasks");

    expect(handleBack()).toBe(false); // niet meer zichtbaar: niets te doen
  });

  it("zolang de takenlijsten niet bekend zijn: 'Takenlijst ophalen…'", () => {
    TODO.todoLists.value = [];
    TODO.todoListsKnown.value = false;
    L.setActiveTodoList("X");
    wrapper = mount(TodoListDetailView);
    expect(wrapper.text()).toContain("Takenlijst ophalen…");
    expect(wrapper.find('[data-testid="open-count"]').exists()).toBe(false);
    expect(wrapper.find(TITLE).exists()).toBe(false);
    expect(wrapper.findComponent({ name: "TasksSection" }).exists()).toBe(
      false,
    );
  });

  it("een taak op de pagina opent het taakdetail; de terugknop sluit eerst dat (LST-0042)", async () => {
    const restore = stubDialog();
    const { tasks } = useTasks();
    tasks.value = [
      {
        id: "t1",
        todoListId: "A",
        name: "Offerte nalopen",
        description: null,
        plannedDate: null,
        position: 0,
        completedAt: null,
        completedOn: null,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ];
    try {
      wrapper = mount(TodoListDetailView, { attachTo: document.body });
      await wrapper
        .get("[data-task-id=t1] [data-testid=task-edit]")
        .trigger("click");
      expect(wrapper.get("dialog").attributes("open")).toBeDefined();
      expect(
        wrapper.get<HTMLInputElement>("[data-testid=detail-name]").element
          .value,
      ).toBe("Offerte nalopen");

      expect(handleBack()).toBe(true); // eerst de dialoog
      await nextTick();
      expect(wrapper.find("dialog").exists()).toBe(false);
      expect(L.activeTodoListId.value).toBe("A");
    } finally {
      tasks.value = [];
      restore();
    }
  });

  it("het aantal open taken boven de pill: de drie teksten, live (LST-0074)", async () => {
    const { tasks, tasksKnown } = useTasks();
    const task = (id: string, todoListId = "A") => ({
      id,
      todoListId,
      name: id,
      description: null,
      plannedDate: null,
      position: 0,
      completedAt: null,
      completedOn: null,
      createdAt: NOW,
      updatedAt: NOW,
    });
    try {
      wrapper = mount(TodoListDetailView);
      const count = () => wrapper!.get('[data-testid="open-count"]').text();
      expect(count()).toBe("Taken ophalen…"); // nog nooit opgehaald (LST-0077)
      tasks.value = [task("t1")]; // hier toegevoegd: nog geen aantal
      await nextTick();
      expect(count()).toBe("Taken ophalen…");
      tasks.value = [];
      tasksKnown.value = true;
      await nextTick();
      expect(count()).toBe("Geen open taken");

      tasks.value = [task("t1"), task("t2", "B")]; // toevoegen of sync
      await nextTick();
      expect(count()).toBe("1 open taak");

      tasks.value = [...tasks.value, task("t3")];
      await nextTick();
      expect(count()).toBe("2 open taken");

      tasks.value[0]!.completedAt = NOW; // afvinken
      await nextTick();
      expect(count()).toBe("1 open taak");

      tasks.value[2]!.todoListId = "B"; // verhuizen
      await nextTick();
      expect(count()).toBe("Geen open taken");

      L.setActiveTodoList("B");
      await nextTick();
      expect(count()).toBe("2 open taken");

      tasks.value = tasks.value.filter((t) => t.id !== "t2"); // verwijderen
      await nextTick();
      expect(count()).toBe("1 open taak");
    } finally {
      tasks.value = [];
      tasksKnown.value = false;
    }
  });
});

describe("TodoListDetailView — Overzicht | Per dag (LST-0088)", () => {
  const TODAY = "2026-12-30"; // woensdag
  const { tasks, tasksKnown } = useTasks();
  let wrapper: VueWrapper;
  let restoreDialog: () => void;

  const task = (id: string, plannedDate: string | null) => ({
    id,
    todoListId: "A",
    name: `Taak ${id}`,
    description: null,
    plannedDate,
    position: 0,
    completedAt: null,
    completedOn: null,
    createdAt: NOW,
    updatedAt: NOW,
  });
  const option = (value: string) =>
    wrapper.get(`[data-testid="todo-tab"] [data-value="${value}"]`);
  const calendar = () => wrapper.getComponent({ name: "TaskCalendar" });
  const daily = () => wrapper.getComponent({ name: "TasksSection" });
  /** Welke weergave er staat, zoals `v-show` en `active` het zeggen. */
  const shown = () => ({
    overview: [calendar().isVisible(), calendar().props("active")],
    day: [daily().isVisible(), daily().props("active")],
  });
  const ON = [true, true];
  const OFF = [false, false];
  const pickDay = (date: string) =>
    calendar().get(`[data-date="${date}"]`).trigger("click");
  const openDay = () =>
    calendar().get('[data-testid="calendar-open-day"]').trigger("click");
  const dayLabel = () =>
    daily().get('[data-testid="day-label"]').attributes("aria-label");
  const pressed = () =>
    calendar().find('[data-date][aria-pressed="true"]').attributes("data-date");

  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date(`${TODAY}T12:00:00`),
      toFake: ["Date"],
    });
    refreshToday();
    restoreDialog = stubDialog();
    TODO.todoLists.value = [todoList("A", "Werk"), todoList("B", "Thuis")];
    TODO.todoListsKnown.value = true;
    tasks.value = [task("nu", TODAY), task("los", null)];
    tasksKnown.value = true;
    L.setActiveTodoList("A");
    wrapper = mount(TodoListDetailView, { attachTo: document.body });
  });
  afterEach(() => {
    wrapper.unmount();
    L.setActiveSection("lists");
    L.setActiveTodoTab("day");
    tasks.value = [];
    tasksKnown.value = false;
    TODO.todoLists.value = [];
    TODO.todoListsKnown.value = false;
    restoreDialog();
    vi.useRealTimers();
    refreshToday();
  });

  it("de keuze staat onder de terugrij en begint op Per dag", () => {
    const group = wrapper.get('[data-testid="todo-tab"]');
    expect(group.attributes("role")).toBe("radiogroup");
    expect(group.attributes("aria-label")).toBe("Weergave van de takenlijst");
    expect(group.findAll('[role="radio"]').map((r) => r.text())).toEqual([
      "Overzicht",
      "Per dag",
    ]);
    expect(
      wrapper.get('[data-testid="back-row"]').element.nextElementSibling,
    ).toBe(group.element);
    expect(option("day").attributes("aria-checked")).toBe("true");
    expect(shown()).toEqual({ overview: OFF, day: ON });
  });

  it("wisselen toont de andere weergave en onthoudt die voor elke lijst", async () => {
    await option("overview").trigger("click");
    expect(option("overview").attributes("aria-checked")).toBe("true");
    expect(shown()).toEqual({ overview: ON, day: OFF });
    expect(L.activeTodoTab.value).toBe("overview");

    L.setActiveTodoList("B");
    await nextTick();
    expect(shown()).toEqual({ overview: ON, day: OFF });
    expect(calendar().props("todoListId")).toBe("B");

    await option("day").trigger("click");
    expect(shown()).toEqual({ overview: OFF, day: ON });
  });

  it("het aantal open taken en de terugrij blijven staan", async () => {
    const row = wrapper.get('[data-testid="back-row"]').html();
    expect(row).toContain("2 open taken");
    await option("overview").trigger("click");
    expect(wrapper.get('[data-testid="back-row"]').html()).toBe(row);
  });

  it("wat er op de ene weergave openstond, vervalt bij wisselen", async () => {
    await daily().get('[data-testid="unassigned-add"] button').trigger("click");
    expect(daily().find('[data-testid="unassigned-add"] input').exists()).toBe(
      true,
    );
    await option("overview").trigger("click");
    expect(daily().find('[data-testid="unassigned-add"] input').exists()).toBe(
      false,
    );

    await calendar().get('[data-testid="task-delete"]').trigger("click");
    await option("day").trigger("click");
    await option("overview").trigger("click");
    expect(handleBack()).toBe(true); // niets gewapend: meteen de lijst uit
    expect(L.activeTodoListId.value).toBeNull();
  });

  it.each([
    ["een dag die geweest is", "2026-12-28", "maandag 28-12"],
    ["vandaag", TODAY, "woensdag 30-12"],
    ["een dag volgend jaar", "2027-01-31", "zondag 31-01-2027"],
  ])("Open deze dag opent Per dag op %s", async (_, date, label) => {
    await option("overview").trigger("click");
    await pickDay(date);
    await openDay();
    await nextTick();
    expect(shown()).toEqual({ overview: OFF, day: ON });
    expect(dayLabel()).toBe(label);
    // De knop is weg: de focus gaat naar de dagkop, niet naar <body>.
    expect(document.activeElement).toBe(
      daily().get('[data-testid="day-label"]').element,
    );
  });

  it("Open deze dag werkt ook ver vooruit, en telt als laatst gebruikt", async () => {
    await option("overview").trigger("click");
    for (let i = 0; i < 12; i += 1) {
      await calendar()
        .get('button[aria-label="Vijf weken later"]')
        .trigger("click");
    }
    const date = calendar().get("[data-date]").attributes("data-date")!;
    expect(date > "2028").toBe(true);
    await pickDay(date);
    await openDay();
    expect(dayLabel()).toContain("2028");
    expect(L.activeTodoTab.value).toBe("day");
  });

  it("terugknop op het Overzicht: bevestiging, dan deze week met vandaag, dan de lijst uit", async () => {
    await option("overview").trigger("click");
    await pickDay("2027-01-05");
    await pickDay(TODAY);
    await calendar()
      .get('button[aria-label="Vijf weken later"]')
      .trigger("click");
    await calendar().get('[data-testid="task-delete"]').trigger("click");

    expect(handleBack()).toBe(true); // de bevestiging
    await nextTick();
    expect(calendar().find(`[data-date="${TODAY}"]`).exists()).toBe(false);
    expect(handleBack()).toBe(true); // deze week, vandaag gekozen
    await nextTick();
    expect(pressed()).toBe(TODAY);
    expect(L.activeTodoListId.value).toBe("A");
    expect(handleBack()).toBe(true);
    expect(L.activeTodoListId.value).toBeNull();
    expect(L.activeTodoTab.value).toBe("overview");
  });

  it("de terugknop vraagt alleen de getoonde weergave", async () => {
    await daily().get('button[aria-label="Volgende dag"]').trigger("click");
    await option("overview").trigger("click");
    expect(handleBack()).toBe(true); // Overzicht staat al op vandaag
    expect(L.activeTodoListId.value).toBeNull();
  });

  it("een andere takenlijst begint in beide weergaven op vandaag", async () => {
    await daily().get('button[aria-label="Volgende dag"]').trigger("click");
    await option("overview").trigger("click");
    await pickDay("2027-01-05");
    L.setActiveTodoList("B");
    await nextTick();
    expect(pressed()).toBe(TODAY);
    expect(dayLabel()).toBe("woensdag 30-12");
  });
});
