import { describe, expect, it } from "vitest";

import {
  saveFlushLease,
  saveLists,
  saveQueue,
  saveSeenVersion,
  saveSyncMeta,
  saveTaskQueue,
  saveTaskSyncMeta,
  saveTasks,
  saveTodoLists,
  saveTodoTab,
  saveView,
  StorageFullError,
  storageWasFull,
  type StorageBackend,
} from "./storage";

const USER = "user-a";

/** Een backend waarvan elke schrijfactie `error` gooit. */
const failing = (error: unknown): StorageBackend => ({
  getItem: () => null,
  setItem: () => {
    throw error;
  },
  removeItem: () => undefined,
});

function caught(action: () => void): unknown {
  try {
    action();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("volle opslag wordt één fout (LST-0071)", () => {
  const meta = { lastSyncedAt: null } as unknown as Parameters<
    typeof saveSyncMeta
  >[1];
  const lease = { owner: "x", expiresAt: 1 } as unknown as Parameters<
    typeof saveFlushLease
  >[1];

  it.each<[string, (backend: StorageBackend) => void]>([
    ["saveLists", (b) => saveLists(USER, [], b)],
    ["saveQueue", (b) => saveQueue(USER, [], b)],
    ["saveTasks", (b) => saveTasks(USER, [], b)],
    ["saveTodoLists", (b) => saveTodoLists(USER, [], b)],
    ["saveTaskQueue", (b) => saveTaskQueue(USER, [], b)],
    ["saveSyncMeta", (b) => saveSyncMeta(USER, meta, b)],
    ["saveTaskSyncMeta", (b) => saveTaskSyncMeta(USER, meta, b)],
    ["saveTodoTab", (b) => saveTodoTab(USER, "overview", b)],
    ["saveSeenVersion", (b) => saveSeenVersion(USER, "1.6.0", b)],
    ["saveFlushLease", (b) => saveFlushLease(USER, lease, b)],
    [
      "saveView (lijst)",
      (b) =>
        saveView(USER, { section: "lists", listId: "A", todoListId: null }, b),
    ],
    [
      "saveView (taken)",
      (b) =>
        saveView(USER, { section: "tasks", listId: null, todoListId: "T" }, b),
    ],
  ])("%s", (_, save) => {
    const quota = new DOMException("vol", "QuotaExceededError");
    const error = caught(() => save(failing(quota)));
    expect(error).toBeInstanceOf(StorageFullError);
    expect((error as StorageFullError).cause).toBe(quota);

    const other = new DOMException("geweigerd", "SecurityError");
    expect(caught(() => save(failing(other)))).toBe(other);
  });

  it("kent ook de naam die Firefox gebruikt", () => {
    const quota = { name: "NS_ERROR_DOM_QUOTA_REACHED" };
    expect(caught(() => saveLists(USER, [], failing(quota)))).toBeInstanceOf(
      StorageFullError,
    );
  });

  it("storageWasFull vangt alleen die fout", () => {
    const other = new Error("kapot");
    expect(storageWasFull(() => undefined)).toBe(false);
    expect(
      storageWasFull(() => {
        throw new StorageFullError(null);
      }),
    ).toBe(true);
    expect(
      caught(() =>
        storageWasFull(() => {
          throw other;
        }),
      ),
    ).toBe(other);
  });
});
