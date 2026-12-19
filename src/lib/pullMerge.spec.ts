import { describe, expect, it } from "vitest";

import { createOutboxEntry, pinnedKeys } from "./outbox";
import { mergeLists, mergeTasks, mergeTodoLists } from "./pullMerge";
import type { List, ListItem, Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";

/**
 * Pull rond geparkeerde operaties (LST-0059): de server wint, behalve voor de
 * sleutels van geparkeerde operaties en van wat erachter wacht.
 */

const parked = (op: OutboxOpPayload): OutboxEntry => ({
  ...createOutboxEntry(op),
  attempts: 3,
  rejections: 3,
  lastError: "Geen toegang tot deze gegevens.",
  lastCode: "23503",
  parkedAt: "2026-12-18T10:00:00.000Z",
});

const item = (id: string, listId: string, patch: Partial<ListItem> = {}) => ({
  id,
  listId,
  text: id,
  done: false,
  position: 0,
  createdAt: "2026-12-01T09:00:00.000Z",
  ...patch,
});
const list = (id: string, items: ListItem[] = [], title = id): List => ({
  id,
  title,
  createdAt: "2026-12-01T09:00:00.000Z",
  items,
});
const task = (id: string, patch: Partial<Task> = {}): Task => ({
  id,
  todoListId: "T1",
  name: id,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
  ...patch,
});
const todo = (id: string, title = id): TodoList => ({
  id,
  title,
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-01T09:00:00.000Z",
});

describe("pinnedKeys (LST-0059)", () => {
  it("een lege wachtrij zet niets vast", () => {
    expect(pinnedKeys([])).toEqual(new Set());
  });

  it("nog iets te versturen: null (de pull wacht)", () => {
    const op = createOutboxEntry({
      type: "list.update",
      listId: "A",
      title: "x",
    });
    expect(pinnedKeys([op])).toBeNull();
    expect(
      pinnedKeys([
        parked({ type: "list.delete", listId: "A" }),
        createOutboxEntry({ type: "list.update", listId: "B", title: "x" }),
      ]),
    ).toBeNull();
  });

  it("geparkeerd en wat erachter wacht: hun sleutels", () => {
    const keys = pinnedKeys([
      parked({ type: "item.create", item: item("X", "A") }),
      createOutboxEntry({ type: "item.update", item: item("X", "A") }),
      createOutboxEntry({ type: "item.reorder", listId: "A", itemIds: ["X"] }),
    ]);
    expect(keys).toEqual(new Set(["item:X", "order:A"]));
  });
});

describe("mergeLists (LST-0059)", () => {
  it("zonder vastgezette sleutels: precies de server", () => {
    const server = [list("A", [item("s", "A")])];
    expect(mergeLists(server, [list("B")], new Set())).toEqual(server);
  });

  it("een vastgezet item houdt zijn lokale versie; de rest komt van de server", () => {
    const local = [
      list("A", [item("X", "A", { text: "lokaal", position: -1 })]),
    ];
    const server = [
      list("A", [item("s", "A", { position: 1 })], "Elders hernoemd"),
      list("B"),
    ];

    const merged = mergeLists(server, local, new Set(["item:X"]));

    expect(merged.map((l) => l.id)).toEqual(["A", "B"]);
    expect(merged[0]!.title).toBe("Elders hernoemd");
    expect(merged[0]!.items.map((i) => i.text)).toEqual(["lokaal", "s"]);
  });

  it("een lokaal verwijderde lijst (geparkeerd) komt niet terug, een lokaal nieuwe blijft op zijn plek", () => {
    const local = [list("N"), list("B")];
    const server = [list("A"), list("B"), list("C")];

    const merged = mergeLists(server, local, new Set(["list:A", "list:N"]));

    expect(merged.map((l) => l.id)).toEqual(["N", "B", "C"]);
  });

  it("een wachtende herschikking houdt de lokale volgorde", () => {
    const local = [
      list("B", [
        item("y", "B", { position: 0 }),
        item("x", "B", { position: 1 }),
      ]),
      list("A"),
    ];
    const server = [
      list("A"),
      list("B", [
        item("x", "B", { position: 0 }),
        item("y", "B", { position: 1 }),
      ]),
      list("C"),
    ];

    const merged = mergeLists(
      server,
      local,
      new Set(["order:lists", "order:B"]),
    );

    // C komt na zijn voorganger op de server (B).
    expect(merged.map((l) => l.id)).toEqual(["B", "C", "A"]);
    expect(merged[0]!.items.map((i) => i.id)).toEqual(["y", "x"]);
  });
});

describe("mergeTasks (LST-0059)", () => {
  const lists = new Set(["T1", "T2"]);

  it("een vastgezette taak houdt zijn lokale versie, ook als hij op de server ontbreekt", () => {
    const local = [task("P", { name: "lokaal" }), task("Q")];
    const server = [task("P", { name: "server" }), task("S", { position: 2 })];

    const merged = mergeTasks(
      server,
      local,
      new Set(["task:P", "task:Q"]),
      lists,
    );

    expect(merged.map((t) => `${t.id}:${t.name}`)).toEqual([
      "P:lokaal",
      "Q:Q",
      "S:S",
    ]);
  });

  it("taken uit een lokaal verwijderde takenlijst komen niet terug", () => {
    const server = [task("S"), task("R", { todoListId: "T9" })];

    const merged = mergeTasks(server, [], new Set(["todo:T9"]), lists);

    expect(merged.map((t) => t.id)).toEqual(["S"]);
  });

  it("een wachtende herschikking houdt de lokale posities van die lijst", () => {
    const local = [task("a", { position: 1 }), task("b", { position: 0 })];
    const server = [task("a", { position: 0 }), task("b", { position: 1 })];

    const merged = mergeTasks(
      server,
      local,
      new Set(["order:tasks:T1"]),
      lists,
    );

    expect(merged.map((t) => t.id)).toEqual(["b", "a"]);
  });
});

describe("mergeTodoLists (LST-0059)", () => {
  it("een vastgezette takenlijst houdt zijn lokale titel; nieuwe van de server komen erbij", () => {
    const merged = mergeTodoLists(
      [todo("T1", "server"), todo("T2")],
      [todo("T1", "lokaal")],
      new Set(["todo:T1"]),
    );

    expect(merged.map((l) => l.title)).toEqual(["lokaal", "T2"]);
  });
});
