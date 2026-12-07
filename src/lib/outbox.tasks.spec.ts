import { describe, expect, it } from "vitest";

import type { Task } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import {
  compactOutbox,
  createOutboxEntry,
  nextBatch,
  pruneQueueForList,
  readyEntries,
  blockKeys,
} from "./outbox";

/**
 * De taakoperaties gaan door dezelfde engine als lijsten (LST-0039):
 * samenvoegen, bundelen en wachten achter een geparkeerde operatie.
 */

const entry = (op: OutboxOpPayload): OutboxEntry => createOutboxEntry(op);
const types = (q: OutboxEntry[]): string[] => q.map((e) => e.type);
const failed = (e: OutboxEntry): OutboxEntry => ({
  ...e,
  attempts: 1,
  lastError: "Synchronisatie mislukt. Probeer het opnieuw.",
});

const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  todoListId: "L1",
  name: id,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
  ...patch,
});

describe("compactOutbox — taken (LST-0039)", () => {
  const T = task("T1");

  it("create + updates → één task.create met de eindstand", () => {
    const out = compactOutbox([
      entry({ type: "task.create", task: T }),
      entry({ type: "task.update", task: { ...T, name: "a" } }),
      entry({ type: "task.update", task: { ...T, name: "b" } }),
    ]);
    expect(types(out)).toEqual(["task.create"]);
    expect(out[0]).toMatchObject({ task: { id: "T1", name: "b" } });
  });

  it("meerdere updates van een bestaande taak → alleen de laatste, op de plek van de laatste", () => {
    const out = compactOutbox([
      entry({ type: "task.update", task: { ...T, name: "a" } }),
      entry({ type: "task.create", task: task("T2") }),
      entry({ type: "task.update", task: { ...T, name: "b" } }),
    ]);
    expect(types(out)).toEqual(["task.create", "task.update"]);
    expect(out[1]).toMatchObject({ task: { name: "b" } });
  });

  it("create + delete (nooit verstuurd) → beide weg, met de updates ertussen", () => {
    const out = compactOutbox([
      entry({ type: "task.create", task: T }),
      entry({ type: "task.update", task: { ...T, name: "x" } }),
      entry({ type: "task.delete", taskId: "T1" }),
    ]);
    expect(out).toEqual([]);
  });

  it("delete van een bestaande taak blijft staan; een update ervoor vervalt", () => {
    const out = compactOutbox([
      entry({ type: "task.update", task: T }),
      entry({ type: "task.delete", taskId: "T1" }),
    ]);
    expect(types(out)).toEqual(["task.delete"]);
  });

  it("een gefaalde create blijft ongemoeid; de update erna wordt er niet in gevouwen", () => {
    const create = failed(entry({ type: "task.create", task: T }));
    const out = compactOutbox([
      create,
      entry({ type: "task.update", task: { ...T, name: "b" } }),
    ]);
    expect(types(out)).toEqual(["task.create", "task.update"]);
    expect(out[0]).toBe(create);
  });

  describe("task.reorder — alleen vervangen als de latere alle ids dekt", () => {
    it("een latere reorder met dezelfde of meer ids vervangt de eerdere", () => {
      const out = compactOutbox([
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
        entry({ type: "task.create", task: task("C") }),
        entry({
          type: "task.reorder",
          todoListId: "L1",
          taskIds: ["C", "B", "A"],
        }),
      ]);
      expect(types(out)).toEqual(["task.create", "task.reorder"]);
      expect(out[1]).toMatchObject({ taskIds: ["C", "B", "A"] });
    });

    it("twee reorders van verschillende groepen (een dag en Niet ingepland) blijven allebei", () => {
      const out = compactOutbox([
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["X", "Y"] }),
      ]);
      expect(types(out)).toEqual(["task.reorder", "task.reorder"]);
    });

    it("een overlappende reorder die niet alles dekt vervangt de eerdere niet", () => {
      // B ging van de dag naar Niet ingepland: de eerste reorder zet A nog,
      // de tweede niet. De eerste weggooien zou de volgorde van A kwijtraken.
      const out = compactOutbox([
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["B", "X"] }),
      ]);
      expect(
        out.map((e) => (e.type === "task.reorder" ? e.taskIds : [])),
      ).toEqual([
        ["A", "B"],
        ["B", "X"],
      ]);
    });

    it("een gefaalde reorder wordt nooit vervangen", () => {
      const first = failed(
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A"] }),
      );
      const out = compactOutbox([
        first,
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
      ]);
      expect(out).toHaveLength(2);
      expect(out[0]).toBe(first);
    });
  });
});

describe("nextBatch — taken bundelen (LST-0039)", () => {
  it("opeenvolgende task.create gaan samen; een andere operatie breekt de bundel", () => {
    const batch = nextBatch([
      entry({ type: "task.create", task: task("A") }),
      entry({ type: "task.create", task: task("B") }),
      entry({ type: "task.update", task: task("A") }),
      entry({ type: "task.create", task: task("C") }),
    ]);
    expect(types(batch)).toEqual(["task.create", "task.create"]);
  });

  it("opeenvolgende task.delete gaan samen", () => {
    const batch = nextBatch([
      entry({ type: "task.delete", taskId: "A" }),
      entry({ type: "task.delete", taskId: "B" }),
    ]);
    expect(batch).toHaveLength(2);
  });

  it("task.create en item.create gaan nooit samen in één bundel", () => {
    const batch = nextBatch([
      entry({ type: "task.create", task: task("A") }),
      entry({
        type: "item.create",
        item: {
          id: "I",
          listId: "L",
          text: "x",
          done: false,
          position: 0,
          createdAt: "2026-12-07T09:00:00.000Z",
        },
      }),
    ]);
    expect(batch).toHaveLength(1);
  });

  it("updates en reorders gaan alleen", () => {
    expect(
      nextBatch([
        entry({ type: "task.update", task: task("A") }),
        entry({ type: "task.update", task: task("B") }),
      ]),
    ).toHaveLength(1);
    expect(
      nextBatch([
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A"] }),
        entry({ type: "task.reorder", todoListId: "L1", taskIds: ["B"] }),
      ]),
    ).toHaveLength(1);
  });
});

describe("readyEntries — taken wachten achter een geparkeerde taakoperatie", () => {
  it("latere operaties op dezelfde taak en reorders die haar noemen wachten; andere taken niet", () => {
    const parked = entry({ type: "task.create", task: task("A") });
    const blocked = new Set(blockKeys(parked));
    const later = [
      entry({ type: "task.update", task: task("A", { name: "b" }) }),
      entry({ type: "task.reorder", todoListId: "L1", taskIds: ["A", "B"] }),
      entry({ type: "task.reorder", todoListId: "L1", taskIds: ["C"] }),
      entry({ type: "task.update", task: task("B") }),
    ];
    const ready = readyEntries(later, blocked);
    // De reorder van C wacht ook: achter een wachtende reorder van taken.
    expect(ready.map((e) => e.opId)).toEqual([later[3]!.opId]);
  });

  it("een geparkeerde lijstoperatie houdt geen taken op", () => {
    const parked = entry({ type: "list.delete", listId: "L1" });
    const ready = readyEntries(
      [entry({ type: "task.create", task: task("A") })],
      new Set(blockKeys(parked)),
    );
    expect(ready).toHaveLength(1);
  });
});

describe("pruneQueueForList — raakt geen taken", () => {
  it("laat taakoperaties staan", () => {
    const queue = [entry({ type: "task.create", task: task("A") })];
    expect(pruneQueueForList(queue, "L1")).toHaveLength(1);
  });
});
