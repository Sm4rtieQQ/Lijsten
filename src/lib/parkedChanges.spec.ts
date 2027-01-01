import { describe, expect, it } from "vitest";

import type { ListItem, Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import { createOutboxEntry } from "./outbox";
import { describeParked } from "./parkedChanges";

const AT = "2026-12-07T09:00:00.000Z";
const item: ListItem = {
  id: "I1",
  listId: "L1",
  text: "Havermelk",
  done: false,
  position: 0,
  createdAt: AT,
};
const task: Task = {
  id: "A",
  todoListId: "T1",
  name: "Tandarts bellen",
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: AT,
  updatedAt: AT,
};
const todoList: TodoList = {
  id: "T1",
  title: "Klussen",
  createdAt: AT,
  updatedAt: AT,
};

const known = (id: string): string | undefined =>
  ({ L1: "Boodschappen", T1: "Klussen" })[id];
const unknown = (): undefined => undefined;

describe("describeParked (LST-0070)", () => {
  it.each<[OutboxOpPayload, string, string, string | null, string]>([
    [
      { type: "item.create", item },
      "Havermelk",
      "Item toegevoegd aan Boodschappen",
      null,
      "Item toegevoegd",
    ],
    [
      { type: "item.update", item },
      "Havermelk",
      "Item gewijzigd in Boodschappen",
      null,
      "Item gewijzigd",
    ],
    [
      { type: "item.delete", itemId: "I1", listId: "L1" },
      "Een item",
      "Verwijderd uit Boodschappen",
      null,
      "Item verwijderd",
    ],
    [
      { type: "list.create", listId: "L1", title: "Vakantie" },
      "Vakantie",
      "Lijstje toegevoegd",
      "Gooit ook alles in dit lijstje weg.",
      "Lijstje toegevoegd",
    ],
    [
      { type: "list.update", listId: "L1", title: "Vakantie" },
      "Vakantie",
      "Lijstje gewijzigd",
      null,
      "Lijstje gewijzigd",
    ],
    [
      { type: "list.delete", listId: "L1" },
      "Een lijstje",
      "Lijstje verwijderd",
      null,
      "Lijstje verwijderd",
    ],
    [
      { type: "list.reorder", listIds: ["L1"] },
      "Mijn lijstjes",
      "Volgorde gewijzigd",
      null,
      "Volgorde gewijzigd",
    ],
    [
      { type: "task.create", task },
      "Tandarts bellen",
      "Taak toegevoegd aan Klussen",
      null,
      "Taak toegevoegd",
    ],
    [
      { type: "task.update", task },
      "Tandarts bellen",
      "Taak gewijzigd in Klussen",
      null,
      "Taak gewijzigd",
    ],
    [
      { type: "task.delete", taskId: "A" },
      "Een taak",
      "Taak verwijderd",
      null,
      "Taak verwijderd",
    ],
    [
      { type: "todo_list.create", todoList },
      "Klussen",
      "Takenlijst toegevoegd",
      "Gooit ook alles in deze takenlijst weg.",
      "Takenlijst toegevoegd",
    ],
    [
      { type: "todo_list.update", todoList },
      "Klussen",
      "Takenlijst gewijzigd",
      null,
      "Takenlijst gewijzigd",
    ],
    [
      { type: "todo_list.delete", todoListId: "T1" },
      "Een takenlijst",
      "Takenlijst verwijderd",
      null,
      "Takenlijst verwijderd",
    ],
    [
      { type: "todo_list.reorder", todoListIds: ["T1"] },
      "Mijn taken",
      "Volgorde gewijzigd",
      null,
      "Volgorde gewijzigd",
    ],
  ])(
    "$type: naam, wat en waar; ook als de lijst weg is",
    (op, name, detail, warning, detailWithoutList) => {
      const entry = createOutboxEntry(op);
      expect(describeParked(entry, known, known)).toEqual({
        opId: entry.opId,
        name,
        detail,
        warning,
      });
      expect(describeParked(entry, unknown, unknown)).toMatchObject({
        name,
        detail: detailWithoutList,
      });
    },
  );

  it("een volgorde heet naar zijn lijst, of neutraal als die weg is", () => {
    const items = createOutboxEntry({
      type: "item.reorder",
      listId: "L1",
      itemIds: ["I1"],
    });
    const tasks = createOutboxEntry({
      type: "task.reorder",
      todoListId: "T1",
      taskIds: ["A"],
    });
    const names = (titleOf: typeof known) =>
      [items, tasks].map((e) => describeParked(e, titleOf, titleOf).name);
    expect(names(known)).toEqual(["Boodschappen", "Klussen"]);
    expect(names(unknown)).toEqual(["Een lijstje", "Een takenlijst"]);
    expect(describeParked(items, known, known).detail).toBe(
      "Volgorde gewijzigd",
    );
  });

  it("een operatie die deze versie niet kent, krijgt een neutrale regel zonder type of fout", () => {
    const entry = {
      ...createOutboxEntry({ type: "list.delete", listId: "L1" }),
      type: "list.archive",
      lastError: "Geen toegang",
      lastCode: "42501",
    } as unknown as OutboxEntry;
    expect(describeParked(entry, known, known)).toEqual({
      opId: entry.opId,
      name: "Een wijziging",
      detail: "Onbekende wijziging",
      warning: null,
    });
  });

  it("waarschuwt voor latere wijzigingen, maar een nieuwe lijst houdt haar eigen tekst", () => {
    const warning = (op: OutboxOpPayload) =>
      describeParked(createOutboxEntry(op), known, known, true).warning;
    expect(warning({ type: "item.update", item })).toBe(
      "Gooit ook latere wijzigingen hiervan weg.",
    );
    expect(warning({ type: "list.create", listId: "L1", title: "A" })).toBe(
      "Gooit ook alles in dit lijstje weg.",
    );
    expect(warning({ type: "todo_list.create", todoList })).toBe(
      "Gooit ook alles in deze takenlijst weg.",
    );
  });
});
