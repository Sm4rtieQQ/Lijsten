import { describe, expect, it } from "vitest";

import type { OutboxOpPayload, QueueKind } from "../types/sync";
import { createOutboxEntry } from "./outbox";
import {
  clearUserData,
  queueKey,
  saveQueue,
  saveTaskQueue,
  syncMetaKey,
  taskQueueKey,
  taskSyncMetaKey,
  type StorageBackend,
} from "./storage";
import { flushOutbox } from "./sync";
import { fakeSupabase, type PgError } from "./testing/fakeSupabase";

/**
 * S2 (LST-0058): wordt de opslag van de gebruiker gewist terwijl een flush
 * loopt (uitloggen, een ander tabblad), dan maakt de flush de wachtrij- en
 * sync-meta-keys niet opnieuw aan. Anders blijft er na `clearUserData` een
 * key van de vorige gebruiker staan.
 */

const USER = "00000000-0000-4000-8000-0000000000c1";
const LIST = "00000000-0000-4000-8000-0000000000c2";
const TODO = "00000000-0000-4000-8000-0000000000c3";
const T0 = "2026-12-07T09:00:00.000Z";

function memoryStorage(): StorageBackend & { keys(): string[] } {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
    keys: () => [...store.keys()],
  };
}

const CASES: Array<{
  kind: QueueKind;
  op: OutboxOpPayload;
  keys: [queue: string, meta: string];
}> = [
  {
    kind: "lists",
    op: { type: "list.create", listId: LIST, title: "Boodschappen" },
    keys: [queueKey(USER), syncMetaKey(USER)],
  },
  {
    kind: "tasks",
    op: {
      type: "todo_list.create",
      todoList: { id: TODO, title: "Klussen", createdAt: T0, updatedAt: T0 },
    },
    keys: [taskQueueKey(USER), taskSyncMetaKey(USER)],
  },
];

describe("flushOutbox — opslag gewist tijdens de flush (LST-0058)", () => {
  it.each(
    CASES.flatMap((c) => [
      { ...c, outcome: "gelukt", patch: {}, error: null },
      // Een geparkeerde die alsnog lukt, gaat meteen uit de opslag (LST-0070).
      { ...c, outcome: "alsnog gelukt", patch: { parkedAt: T0 }, error: null },
      {
        ...c,
        outcome: "geweigerd",
        patch: {},
        error: { code: "42501", message: "permission denied" } as PgError,
      },
    ]),
  )(
    "$kind, request $outcome: geen wachtrij- of meta-key terug",
    async ({ kind, op, keys, patch, error }) => {
      const mem = memoryStorage();
      const save = kind === "lists" ? saveQueue : saveTaskQueue;
      save(USER, [{ ...createOutboxEntry(op), ...patch }], mem);
      const server = fakeSupabase({
        errorFor: () => {
          clearUserData(USER, mem); // uitloggen terwijl het request loopt
          return error;
        },
      });

      const result = await flushOutbox(USER, server.client, mem, {
        queue: kind,
        retryParked: true,
      });

      expect(result.cleared).toBe(true);
      expect(server.requests).toHaveLength(1);
      for (const key of keys) expect(mem.keys()).not.toContain(key);
      expect(mem.keys()).toEqual([]);
    },
  );

  it.each(CASES)(
    "$kind: wat nog moest, gaat niet meer weg (LST-0109)",
    async ({ kind, op, keys }) => {
      const mem = memoryStorage();
      const save = kind === "lists" ? saveQueue : saveTaskQueue;
      const next: OutboxOpPayload =
        kind === "lists"
          ? { type: "list.update", listId: TODO, title: "Later" }
          : { type: "todo_list.delete", todoListId: LIST };
      save(USER, [createOutboxEntry(op), createOutboxEntry(next)], mem);
      const server = fakeSupabase({
        errorFor: () => {
          clearUserData(USER, mem);
          return null;
        },
      });

      const result = await flushOutbox(USER, server.client, mem, {
        queue: kind,
      });

      expect(server.requests).toHaveLength(1);
      expect(result).toMatchObject({ cleared: true, syncedCount: 1 });
      for (const key of keys) expect(mem.keys()).not.toContain(key);
      expect(mem.keys()).toEqual([]);
    },
  );
});
