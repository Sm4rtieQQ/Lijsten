import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";

import type { Task, TodoList } from "../types/app";

const mocks = vi.hoisted(() => ({
  createTodoList: vi.fn(),
  deleteTodoList: vi.fn(),
  reorderTodoLists: vi.fn(),
}));
vi.mock("../composables/useTodoLists", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../composables/useTodoLists")>();
  return {
    useTodoLists: () => ({ ...real.useTodoLists(), ...mocks }),
  };
});

import TodoListsOverview from "./TodoListsOverview.vue";
import { stubDialog } from "../lib/testing/dialogStub";
import { bindSyncUser } from "../composables/useSync";
import { useLists } from "../composables/useLists";
import { useTasks } from "../composables/useTasks";
import { useTodoLists } from "../composables/useTodoLists";
import { saveTasks, saveTasksPartial, saveTodoLists } from "../lib/storage";

const TODO = useTodoLists();
const L = useLists();
const { tasks, tasksKnown } = useTasks();
const NOW = "2026-12-07T10:00:00.000Z";

function todoList(id: string, title = id): TodoList {
  return { id, title, createdAt: NOW, updatedAt: NOW };
}
function task(id: string, todoListId: string, done = false): Task {
  return {
    id,
    todoListId,
    name: id,
    description: null,
    plannedDate: null,
    position: 0,
    completedAt: done ? NOW : null,
    completedOn: done ? "2026-12-07" : null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe("TodoListsOverview — het takenoverzicht (LST-0051)", () => {
  let wrapper: VueWrapper | undefined;
  let restore: () => void;

  beforeEach(() => {
    restore = stubDialog();
    TODO.todoListsKnown.value = true;
    tasksKnown.value = true;
    for (const mock of Object.values(mocks)) mock.mockReset();
  });
  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    restore();
    TODO.todoLists.value = [];
    TODO.todoListsKnown.value = false;
    tasks.value = [];
    tasksKnown.value = false;
    L.setActiveSection("lists");
  });

  function cards() {
    return wrapper!.findAll("article[data-drag-id]");
  }

  it("een kaart per takenlijst, in volgorde, met het aantal open taken", () => {
    TODO.todoLists.value = [todoList("A", "Werk"), todoList("B", "Thuis")];
    tasks.value = [
      task("1", "A"),
      task("2", "A"),
      task("3", "A", true),
      task("4", "B", true),
    ];
    wrapper = mount(TodoListsOverview);
    expect(cards().map((c) => c.attributes("data-drag-id"))).toEqual([
      "A",
      "B",
    ]);
    expect(cards()[0]!.text()).toContain("2 open taken");
    expect(cards()[1]!.text()).toContain("Geen open taken");
  });

  it("een kaart openen opent de takenlijst", async () => {
    TODO.todoLists.value = [todoList("A", "Werk")];
    wrapper = mount(TodoListsOverview);
    await cards()[0]!.trigger("click");
    expect(L.activeSection.value).toBe("tasks");
    expect(L.activeTodoListId.value).toBe("A");
  });

  it("leeg en bekend: dezelfde lege staat als Lijstjes, die de dialoog opent", async () => {
    wrapper = mount(TodoListsOverview, { attachTo: document.body });
    expect(wrapper.get("h2").text()).toBe("Nog geen takenlijsten");
    await wrapper.get("button").trigger("click");
    await nextTick();
    const dialog = wrapper.get("dialog");
    expect(dialog.attributes("open")).toBeDefined();
    expect(dialog.text()).toContain("NIEUWE TAKENLIJST");
    expect(dialog.text()).toContain("Hoe heet de takenlijst?");
    expect(dialog.get("input").attributes("placeholder")).toBe(
      "Bijvoorbeeld: Werk",
    );
  });

  it("leeg apparaat vóór de eerste sync: geen lege staat, wel 'Takenlijsten ophalen…'", () => {
    TODO.todoListsKnown.value = false;
    wrapper = mount(TodoListsOverview);
    expect(wrapper.text()).not.toContain("Nog geen takenlijsten");
    expect(wrapper.get('[data-testid="todo-lists-loading"]').text()).toBe(
      "Takenlijsten ophalen…",
    );
  });

  it("taken nog nooit opgehaald: de kaart zegt niet dat er geen open taken zijn (LST-0077)", () => {
    TODO.todoLists.value = [todoList("A", "Werk")];
    tasksKnown.value = false;
    wrapper = mount(TodoListsOverview);
    expect(cards()[0]!.text()).not.toContain("Geen open taken");
    expect(cards()[0]!.text()).toContain("Taken ophalen…");
  });

  it("een eigen taak van vóór de eerste keer ophalen geeft nog geen aantal; daarna wel (LST-0077)", async () => {
    TODO.todoLists.value = [todoList("A", "Werk")];
    tasksKnown.value = false;
    tasks.value = [task("1", "A")];
    wrapper = mount(TodoListsOverview);
    expect(cards()[0]!.text()).toContain("Taken ophalen…");
    expect(cards()[0]!.text()).not.toContain("open taak");

    tasksKnown.value = true;
    await nextTick();
    expect(cards()[0]!.text()).toContain("1 open taak");
  });

  it("nieuwe takenlijst: maakt hem (max. 24 tekens) en opent hem", async () => {
    mocks.createTodoList.mockReturnValue({ ok: true, id: "NEW" });
    wrapper = mount(TodoListsOverview, { attachTo: document.body });
    (wrapper.vm as unknown as { openCreate(): void }).openCreate();
    await nextTick();
    const input = wrapper.get('input[aria-label="Naam van de takenlijst"]');
    expect(input.attributes("maxlength")).toBe("24");
    await input.setValue("Werk");
    await wrapper.get("form").trigger("submit");
    expect(mocks.createTodoList).toHaveBeenCalledWith("Werk");
    expect(L.activeTodoListId.value).toBe("NEW");
    expect(wrapper.get("dialog").attributes("open")).toBeUndefined();
  });

  it("een geweigerde naam opent niets", async () => {
    mocks.createTodoList.mockReturnValue({ ok: false, error: null });
    wrapper = mount(TodoListsOverview, { attachTo: document.body });
    (wrapper.vm as unknown as { openCreate(): void }).openCreate();
    await nextTick();
    await wrapper.get("form").trigger("submit");
    expect(L.activeTodoListId.value).toBeNull();
  });

  it("een lege naam toont een fout in de dialoog, die bij typen verdwijnt (LST-0055)", async () => {
    mocks.createTodoList.mockReturnValue({
      ok: false,
      error: "Geef de takenlijst een naam.",
    });
    wrapper = mount(TodoListsOverview, { attachTo: document.body });
    (wrapper.vm as unknown as { openCreate(): void }).openCreate();
    await nextTick();
    const input = wrapper.get('input[aria-label="Naam van de takenlijst"]');
    expect(input.attributes("aria-invalid")).toBeUndefined();
    await wrapper.get("form").trigger("submit");
    await nextTick();
    expect(wrapper.get("dialog").attributes("open")).toBeDefined();
    expect(wrapper.get('[role="alert"]').text()).toBe(
      "Geef de takenlijst een naam.",
    );
    expect(input.attributes("aria-invalid")).toBe("true");
    expect(L.activeTodoListId.value).toBeNull();

    await input.setValue("W");
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(input.attributes("aria-invalid")).toBeUndefined();
  });

  it("verwijderen: de dialoog noemt de open taken; pas de exacte naam verwijdert", async () => {
    TODO.todoLists.value = [todoList("A", "Werk")];
    tasks.value = [task("1", "A"), task("2", "A"), task("3", "A")];
    wrapper = mount(TodoListsOverview, { attachTo: document.body });
    await wrapper
      .get('button[aria-label="Takenlijst Werk verwijderen"]')
      .trigger("click");
    await nextTick();
    expect(L.activeTodoListId.value).toBeNull(); // geen navigatie (§8.2)
    expect(wrapper.get('[data-testid="delete-open-tasks"]').text()).toBe(
      "Verwijdert ook 3 open taken.",
    );
    const confirm = wrapper.get("#confirm-list-input");
    await confirm.setValue("werk");
    await (confirm.element as HTMLInputElement).form!.dispatchEvent(
      new Event("submit"),
    );
    expect(mocks.deleteTodoList).not.toHaveBeenCalled();

    await confirm.setValue("Werk");
    (confirm.element as HTMLInputElement).form!.dispatchEvent(
      new Event("submit"),
    );
    await nextTick();
    expect(mocks.deleteTodoList).toHaveBeenCalledWith("A");
    expect(wrapper.find("#confirm-list-input").exists()).toBe(false);
  });

  async function openDelete(): Promise<void> {
    wrapper = mount(TodoListsOverview, { attachTo: document.body });
    await wrapper
      .get('button[aria-label="Takenlijst Werk verwijderen"]')
      .trigger("click");
    await nextTick();
  }
  const deleteLine = () => wrapper!.find('[data-testid="delete-open-tasks"]');

  it("verwijderen vóór de eerste keer ophalen noemt geen aantal, ook niet met eigen taken (LST-0110)", async () => {
    TODO.todoLists.value = [todoList("A", "Werk")];
    tasksKnown.value = false;
    await openDelete();
    expect(deleteLine().text()).toBe(
      "Verwijdert ook alle taken in deze lijst.",
    );

    tasks.value = [task("1", "A")]; // hier toegevoegd, nog niets opgehaald
    await nextTick();
    expect(deleteLine().text()).toBe(
      "Verwijdert ook alle taken in deze lijst.",
    );

    const confirm = wrapper!.get("#confirm-list-input");
    await confirm.setValue("Werk");
    (confirm.element as HTMLInputElement).form!.dispatchEvent(
      new Event("submit"),
    );
    await nextTick();
    expect(mocks.deleteTodoList).toHaveBeenCalledWith("A");
  });

  it("de taken komen binnen terwijl de dialoog open is: het aantal, of geen regel bij nul (LST-0110)", async () => {
    TODO.todoLists.value = [todoList("A", "Werk")];
    tasksKnown.value = false;
    await openDelete();
    expect(deleteLine().text()).toBe(
      "Verwijdert ook alle taken in deze lijst.",
    );

    tasks.value = [task("1", "A"), task("2", "A"), task("3", "A", true)];
    tasksKnown.value = true;
    await nextTick();
    expect(deleteLine().text()).toBe("Verwijdert ook 2 open taken.");

    tasks.value = [task("3", "A", true)];
    await nextTick();
    expect(deleteLine().exists()).toBe(false);
  });

  it.each([
    ["ooit opgehaald: het aantal", false, "Verwijdert ook 1 open taak."],
    [
      "nog nooit opgehaald: geen aantal",
      true,
      "Verwijdert ook alle taken in deze lijst.",
    ],
  ])(
    "offline gestart met een opgeslagen lijst en taak, %s (LST-0110)",
    async (_, partial, text) => {
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      const user = "user-a";
      const listId = "11111111-1111-4111-8111-111111111111";
      saveTodoLists(user, [todoList(listId, "Werk")]);
      saveTasks(user, [task("22222222-2222-4222-8222-222222222222", listId)]);
      saveTasksPartial(user, partial);
      try {
        bindSyncUser(user); // laadt alleen de opslag, zoals bij het starten
        await openDelete();
        expect(deleteLine().text()).toBe(text);
      } finally {
        bindSyncUser(null);
        localStorage.clear();
      }
    },
  );

  it("slepen herschikt via reorderTodoLists (§8.15)", () => {
    TODO.todoLists.value = [todoList("A"), todoList("B")];
    wrapper = mount(TodoListsOverview, { attachTo: document.body });
    const target = cards()[1]!.element;
    const original = document.elementFromPoint;
    document.elementFromPoint = () => target;
    try {
      const pointer = (type: string, y: number) => {
        const event = new MouseEvent(type, {
          clientX: 10,
          clientY: y,
          button: 0,
          cancelable: true,
          bubbles: true,
        });
        Object.defineProperty(event, "pointerId", { value: 1 });
        return event;
      };
      wrapper
        .findAll("[data-drag-handle]")[0]!
        .element.dispatchEvent(pointer("pointerdown", 10));
      window.dispatchEvent(pointer("pointermove", 200));
      window.dispatchEvent(pointer("pointerup", 200));
    } finally {
      document.elementFromPoint = original;
    }
    expect(mocks.reorderTodoLists).toHaveBeenCalledWith(["B", "A"]);
  });
});
