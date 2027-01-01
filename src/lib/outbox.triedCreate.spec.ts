import { describe, expect, it } from "vitest";

import { createListItem } from "../types/app";
import { SENDING, type OutboxEntry, type QueueKind } from "../types/sync";
import { compactOutbox, createOutboxEntry } from "./outbox";
import { saveQueue, saveTaskQueue, type StorageBackend } from "./storage";
import { flushOutbox } from "./sync";
import { fakeSupabase } from "./testing/fakeSupabase";

/** Een delete achter een al geprobeerde create (LST-0106, LST-0129). */
const FAILED = { attempts: 1, lastError: "fout" };
const PARKED = { ...FAILED, rejections: 3, parkedAt: "2026-12-31T00:00:00Z" };
const TRIED = { onderweg: SENDING, mislukt: FAILED, geparkeerd: PARKED };
const STATES = { ongeprobeerd: {}, ...TRIED };

const item = createListItem({ listId: "L", text: "x", position: 0 });
const task = {
  id: "T",
  todoListId: "A",
  name: "T",
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-31T00:00:00Z",
  updatedAt: "2026-12-31T00:00:00Z",
};
const KINDS = {
  item: {
    create: createOutboxEntry({ type: "item.create", item }),
    update: createOutboxEntry({ type: "item.update", item }),
    remove: createOutboxEntry({
      type: "item.delete",
      itemId: item.id,
      listId: "L",
    }),
  },
  task: {
    create: createOutboxEntry({ type: "task.create", task }),
    update: createOutboxEntry({ type: "task.update", task }),
    remove: createOutboxEntry({ type: "task.delete", taskId: "T" }),
  },
};
const as = (entry: OutboxEntry, state: object) =>
  ({ ...entry, ...state }) as OutboxEntry;

describe.each(Object.entries(KINDS))("%s", (kind, ops) => {
  const { create, update, remove } = ops;

  describe.each(Object.entries(TRIED))("create %s", (_name, tried) => {
    it.each(Object.entries(STATES))(
      "met een update (%s) ertussen: alleen de delete blijft",
      (_state, state) => {
        const queue = [as(create, tried), as(update, state), remove];
        expect(compactOutbox(queue)).toEqual([remove]);
      },
    );

    it("een nieuwe create met hetzelfde id blijft, ná de delete", () => {
      const again = { ...create, opId: "opnieuw" };
      expect(compactOutbox([as(create, tried), remove, again])).toEqual([
        remove,
        again,
      ]);
    });
  });

  it("een nooit geprobeerde create gaat samen met de delete weg", () => {
    expect(compactOutbox([create, update, remove])).toEqual([]);
  });

  it("zonder create: alleen een geweigerde update van een taak vervalt (LST-0114)", () => {
    const parked = as(update, PARKED);
    expect(compactOutbox([parked, remove])).toEqual(
      kind === "task" ? [remove] : [parked, remove],
    );
    const failed = as(update, FAILED);
    expect(compactOutbox([failed, remove])).toEqual([failed, remove]);
  });
});

describe("wat op de vervallen create wachtte, gaat ook weg", () => {
  const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const own = { ...item, id: uuid(1), listId: uuid(2) };
  const ownTask = { ...task, id: uuid(3), todoListId: uuid(4) };
  const QUEUES: Record<QueueKind, [OutboxEntry, ...OutboxEntry[]]> = {
    lists: [
      createOutboxEntry({ type: "item.create", item: own }),
      createOutboxEntry({
        type: "item.reorder",
        listId: uuid(2),
        itemIds: [uuid(1), uuid(5)],
      }),
      createOutboxEntry({
        type: "item.delete",
        itemId: uuid(1),
        listId: uuid(2),
      }),
    ],
    tasks: [
      createOutboxEntry({ type: "task.create", task: ownTask }),
      createOutboxEntry({
        type: "task.reorder",
        todoListId: uuid(4),
        taskIds: [uuid(3), uuid(5)],
      }),
      createOutboxEntry({
        type: "todo_list.delete",
        todoListId: uuid(6),
        waitForTaskIds: [uuid(3)],
      }),
      createOutboxEntry({ type: "task.delete", taskId: uuid(3) }),
    ],
  };

  it.each(["lists", "tasks"] as const)("wachtrij %s", async (queue) => {
    const store = new Map<string, string>();
    const backend: StorageBackend = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => void store.set(key, value),
      removeItem: (key) => void store.delete(key),
    };
    const [create, ...waiting] = QUEUES[queue];
    const save = queue === "lists" ? saveQueue : saveTaskQueue;
    save(uuid(9), [as(create, PARKED), ...waiting], backend);
    const { client, requests } = fakeSupabase();
    const result = await flushOutbox(uuid(9), client, backend, { queue });
    expect(result).toMatchObject({ ok: true, queue: [] });
    expect(requests).toHaveLength(waiting.length);
  });
});
