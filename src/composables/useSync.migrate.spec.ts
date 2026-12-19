import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/supabase", () => ({
  supabase: { auth: {} },
  isSupabaseConfigured: true,
}));

import { bindSyncUser, useSync } from "./useSync";
import { AUTH_LOG_KEY, readAuthLog } from "../lib/authLog";
import { ID_MIGRATION_FAILED } from "../lib/idMigration";
import { createOutboxEntry } from "../lib/outbox";
import {
  loadQueue,
  loadTasks,
  loadTodoLists,
  saveQueue,
  saveTasks,
  saveTodoLists,
} from "../lib/storage";
import { isUuid } from "../lib/utils";
import type { Task, TodoList } from "../types/app";

/**
 * LST-0054 op de plek waar het gebeurt: `bindSyncUser` repareert de lokale
 * ids vóór er iets uit de opslag wordt gelezen, en een mislukte reparatie
 * breekt het binden niet.
 */

const USER = "5d1c0b8e-3f2a-4c6d-8e9f-0a1b2c3d4e5f";
const BAD_LIST = "1796726846955-qzucqr43";
const BAD_TASK = "1796726847001-abcdefgh";
const T0 = "2026-12-07T09:00:00.000Z";

const todoList: TodoList = {
  id: BAD_LIST,
  title: "Klussen",
  createdAt: T0,
  updatedAt: T0,
};
const task: Task = {
  id: BAD_TASK,
  todoListId: BAD_LIST,
  name: "Afwas",
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: T0,
  updatedAt: T0,
};

function seed(): void {
  saveTodoLists(USER, [todoList]);
  saveTasks(USER, [task]);
  saveQueue(USER, [
    createOutboxEntry({ type: "list.create", listId: BAD_LIST, title: "x" }),
  ]);
}

describe("useSync — bindSyncUser repareert lokale ids (LST-0054)", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    bindSyncUser(null);
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("zet UUIDs in cache en wachtrij vóórdat de status wordt afgeleid", () => {
    seed();

    bindSyncUser(USER);

    const [list] = loadTodoLists(USER)!;
    const [cached] = loadTasks(USER)!;
    expect(isUuid(list!.id)).toBe(true);
    expect(isUuid(cached!.id)).toBe(true);
    expect(cached!.todoListId).toBe(list!.id);
    expect(loadQueue(USER)[0]).toMatchObject({ listId: expect.any(String) });
    expect(isUuid((loadQueue(USER)[0] as { listId: string }).listId)).toBe(
      true,
    );
    // De pill telt de (gerepareerde) wachtrij.
    expect(useSync().queueLength.value).toBe(1);
  });

  it("een volle opslag breekt het binden niet en laat alles ongemoeid", () => {
    seed();
    const before = JSON.stringify({ ...localStorage });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("vol", "QuotaExceededError");
    });

    expect(() => bindSyncUser(USER)).not.toThrow();

    vi.restoreAllMocks();
    expect(JSON.stringify({ ...localStorage })).toBe(before);
    expect(loadTasks(USER)![0]!.id).toBe(BAD_TASK);
    expect(useSync().queueLength.value).toBe(1);
  });

  it("een mislukte reparatie komt in de diagnoselog (LST-0058)", () => {
    seed();
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
      this: Storage,
      key: string,
      value: string,
    ) {
      if (key !== AUTH_LOG_KEY) {
        throw new DOMException("vol", "QuotaExceededError");
      }
      setItem.call(this, key, value);
    });

    bindSyncUser(USER);

    vi.restoreAllMocks();
    expect(readAuthLog().map((entry) => entry.event)).toEqual([
      ID_MIGRATION_FAILED,
    ]);
  });

  it("een geslaagde reparatie logt niets", () => {
    seed();

    bindSyncUser(USER);

    expect(readAuthLog()).toEqual([]);
  });

  it("zonder gebruiker (uitloggen) wordt niets gerepareerd", () => {
    seed();

    bindSyncUser(null);

    expect(loadTasks(USER)![0]!.id).toBe(BAD_TASK);
  });
});
