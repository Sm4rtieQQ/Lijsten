import { describe, expect, it } from "vitest";

import type { Task, TodoList } from "../types/app";
import { createOutboxEntry } from "./outbox";
import {
  clearUserData,
  loadQueue,
  loadSeenVersion,
  loadTaskQueue,
  loadTaskSyncMeta,
  loadTasks,
  loadTasksPartial,
  loadTodoLists,
  queueKey,
  saveQueue,
  saveSeenVersion,
  saveTaskQueue,
  saveTaskSyncMeta,
  saveTasks,
  saveTasksPartial,
  saveTodoLists,
  syncMetaKey,
  taskQueueKey,
  taskSyncMetaKey,
  tasksKey,
  tasksPartialKey,
  todoListsKey,
  whatsNewKey,
  type StorageBackend,
} from "./storage";

function memoryStorage(): StorageBackend & { keys(): string[] } {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
    keys: () => [...store.keys()].sort(),
  };
}

const task: Task = {
  id: "T1",
  todoListId: "L1",
  name: "Tandarts bellen",
  description: null,
  plannedDate: "2026-12-07",
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
};

const todoList: TodoList = {
  id: "L1",
  title: "Werk",
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
};

describe("storage — taken per gebruiker, in eigen keys (LST-0039, §7.1)", () => {
  it("de keys zijn per userId en los van de lijstenkeys", () => {
    expect(tasksKey("u")).toBe("lijstjes:tasks:u");
    expect(tasksPartialKey("u")).toBe("lijstjes:tasks-partial:u");
    expect(taskQueueKey("u")).toBe("lijstjes:task-queue:u");
    expect(taskSyncMetaKey("u")).toBe("lijstjes:task-sync:u");
    expect(new Set([taskQueueKey("u"), queueKey("u")]).size).toBe(2);
    expect(new Set([taskSyncMetaKey("u"), syncMetaKey("u")]).size).toBe(2);
  });

  it("cache en wachtrij van gebruiker A zijn onzichtbaar voor B", () => {
    const mem = memoryStorage();
    saveTasks("A", [task], mem);
    saveTaskQueue("A", [createOutboxEntry({ type: "task.create", task })], mem);

    expect(loadTasks("A", mem)).toEqual([task]);
    expect(loadTasks("B", mem)).toBeNull();
    expect(loadTaskQueue("A", mem)).toHaveLength(1);
    expect(loadTaskQueue("B", mem)).toEqual([]);
  });

  it("taakoperaties komen nooit in de lijstenwachtrij die een oude app leest", () => {
    const mem = memoryStorage();
    saveTaskQueue(
      "A",
      [createOutboxEntry({ type: "task.delete", taskId: "T1" })],
      mem,
    );
    expect(loadQueue("A", mem)).toEqual([]);
    saveQueue(
      "A",
      [createOutboxEntry({ type: "list.delete", listId: "L" })],
      mem,
    );
    expect(loadTaskQueue("A", mem).map((e) => e.type)).toEqual(["task.delete"]);
  });

  it("een kapotte of ongeldige cache leest als null", () => {
    const mem = memoryStorage();
    mem.setItem(tasksKey("A"), "{kapot");
    expect(loadTasks("A", mem)).toBeNull();
    // Afgevinkt zonder datum schendt de pair-check: ongeldig.
    saveTasks("A", [{ ...task, completedAt: "2026-12-07T10:00:00.000Z" }], mem);
    expect(loadTasks("A", mem)).toBeNull();
  });

  it("een taak zonder takenlijst (van vóór LST-0050) maakt de cache ongeldig", () => {
    const mem = memoryStorage();
    const old: Partial<Task> = { ...task };
    delete old.todoListId;
    mem.setItem(tasksKey("A"), JSON.stringify([old]));
    expect(loadTasks("A", mem)).toBeNull();
  });

  it("of de cache onvolledig is staat per gebruiker, en gaat weer weg (LST-0077)", () => {
    const mem = memoryStorage();
    expect(loadTasksPartial("A", mem)).toBe(false);
    saveTasksPartial("A", true, mem);
    expect(loadTasksPartial("A", mem)).toBe(true);
    expect(loadTasksPartial("B", mem)).toBe(false);
    saveTasksPartial("A", false, mem);
    expect(mem.keys()).toEqual([]);
  });

  it("de task-sync-meta staat los van de lijsten-sync-meta", () => {
    const mem = memoryStorage();
    saveTaskSyncMeta("A", { lastSyncedAt: "t", lastError: "x" }, mem);
    expect(loadTaskSyncMeta("A", mem)).toEqual({
      lastSyncedAt: "t",
      lastError: "x",
    });
    expect(mem.getItem(syncMetaKey("A"))).toBeNull();
  });

  it("clearUserData wist ook de taakkeys, alleen van die gebruiker", () => {
    const mem = memoryStorage();
    for (const user of ["A", "B"]) {
      saveTasks(user, [task], mem);
      saveTasksPartial(user, true, mem);
      saveTodoLists(user, [todoList], mem);
      saveTaskQueue(
        user,
        [createOutboxEntry({ type: "task.delete", taskId: "T" })],
        mem,
      );
      saveTaskSyncMeta(user, { lastSyncedAt: null, lastError: null }, mem);
    }

    clearUserData("A", mem);

    expect(mem.keys().filter((key) => key.endsWith(":A"))).toEqual([]);
    expect(mem.keys()).toEqual([
      "lijstjes:task-queue:B",
      "lijstjes:task-sync:B",
      "lijstjes:tasks-partial:B",
      "lijstjes:tasks:B",
      "lijstjes:todo-lists:B",
    ]);
  });
});

describe("storage — takenlijsten per gebruiker (LST-0050, §7.1)", () => {
  it("de key is per userId en los van de lijsten- en takenkeys", () => {
    expect(todoListsKey("u")).toBe("lijstjes:todo-lists:u");
  });

  it("de cache van gebruiker A is onzichtbaar voor B", () => {
    const mem = memoryStorage();
    saveTodoLists("A", [todoList], mem);
    expect(loadTodoLists("A", mem)).toEqual([todoList]);
    expect(loadTodoLists("B", mem)).toBeNull();
  });

  it("een kapotte of ongeldige cache leest als null", () => {
    const mem = memoryStorage();
    mem.setItem(todoListsKey("A"), "{kapot");
    expect(loadTodoLists("A", mem)).toBeNull();
    mem.setItem(todoListsKey("A"), JSON.stringify([{ id: "L1" }]));
    expect(loadTodoLists("A", mem)).toBeNull();
  });

  it("takenlijst-operaties staan in de taakwachtrij, nooit in de lijstenwachtrij", () => {
    const mem = memoryStorage();
    saveTaskQueue(
      "A",
      [createOutboxEntry({ type: "todo_list.create", todoList })],
      mem,
    );
    expect(loadQueue("A", mem)).toEqual([]);
    expect(loadTaskQueue("A", mem).map((e) => e.type)).toEqual([
      "todo_list.create",
    ]);
  });
});

describe("storage — laatst geziene versie (LST-0082, §7.1)", () => {
  it("staat per gebruiker in een eigen key en gaat mee met clearUserData", () => {
    const mem = memoryStorage();
    expect(whatsNewKey("u")).toBe("lijstjes:whats-new:u");
    expect(loadSeenVersion("A", mem)).toBeNull();
    saveSeenVersion("A", "1.7.0", mem);
    saveSeenVersion("B", "1.8.0", mem);

    clearUserData("A", mem);

    expect(loadSeenVersion("A", mem)).toBeNull();
    expect(loadSeenVersion("B", mem)).toBe("1.8.0");
  });
});
