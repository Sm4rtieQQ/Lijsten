import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";

/**
 * Verhuizen naar een andere takenlijst via het taakdetail (LST-0042), met de
 * echte `useTasks`/`useTodoLists`: de taak verdwijnt meteen uit de getoonde
 * lijst, staat in de doellijst, en er gaat één `task.update` de wachtrij in.
 */
const mocks = vi.hoisted(() => ({
  listeners: [] as Array<(userId: string | null) => void>,
  syncUser: null as string | null,
}));

vi.mock("../lib/supabase", () => ({
  supabase: null,
  isSupabaseConfigured: false,
}));
vi.mock("../composables/useSync", () => ({
  markDirty: vi.fn(),
  registerPuller: vi.fn(),
  getSyncUser: () => mocks.syncUser,
  onSyncUserChange: (listener: (userId: string | null) => void) => {
    mocks.listeners.push(listener);
    return () => undefined;
  },
}));

import { loadTaskQueue } from "../lib/storage";
import { localDateString } from "../lib/localDate";
import { useTasks } from "../composables/useTasks";
import { useTodoLists } from "../composables/useTodoLists";
import TasksSection from "./TasksSection.vue";
import { stubDialog } from "../lib/testing/dialogStub";

const USER = "user-a";
const TODAY = localDateString();

let wrapper: VueWrapper | undefined;
let restore: () => void;

function mountList(todoListId: string): VueWrapper {
  wrapper?.unmount();
  wrapper = mount(TasksSection, {
    props: { active: true, todoListId },
    attachTo: document.body,
  });
  return wrapper;
}
const ids = (w: VueWrapper, block: "day-list" | "unassigned-list") =>
  w
    .findAll(`[data-testid=${block}] [data-task-id]`)
    .map((r) => r.attributes("data-task-id"));

let listA = "";
let listB = "";
let taskId = "";

beforeEach(() => {
  restore = stubDialog();
  localStorage.clear();
  mocks.syncUser = USER;
  for (const listener of mocks.listeners) listener(USER);
  const lists = useTodoLists();
  const first = lists.createTodoList("Taken");
  const second = lists.createTodoList("Werk");
  if (!first.ok || !second.ok) throw new Error("lijst");
  listA = first.id;
  listB = second.id;
  const { addTask } = useTasks();
  const added = addTask({
    todoListId: listA,
    name: "Verhuis mij",
    plannedDate: TODAY,
  });
  if (!added.ok) throw new Error("taak");
  taskId = added.id;
  addTask({ todoListId: listB, name: "Al in Werk", plannedDate: TODAY });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  restore();
  mocks.syncUser = null;
  for (const listener of mocks.listeners) listener(null);
});

describe("taakdetail — verhuizen naar een andere lijst", () => {
  it("de taak verdwijnt meteen uit de lijst en staat achteraan in de doellijst, met zijn datum", async () => {
    const w = mountList(listA);
    expect(ids(w, "day-list")).toEqual([taskId]);

    await w
      .get(`[data-task-id="${taskId}"] [data-testid=task-name]`)
      .trigger("click");
    await w.get("[data-testid=detail-list]").setValue(listB);
    await w.get("dialog form").trigger("submit");
    await nextTick();

    expect(w.find("dialog").exists()).toBe(false);
    expect(ids(w, "day-list")).toEqual([]);
    expect(ids(w, "unassigned-list")).toEqual([]);

    const target = mountList(listB);
    const shown = ids(target, "day-list");
    expect(shown).toHaveLength(2);
    expect(shown.at(-1)).toBe(taskId);
    const moved = useTasks().tasks.value.find((t) => t.id === taskId)!;
    expect(moved.todoListId).toBe(listB);
    expect(moved.plannedDate).toBe(TODAY);
  });

  it("zonder datum landt hij achteraan Niet ingepland van de doellijst", async () => {
    const { addTask } = useTasks();
    addTask({ todoListId: listB, name: "Losse in Werk" });
    const loose = addTask({ todoListId: listA, name: "Losse in Taken" });
    if (!loose.ok) throw new Error("taak");

    const w = mountList(listA);
    await w
      .get(`[data-task-id="${loose.id}"] [data-testid=task-name]`)
      .trigger("click");
    await w.get("[data-testid=detail-list]").setValue(listB);
    await w.get("dialog form").trigger("submit");
    await nextTick();

    expect(ids(w, "unassigned-list")).toEqual([]);
    const target = mountList(listB);
    expect(ids(target, "unassigned-list").at(-1)).toBe(loose.id);
  });

  it("is één task.update in de wachtrij", async () => {
    const before = loadTaskQueue(USER).length;
    const w = mountList(listA);
    await w
      .get(`[data-task-id="${taskId}"] [data-testid=task-name]`)
      .trigger("click");
    await w.get("[data-testid=detail-list]").setValue(listB);
    await w.get("dialog form").trigger("submit");

    const added = loadTaskQueue(USER).slice(before);
    expect(added.map((e) => e.type)).toEqual(["task.update"]);
    const entry = added[0]!;
    if (entry.type !== "task.update") throw new Error("type");
    expect(entry.task.todoListId).toBe(listB);
    expect(entry.task.plannedDate).toBe(TODAY);
  });
});
