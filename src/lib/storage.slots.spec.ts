import { describe, expect, it } from "vitest";

import type { List, Task, TodoList } from "../types/app";
import { createOutboxEntry } from "./outbox";
import * as storage from "./storage";
import type { StorageBackend } from "./storage";

const USER = "user-a";
const AT = "2026-12-07T09:00:00.000Z";

const list: List = { id: "L1", title: "Huis", createdAt: AT, items: [] };
const todoList: TodoList = {
  id: "T1",
  title: "Werk",
  createdAt: AT,
  updatedAt: AT,
};
const task: Task = {
  id: "A",
  todoListId: "T1",
  name: "Bellen",
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: AT,
  updatedAt: AT,
};
const entry = createOutboxEntry({ type: "list.delete", listId: "L1" });
const meta = { lastSyncedAt: AT, lastError: "fout" };
const noMeta = { lastSyncedAt: null, lastError: null };
const lease = { owner: "x", expiresAt: 1 };

interface Slot {
  name: string;
  key: string;
  value: unknown;
  save: (backend: StorageBackend) => void;
  load: (backend: StorageBackend) => unknown;
  /** Wat je krijgt als er niets bruikbaars staat. */
  fallback: unknown;
  /** Geldige JSON met de verkeerde inhoud. */
  wrong: unknown[];
}

const slots: Slot[] = [
  {
    name: "lijsten",
    key: "lijstjes:data:user-a",
    value: [list],
    save: (b) => storage.saveLists(USER, [list], b),
    load: (b) => storage.loadLists(USER, b),
    fallback: null,
    wrong: [{}, [list, { id: "L2" }]],
  },
  {
    name: "wachtrij",
    key: "lijstjes:queue:user-a",
    value: [entry],
    save: (b) => storage.saveQueue(USER, [entry], b),
    load: (b) => storage.loadQueue(USER, b),
    fallback: [],
    wrong: [{}, [entry, { type: "list.delete" }]],
  },
  {
    name: "taken",
    key: "lijstjes:tasks:user-a",
    value: [task],
    save: (b) => storage.saveTasks(USER, [task], b),
    load: (b) => storage.loadTasks(USER, b),
    fallback: null,
    wrong: [{}, [task, todoList]],
  },
  {
    name: "takenlijsten",
    key: "lijstjes:todo-lists:user-a",
    value: [todoList],
    save: (b) => storage.saveTodoLists(USER, [todoList], b),
    load: (b) => storage.loadTodoLists(USER, b),
    fallback: null,
    wrong: [{}, [todoList, { id: "T2" }]],
  },
  {
    name: "taakwachtrij",
    key: "lijstjes:task-queue:user-a",
    value: [entry],
    save: (b) => storage.saveTaskQueue(USER, [entry], b),
    load: (b) => storage.loadTaskQueue(USER, b),
    fallback: [],
    wrong: [{}, [entry, { type: "task.delete" }]],
  },
  {
    name: "sync-meta",
    key: "lijstjes:sync:user-a",
    value: meta,
    save: (b) => storage.saveSyncMeta(USER, meta, b),
    load: (b) => storage.loadSyncMeta(USER, b),
    fallback: noMeta,
    wrong: [{}, "tekst", { lastSyncedAt: 1, lastError: "fout" }],
  },
  {
    name: "taak-sync-meta",
    key: "lijstjes:task-sync:user-a",
    value: meta,
    save: (b) => storage.saveTaskSyncMeta(USER, meta, b),
    load: (b) => storage.loadTaskSyncMeta(USER, b),
    fallback: noMeta,
    wrong: [{}, "tekst", { lastSyncedAt: 1, lastError: "fout" }],
  },
  {
    name: "weergave van een takenlijst",
    key: "lijstjes:todo-tab:user-a",
    value: "overview",
    save: (b) => storage.saveTodoTab(USER, "overview", b),
    load: (b) => storage.loadTodoTab(USER, b),
    fallback: "day",
    wrong: [{}, "anders"],
  },
  {
    name: "lease",
    key: "lijstjes:flush-lease:user-a",
    value: lease,
    save: (b) => storage.saveFlushLease(USER, lease, b),
    load: (b) => storage.loadFlushLease(USER, b),
    fallback: null,
    wrong: [{}, "tekst", { owner: "x", expiresAt: "1" }],
  },
];

/** Een backend met één opgeslagen tekst, op welke key dan ook. */
const holding = (raw: string | null): StorageBackend => ({
  getItem: () => raw,
  setItem: () => undefined,
  removeItem: () => undefined,
});

describe.each(slots)("opslag van $name", (slot) => {
  it("schrijft één keer, als JSON onder de eigen key", () => {
    const writes: [string, string][] = [];
    slot.save({
      ...holding(null),
      setItem: (key, value) => void writes.push([key, value]),
    });
    expect(writes).toEqual([[slot.key, JSON.stringify(slot.value)]]);
  });

  it("leest alleen de eigen key terug", () => {
    const reads: string[] = [];
    const loaded = slot.load({
      ...holding(null),
      getItem: (key) => {
        reads.push(key);
        return JSON.stringify(slot.value);
      },
    });
    expect(loaded).toEqual(slot.value);
    expect(reads).toEqual([slot.key]);
  });

  it("valt terug bij niets, kapotte JSON of een verkeerde inhoud", () => {
    const broken = [null, "{kapot", "null"];
    const wrong = slot.wrong.map((value) => JSON.stringify(value));
    for (const raw of [...broken, ...wrong])
      expect(slot.load(holding(raw)), String(raw)).toEqual(slot.fallback);
  });
});

/** Een gedeelde lege wachtrij zou na een `push` voor iedereen gevuld zijn. */
const withOwnFallback = slots.filter(
  ({ fallback }) => typeof fallback === "object" && fallback !== null,
);

it.each(withOwnFallback)(
  "$name geeft elke keer een eigen terugvalwaarde",
  ({ load }) => {
    expect(load(holding(null))).not.toBe(load(holding(null)));
  },
);
