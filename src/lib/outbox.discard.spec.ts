import { describe, expect, it } from "vitest";

import type { ListItem, Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import {
  compactOutbox,
  createOutboxEntry,
  discardEntry,
  discardsLater,
  pinnedKeys,
} from "./outbox";

/** Een geparkeerde wijziging weggooien (LST-0070): wat gaat mee, wat blijft. */

const NOW = "2026-12-07T09:00:00.000Z";
const entry = (op: OutboxOpPayload): OutboxEntry => createOutboxEntry(op);
const parked = (op: OutboxOpPayload): OutboxEntry => ({
  ...entry(op),
  attempts: 3,
  lastError: "Geen toegang tot deze gegevens.",
  lastCode: "42501",
  parkedAt: NOW,
});
const item = (id: string, listId = "L1", text = id): ListItem => ({
  id,
  listId,
  text,
  done: false,
  position: 0,
  createdAt: NOW,
});
const task = (id: string, todoListId = "T1", name = id): Task => ({
  id,
  todoListId,
  name,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: NOW,
  updatedAt: NOW,
});
const todoList = (id: string, title = id): TodoList => ({
  id,
  title,
  createdAt: NOW,
  updatedAt: NOW,
});

/** Gooit de eerste operatie weg en geeft de rest terug. */
const discardFirst = (...queue: OutboxEntry[]): OutboxEntry[] =>
  discardEntry(queue, queue[0]!.opId);

describe("discardEntry — lijsten (LST-0070)", () => {
  it.each<[string, OutboxOpPayload]>([
    ["list.create", { type: "list.create", listId: "L1", title: "A" }],
    ["list.update", { type: "list.update", listId: "L1", title: "A" }],
    ["list.delete", { type: "list.delete", listId: "L1" }],
    ["list.reorder", { type: "list.reorder", listIds: ["L1", "L2"] }],
    ["item.create", { type: "item.create", item: item("I1") }],
    ["item.update", { type: "item.update", item: item("I1") }],
    ["item.delete", { type: "item.delete", itemId: "I1", listId: "L1" }],
    ["item.reorder", { type: "item.reorder", listId: "L1", itemIds: ["I1"] }],
  ])(
    "%s: weg, en niets staat meer vast; een andere lijst blijft",
    (_name, op) => {
      const other = parked({ type: "item.update", item: item("I9", "L9") });
      const queue = discardFirst(parked(op), other);
      expect(queue).toEqual([other]);
      expect([...pinnedKeys(queue)!]).toEqual(["item:I9"]);
    },
  );

  it("een geweigerd nieuw lijstje neemt alles in dat lijstje mee", () => {
    const reorder = entry({ type: "list.reorder", listIds: ["L1", "L2"] });
    const other = entry({ type: "item.create", item: item("I2", "L2") });
    expect(
      discardFirst(
        parked({ type: "list.create", listId: "L1", title: "A" }),
        entry({ type: "item.create", item: item("I1") }),
        entry({ type: "list.update", listId: "L1", title: "B" }),
        entry({ type: "item.reorder", listId: "L1", itemIds: ["I1"] }),
        reorder,
        entry({ type: "item.delete", itemId: "I1", listId: "L1" }),
        other,
      ),
    ).toEqual([reorder, other]);
  });

  it("een geweigerd nieuw item neemt zijn latere wijzigingen mee", () => {
    const reorder = entry({
      type: "item.reorder",
      listId: "L1",
      itemIds: ["I1", "I2"],
    });
    const other = entry({ type: "item.update", item: item("I2") });
    expect(
      discardFirst(
        parked({ type: "item.create", item: item("I1") }),
        entry({ type: "item.update", item: item("I1", "L1", "nieuw") }),
        entry({ type: "item.delete", itemId: "I1", listId: "L1" }),
        reorder,
        other,
      ),
    ).toEqual([reorder, other]);
  });

  it("een geweigerde wijziging neemt latere wijzigingen van hetzelfde item mee, een verwijdering niet", () => {
    const remove = entry({ type: "item.delete", itemId: "I1", listId: "L1" });
    expect(
      discardFirst(
        parked({ type: "item.update", item: item("I1") }),
        entry({ type: "item.update", item: item("I1", "L1", "later") }),
        remove,
      ),
    ).toEqual([remove]);
  });

  it("laat operaties vóór de weggegooide staan en wijzigt de invoer niet", () => {
    const first = entry({ type: "item.update", item: item("I1") });
    const gone = parked({ type: "item.update", item: item("I1") });
    const queue = [first, gone];
    expect(discardEntry(queue, gone.opId)).toEqual([first]);
    expect(queue).toEqual([first, gone]);
  });

  it("een onbekend opId verandert niets", () => {
    const queue = [parked({ type: "list.delete", listId: "L1" })];
    expect(discardEntry(queue, "weg")).toEqual(queue);
  });

  it("een onbekende operatie gaat alleen zelf weg", () => {
    const unknown = {
      ...parked({ type: "list.delete", listId: "L1" }),
      type: "list.archive",
    } as unknown as OutboxEntry;
    const other = entry({ type: "list.update", listId: "L1", title: "A" });
    expect(discardFirst(unknown, other)).toEqual([other]);
  });
});

describe("discardEntry — taken (LST-0070)", () => {
  it.each<[string, OutboxOpPayload]>([
    ["task.create", { type: "task.create", task: task("A") }],
    ["task.update", { type: "task.update", task: task("A") }],
    ["task.delete", { type: "task.delete", taskId: "A" }],
    ["task.reorder", { type: "task.reorder", todoListId: "T1", taskIds: [] }],
    [
      "todo_list.create",
      { type: "todo_list.create", todoList: todoList("T1") },
    ],
    [
      "todo_list.update",
      { type: "todo_list.update", todoList: todoList("T1") },
    ],
    ["todo_list.delete", { type: "todo_list.delete", todoListId: "T1" }],
    ["todo_list.reorder", { type: "todo_list.reorder", todoListIds: ["T1"] }],
  ])(
    "%s: weg, en niets staat meer vast; een andere lijst blijft",
    (_name, op) => {
      const other = parked({ type: "task.update", task: task("Z", "T9") });
      const queue = discardFirst(parked(op), other);
      expect(queue).toEqual([other]);
      expect([...pinnedKeys(queue)!]).toEqual(["task:Z"]);
    },
  );

  it("een geweigerde nieuwe taak neemt zijn latere wijzigingen mee", () => {
    const other = entry({ type: "task.update", task: task("B") });
    expect(
      discardFirst(
        parked({ type: "task.create", task: task("A") }),
        entry({ type: "task.update", task: task("A", "T1", "nieuw") }),
        entry({ type: "task.delete", taskId: "A" }),
        other,
      ),
    ).toEqual([other]);
  });

  it("een geweigerde wijziging van een taak neemt de latere wijziging mee", () => {
    expect(
      discardFirst(
        parked({ type: "task.update", task: task("A") }),
        entry({ type: "task.update", task: task("A", "T1", "later") }),
      ),
    ).toEqual([]);
  });

  it("een geweigerde nieuwe takenlijst neemt alles in die lijst mee", () => {
    const reorder = entry({
      type: "todo_list.reorder",
      todoListIds: ["T1", "T2"],
    });
    const other = entry({ type: "task.create", task: task("C", "T2") });
    expect(
      discardFirst(
        parked({ type: "todo_list.create", todoList: todoList("T1") }),
        entry({ type: "task.create", task: task("A") }),
        entry({ type: "task.update", task: task("A", "T1", "nieuw") }),
        // Een bestaande taak die naar de nieuwe lijst verhuisde: gaat terug.
        entry({ type: "task.update", task: task("B") }),
        entry({ type: "task.reorder", todoListId: "T1", taskIds: ["A", "B"] }),
        entry({ type: "todo_list.update", todoList: todoList("T1", "B") }),
        entry({ type: "task.delete", taskId: "A" }),
        reorder,
        other,
      ),
    ).toEqual([reorder, other]);
  });

  it("een nieuwe taak die uit de geweigerde lijst verhuisde, wordt daar aangemaakt", () => {
    const moved = entry({ type: "task.update", task: task("A", "T2") });
    const later = entry({
      type: "task.update",
      task: task("A", "T2", "later"),
    });
    expect(
      discardFirst(
        parked({ type: "todo_list.create", todoList: todoList("T1") }),
        entry({ type: "task.create", task: task("A") }),
        moved,
        later,
      ),
    ).toEqual([{ ...moved, type: "task.create" }, later]);
  });

  it("een nieuwe taak die eruit en weer terug verhuisde, gaat met de lijst mee", () => {
    expect(
      discardFirst(
        parked({ type: "todo_list.create", todoList: todoList("T1") }),
        entry({ type: "task.create", task: task("A") }),
        entry({ type: "task.update", task: task("A", "T2") }),
        entry({ type: "task.update", task: task("A") }),
      ),
    ).toEqual([]);
  });
});

describe("discardEntry — een verhuizing uit een verwijderde takenlijst (LST-0070)", () => {
  /** Taak X gaat van `from` naar `to`. Zonder `from`: een oudere wachtrij. */
  const move = (to: string, from?: string): OutboxOpPayload => ({
    type: "task.update",
    task: task("X", to),
    ...(from ? { fromTodoListId: from } : {}),
  });
  const remove = (id: string, ...waitForTaskIds: string[]): OutboxEntry =>
    entry({ type: "todo_list.delete", todoListId: id, waitForTaskIds });

  it("de wachtende delete van de oude lijst gaat mee, een andere delete niet", () => {
    const other = remove("D", "X");
    expect(
      discardFirst(parked(move("B", "A")), remove("A", "X"), other),
    ).toEqual([other]);
  });

  it("van A via B naar C: de delete van A vervalt, die van B blijft", () => {
    const deleteB = remove("B", "X");
    expect(
      discardFirst(
        parked(move("B", "A")),
        entry(move("C", "B")),
        remove("A", "X"),
        deleteB,
      ),
    ).toEqual([deleteB]);
  });

  it("ook als de twee verhuizingen vóór het versturen zijn samengevoegd", () => {
    const [merged, ...rest] = compactOutbox([
      entry(move("B", "A")),
      entry(move("C", "B")),
    ]);
    expect(rest).toEqual([]);
    expect(merged).toMatchObject({
      task: { todoListId: "C" },
      fromTodoListId: "A",
    });
    const deleteB = remove("B", "X");
    expect(
      discardFirst(
        { ...merged!, parkedAt: NOW, attempts: 3 },
        remove("A", "X"),
        deleteB,
      ),
    ).toEqual([deleteB]);
  });

  it("een eerdere wijziging in de oude lijst neemt de verhuizing mee, dus ook de delete", () => {
    expect(
      discardFirst(
        parked(move("A", "A")),
        entry(move("B", "A")),
        remove("A", "X"),
      ),
    ).toEqual([]);
  });

  it("zonder het veld (oudere wachtrij) vervalt elke delete die op de taak wacht", () => {
    const other = remove("D", "Y");
    const waitsForNothing = entry({
      type: "todo_list.delete",
      todoListId: "E",
    });
    expect(
      discardFirst(
        parked(move("B")),
        remove("A", "X"),
        remove("C", "X", "Y"),
        other,
        waitsForNothing,
      ),
    ).toEqual([other, waitsForNothing]);
    // Samenvoegen met een nieuwe verhuizing maakt de oorsprong niet bekend.
    const [merged] = compactOutbox([entry(move("B")), entry(move("C", "B"))]);
    expect(merged).not.toHaveProperty("fromTodoListId", "B");
  });

  it("ook als de verhuizing wegvalt met een geweigerde nieuwe lijst", () => {
    expect(
      discardFirst(
        parked({ type: "todo_list.create", todoList: todoList("B") }),
        entry(move("B", "A")),
        remove("A", "X"),
      ),
    ).toEqual([]);
  });

  it("verhuisde hij uit die nieuwe lijst verder, dan begint die verhuizing bij de oude lijst", () => {
    const onward = entry(move("C", "B"));
    const deleteA = remove("A", "X");
    expect(
      discardFirst(
        parked({ type: "todo_list.create", todoList: todoList("B") }),
        entry(move("B", "A")),
        onward,
        deleteA,
      ),
    ).toEqual([{ ...onward, fromTodoListId: "A" }, deleteA]);
  });

  it("een nieuwe taak houdt de delete niet tegen: de server kent hem niet", () => {
    const deleteA = remove("A", "X");
    expect(
      discardFirst(
        parked({ type: "task.create", task: task("X", "A") }),
        entry(move("B", "A")),
        deleteA,
      ),
    ).toEqual([deleteA]);
  });
});

describe("discardsLater (LST-0070)", () => {
  const first = (...queue: OutboxEntry[]): boolean =>
    discardsLater(queue, queue[0]!.opId);

  it("ja, als er een latere wijziging van hetzelfde meegaat", () => {
    const later = entry({ type: "item.update", item: item("I1", "L1", "B") });
    expect(
      first(parked({ type: "item.update", item: item("I1") }), later),
    ).toBe(true);
    expect(
      first(parked({ type: "item.create", item: item("I1") }), later),
    ).toBe(true);
  });

  it("nee, als er niets meegaat, of alleen iets anders", () => {
    const update = parked({ type: "item.update", item: item("I1") });
    expect(first(update)).toBe(false);
    expect(
      first(update, entry({ type: "item.update", item: item("I2") })),
    ).toBe(false);
    expect(
      first(update, entry({ type: "item.delete", itemId: "I1", listId: "L1" })),
    ).toBe(false);
    // Alleen de delete van de oude takenlijst vervalt.
    expect(
      first(
        parked({
          type: "task.update",
          task: task("X", "B"),
          fromTodoListId: "A",
        }),
        entry({
          type: "todo_list.delete",
          todoListId: "A",
          waitForTaskIds: ["X"],
        }),
      ),
    ).toBe(false);
  });
});
