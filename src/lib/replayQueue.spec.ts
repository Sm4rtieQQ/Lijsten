import { describe, expect, it } from "vitest";

import { createOutboxEntry } from "./outbox";
import { replayLists, replayTasks, replayTodoLists } from "./replayQueue";
import type { List, ListItem, Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";

/**
 * De wachtrij over een lokale kopie die achterloopt (LST-0089). Elke operatie
 * twee keer: op een oude kopie, en op een kopie die hem al bevat (dan
 * verandert er niets).
 */

const EARLY = "2026-12-01T09:00:00.000Z";
const NOW = new Date("2026-12-07T10:00:00.000Z");
const LATE = "2026-12-08T09:00:00.000Z";

const queue = (...ops: OutboxOpPayload[]): OutboxEntry[] =>
  ops.map((op) => createOutboxEntry(op, NOW));
const parked = (op: OutboxOpPayload): OutboxEntry => ({
  ...createOutboxEntry(op, NOW),
  attempts: 3,
  lastError: "Geen toegang tot deze gegevens.",
  parkedAt: NOW.toISOString(),
});

const item = (id: string, patch: Partial<ListItem> = {}): ListItem => ({
  id,
  listId: "L1",
  text: id,
  done: false,
  position: 0,
  createdAt: EARLY,
  ...patch,
});
const list = (id: string, items: ListItem[] = [], title = id): List => ({
  id,
  title,
  createdAt: EARLY,
  items,
});
const todoList = (id: string, title = id): TodoList => ({
  id,
  title,
  createdAt: EARLY,
  updatedAt: EARLY,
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
  createdAt: EARLY,
  updatedAt: EARLY,
  ...patch,
});

const ids = (rows: readonly { id: string }[]) => rows.map((row) => row.id);
const always = () => true;

/** Eén keer over de oude kopie geeft `expected`, en nog een keer verandert niets. */
function expectReplay<T>(
  replay: (cached: readonly T[], queue: readonly OutboxEntry[]) => T[],
  cached: T[],
  entries: OutboxEntry[],
  expected: T[],
): void {
  const input = JSON.stringify([cached, entries]);
  const once = replay(cached, entries);
  expect(once).toEqual(expected);
  expect(replay(once, entries)).toEqual(expected);
  expect(JSON.stringify([cached, entries])).toBe(input);
}
const tasksIn = (cached: readonly Task[], entries: readonly OutboxEntry[]) =>
  replayTasks(cached, entries, always);

describe("replayLists", () => {
  const A = item("a", { position: 0 });
  const B = item("b", { position: 1 });

  it("lege wachtrij: de kopie zelf", () => {
    expectReplay(replayLists, [list("L1", [A, B])], [], [list("L1", [A, B])]);
  });

  it("list.create: bovenaan, en niet dubbel", () => {
    expectReplay(
      replayLists,
      [list("L1", [A])],
      queue({ type: "list.create", listId: "L2", title: "Nieuw" }),
      [
        { id: "L2", title: "Nieuw", createdAt: NOW.toISOString(), items: [] },
        list("L1", [A]),
      ],
    );
  });

  it("list.create met een later ingevouwen titel: titel om, items blijven", () => {
    expectReplay(
      replayLists,
      [list("L1", [A], "Oud")],
      queue({ type: "list.create", listId: "L1", title: "Nieuw" }),
      [list("L1", [A], "Nieuw")],
    );
  });

  it("list.update: titel om; een lijst die er niet is, verandert niets", () => {
    expectReplay(
      replayLists,
      [list("L1", [A], "Oud")],
      queue(
        { type: "list.update", listId: "L1", title: "Nieuw" },
        { type: "list.update", listId: "weg", title: "Nieuw" },
      ),
      [list("L1", [A], "Nieuw")],
    );
  });

  it("list.delete: weg met zijn items, ook als er nog iets voor in de rij staat", () => {
    expectReplay(
      replayLists,
      [list("L1", [A]), list("L2")],
      queue(
        { type: "list.create", listId: "L1", title: "L1" },
        { type: "item.create", item: B },
        { type: "list.delete", listId: "L1" },
      ),
      [list("L2")],
    );
  });

  it("list.reorder: een niet genoemde lijst houdt zijn plek", () => {
    expectReplay(
      replayLists,
      [list("nieuw"), list("L1"), list("L2"), list("L3")],
      queue({ type: "list.reorder", listIds: ["L3", "weg", "L1", "L2"] }),
      [list("nieuw"), list("L3"), list("L1"), list("L2")],
    );
  });

  it("item.create: op volgorde van positie, in zijn eigen lijst", () => {
    const top = item("top", { position: -1 });
    expectReplay(
      replayLists,
      [list("L1", [A, B]), list("L2")],
      queue({ type: "item.create", item: top }),
      [list("L1", [top, A, B]), list("L2")],
    );
  });

  it("item.update: op zijn plek; ontbreekt het item, dan komt het erbij", () => {
    const done = { ...B, done: true };
    const last = item("c", { position: 2 });
    expectReplay(
      replayLists,
      [list("L1", [A, B])],
      queue(
        { type: "item.update", item: done },
        { type: "item.update", item: last },
      ),
      [list("L1", [A, done, last])],
    );
  });

  it("een item waarvan de lijst weg is, verandert niets", () => {
    expectReplay(
      replayLists,
      [list("L1", [A])],
      queue(
        { type: "item.create", item: item("x", { listId: "weg" }) },
        { type: "item.reorder", listId: "weg", itemIds: ["x"] },
      ),
      [list("L1", [A])],
    );
  });

  it("item.delete wint altijd", () => {
    expectReplay(
      replayLists,
      [list("L1", [A, B])],
      queue(
        { type: "item.delete", itemId: "a", listId: "L1" },
        { type: "item.update", item: { ...A, done: true } },
        { type: "item.delete", itemId: "weg", listId: "L1" },
      ),
      [list("L1", [B])],
    );
  });

  it("item.reorder: volgorde en posities", () => {
    expectReplay(
      replayLists,
      [list("L1", [A, B])],
      queue({ type: "item.reorder", listId: "L1", itemIds: ["b", "a"] }),
      [
        list("L1", [
          { ...B, position: 0 },
          { ...A, position: 1 },
        ]),
      ],
    );
  });

  it("geparkeerd en wat erachter wacht telt mee", () => {
    const done = { ...A, done: true };
    expectReplay(
      replayLists,
      [],
      [
        parked({ type: "list.create", listId: "L1", title: "L1" }),
        ...queue({ type: "item.create", item: done }),
      ],
      [{ ...list("L1", [done]), createdAt: NOW.toISOString() }],
    );
  });
});

describe("replayTodoLists", () => {
  it("todo_list.create: bovenaan, en niet dubbel", () => {
    expectReplay(
      replayTodoLists,
      [todoList("T1")],
      queue({ type: "todo_list.create", todoList: todoList("T2") }),
      [todoList("T2"), todoList("T1")],
    );
  });

  it("todo_list.update: op zijn plek; ontbreekt de lijst, dan bovenaan", () => {
    expectReplay(
      replayTodoLists,
      [todoList("T1"), todoList("T2")],
      queue(
        { type: "todo_list.update", todoList: todoList("T2", "Nieuw") },
        { type: "todo_list.update", todoList: todoList("T3") },
      ),
      [todoList("T3"), todoList("T1"), todoList("T2", "Nieuw")],
    );
  });

  it("todo_list.delete wint altijd", () => {
    expectReplay(
      replayTodoLists,
      [todoList("T1"), todoList("T2")],
      queue(
        { type: "todo_list.create", todoList: todoList("T1") },
        { type: "todo_list.delete", todoListId: "T1" },
        { type: "todo_list.delete", todoListId: "weg" },
      ),
      [todoList("T2")],
    );
  });

  it("todo_list.reorder: een niet genoemde lijst houdt zijn plek", () => {
    expectReplay(
      replayTodoLists,
      [todoList("nieuw"), todoList("T1"), todoList("T2")],
      queue({ type: "todo_list.reorder", todoListIds: ["T2", "T1"] }),
      [todoList("nieuw"), todoList("T2"), todoList("T1")],
    );
  });
});

/** Waar een lijst komt die alleen nog in de wachtrij staat (LST-0127). */
describe.each([
  {
    name: "replayLists",
    run: (
      cached: [id: string, createdAt: string][],
      waiting: [id: string, createdAt: string][],
      order?: string[],
    ) =>
      ids(
        replayLists(
          cached.map(([id, createdAt]) => ({ ...list(id), createdAt })),
          [
            ...waiting.map(([id, createdAt]) => ({
              ...parked({ type: "list.create", listId: id, title: id }),
              createdAt,
            })),
            ...(order ? queue({ type: "list.reorder", listIds: order }) : []),
          ],
        ),
      ),
  },
  {
    name: "replayTodoLists",
    run: (
      cached: [id: string, createdAt: string][],
      waiting: [id: string, createdAt: string][],
      order?: string[],
    ) =>
      ids(
        replayTodoLists(
          cached.map(([id, createdAt]) => ({ ...todoList(id), createdAt })),
          [
            ...waiting.map(([id, createdAt]) =>
              parked({
                type: "todo_list.create",
                todoList: { ...todoList(id), createdAt },
              }),
            ),
            ...(order
              ? queue({ type: "todo_list.reorder", todoListIds: order })
              : []),
          ],
        ),
      ),
  },
])("$name: plek van een ontbrekende lijst", ({ run }) => {
  const at = (minute: number): string => `2026-12-07T10:0${minute}:00.000Z`;

  it("onder de later gemaakte bovenaan, boven de rest", () => {
    expect(
      run(
        [
          ["43", at(3)],
          ["41", at(1)],
        ],
        [["42", at(2)]],
      ),
    ).toEqual(["43", "42", "41"]);
  });

  it("alleen de aaneengesloten later gemaakte bovenaan tellen", () => {
    // Zelf gesleept: "oud" staat boven "43".
    expect(
      run(
        [
          ["44", at(4)],
          ["oud", at(0)],
          ["43", at(3)],
        ],
        [["42", at(2)]],
      ),
    ).toEqual(["44", "42", "oud", "43"]);
  });

  it("een wachtende volgorde heeft het laatste woord", () => {
    expect(
      run(
        [
          ["43", at(3)],
          ["41", at(1)],
        ],
        [["42", at(2)]],
        ["41", "42", "43"],
      ),
    ).toEqual(["41", "42", "43"]);
  });

  it("vergelijkt momenten, geen tekst", () => {
    // Als tekst is 11:01+02:00 later dan 10:02Z; het is een uur eerder.
    expect(run([["41", "2026-12-07T11:01:00+02:00"]], [["42", at(2)]])).toEqual(
      ["42", "41"],
    );
    expect(run([["43", "2026-12-07T09:03:00-01:00"]], [["42", at(2)]])).toEqual(
      ["43", "42"],
    );
  });

  it("een onleesbare tijd: bovenaan", () => {
    expect(run([["41", at(1)]], [["42", "geen tijd"]])).toEqual(["42", "41"]);
    expect(run([["43", "geen tijd"]], [["42", at(2)]])).toEqual(["42", "43"]);
  });

  it("meer ontbrekende lijsten, ook met gelijke tijden: de laatste bovenaan", () => {
    expect(
      run(
        [["41", at(1)]],
        [
          ["42", at(2)],
          ["43", at(3)],
        ],
      ),
    ).toEqual(["43", "42", "41"]);
    expect(
      run(
        [["41", at(2)]],
        [
          ["42", at(2)],
          ["43", at(2)],
        ],
      ),
    ).toEqual(["43", "42", "41"]);
  });

  it("een complete kopie houdt haar volgorde, wat de tijden ook zeggen", () => {
    expect(
      run(
        [
          ["41", at(1)],
          ["43", at(3)],
          ["42", at(2)],
        ],
        [
          ["42", at(2)],
          ["43", at(3)],
        ],
      ),
    ).toEqual(["41", "43", "42"]);
  });
});

describe("replayTasks", () => {
  it("task.create en task.update: op hun plek, of achteraan als ze ontbreken", () => {
    expectReplay(
      tasksIn,
      [task("a"), task("b")],
      queue(
        { type: "task.create", task: task("c") },
        { type: "task.update", task: task("a", { name: "Nieuw" }) },
        { type: "task.update", task: task("d") },
      ),
      [task("a", { name: "Nieuw" }), task("b"), task("c"), task("d")],
    );
  });

  it("een ontbrekende taak buiten het venster komt er niet bij", () => {
    const old = task("oud", {
      completedAt: "2026-01-01T09:00:00.000Z",
      completedOn: "2026-01-01",
    });
    const entries = queue({ type: "task.update", task: old });
    expect(replayTasks([], entries, (t) => t.completedOn === null)).toEqual([]);
    expect(
      replayTasks([task("oud")], entries, (t) => t.completedOn === null),
    ).toEqual([old]);
  });

  it("task.delete wint altijd", () => {
    expectReplay(
      tasksIn,
      [task("a"), task("b")],
      queue(
        { type: "task.update", task: task("a", { name: "Nieuw" }) },
        { type: "task.delete", taskId: "a" },
        { type: "task.delete", taskId: "weg" },
      ),
      [task("b")],
    );
  });

  it("task.reorder: alleen posities, alleen in die lijst", () => {
    expectReplay(
      tasksIn,
      [task("a"), task("b"), task("elders", { todoListId: "T2" })],
      queue({
        type: "task.reorder",
        todoListId: "T1",
        taskIds: ["b", "a", "elders", "weg"],
      }),
      [
        task("a", { position: 1 }),
        task("b", { position: 0 }),
        task("elders", { todoListId: "T2" }),
      ],
    );
  });

  it("een taak die na een geparkeerde volgorde nog wijzigde, houdt zijn plek", () => {
    const moved = task("a", { position: 7, updatedAt: LATE });
    expectReplay(
      tasksIn,
      [moved, task("b")],
      [parked({ type: "task.reorder", todoListId: "T1", taskIds: ["b", "a"] })],
      [moved, task("b", { position: 0 })],
    );
  });

  it("een gewone wachtende volgorde geldt ook voor een taak met een klok die voorloopt", () => {
    expectReplay(
      tasksIn,
      [task("a", { updatedAt: LATE }), task("b", { position: 1 })],
      queue({ type: "task.reorder", todoListId: "T1", taskIds: ["b", "a"] }),
      [task("a", { position: 1, updatedAt: LATE }), task("b", { position: 0 })],
    );
  });

  it("een volgorde die achter een geparkeerde lijst wacht, laat een nieuwere plek staan", () => {
    const moved = task("a", { position: 7, updatedAt: LATE });
    expectReplay(
      tasksIn,
      [moved],
      [
        parked({ type: "todo_list.update", todoList: todoList("T1") }),
        ...queue({ type: "task.reorder", todoListId: "T1", taskIds: ["a"] }),
      ],
      [moved],
    );
  });

  // Van A naar B, en dan een van de twee weg; in beide volgordes van de kopie.
  const inA = task("t", { todoListId: "A" });
  const inB = task("t", { todoListId: "B" });
  it.each([
    ["kopie loopt achter", inA],
    ["kopie is bij", inB],
  ])(
    "verhuisd van A naar B, dan A weg: de taak blijft in B (%s)",
    (_, start) => {
      expectReplay(
        tasksIn,
        [start, task("rest", { todoListId: "A" })],
        queue(
          { type: "task.update", task: inB },
          { type: "todo_list.delete", todoListId: "A" },
        ),
        [inB],
      );
    },
  );

  it("verhuizing die door samenvoegen achter de verwijdering staat: zelfde plek", () => {
    expectReplay(
      tasksIn,
      [inB, task("b", { todoListId: "B" })],
      queue(
        { type: "task.create", task: inA },
        { type: "todo_list.delete", todoListId: "A" },
        { type: "task.update", task: inB },
      ),
      [inB, task("b", { todoListId: "B" })],
    );
  });

  it("verhuisd van A naar B, dan B weg: de taak gaat mee, A houdt de rest", () => {
    const rest = task("rest", { todoListId: "A" });
    expectReplay(
      tasksIn,
      [inA, rest],
      queue(
        { type: "task.update", task: inB },
        { type: "todo_list.delete", todoListId: "B" },
      ),
      [rest],
    );
  });

  it("eerst B weg en dan een taak van A naar C: de taak staat in C", () => {
    const inC = task("t", { todoListId: "C" });
    expectReplay(
      tasksIn,
      [inA, task("b", { todoListId: "B" })],
      queue(
        { type: "todo_list.delete", todoListId: "B" },
        { type: "task.update", task: inC },
      ),
      [inC],
    );
  });

  it("gemaakt in een lijst die later verwijderd wordt: komt niet terug", () => {
    expectReplay(
      tasksIn,
      [],
      queue(
        { type: "todo_list.create", todoList: todoList("A") },
        { type: "task.create", task: inA },
        { type: "todo_list.delete", todoListId: "A" },
      ),
      [],
    );
  });
});

describe("een taak in een al verwijderde takenlijst", () => {
  it("verandert niets", () => {
    expectReplay(
      tasksIn,
      [task("b")],
      queue(
        { type: "todo_list.delete", todoListId: "A" },
        { type: "task.create", task: task("t", { todoListId: "A" }) },
      ),
      [task("b")],
    );
  });
});

describe("onleesbare en onbekende operaties", () => {
  const broken = [
    {},
    { type: "nieuw.type" },
    { type: "list.create", listId: "L9" },
    { type: "list.update", listId: "L1", title: null },
    { type: "list.delete" },
    { type: "list.reorder", listIds: "L1" },
    { type: "item.create" },
    { type: "item.update", item: { id: "a" } },
    { type: "item.delete", itemId: 1 },
    { type: "item.reorder", listId: "L1", itemIds: [null] },
    { type: "task.create", task: null },
    { type: "task.update", task: { id: "t" } },
    { type: "task.delete" },
    { type: "task.reorder", todoListId: "T1" },
    { type: "todo_list.create", todoList: "T1" },
    { type: "todo_list.update" },
    { type: "todo_list.delete", todoListId: null },
    { type: "todo_list.delete", todoListId: "T1", waitForTaskIds: "t" },
    { type: "todo_list.reorder", todoListIds: {} },
  ].map((op) => op as unknown as OutboxEntry);

  it("worden overgeslagen; de rest telt gewoon", () => {
    const entries = [
      ...broken,
      ...queue({ type: "list.update", listId: "L1", title: "Nieuw" }),
    ];
    const lists = replayLists([list("L1", [item("a")])], entries);
    expect(lists).toEqual([list("L1", [item("a")], "Nieuw")]);
    expect(ids(replayTodoLists([todoList("T1")], entries))).toEqual(["T1"]);
    expect(tasksIn([task("t")], entries)).toEqual([task("t")]);
  });
});
