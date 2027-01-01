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
        .get("[data-task-id=t1] [data-testid=task-name]")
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
    const { tasks } = useTasks();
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
    }
  });
});
