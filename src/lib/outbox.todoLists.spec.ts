import { describe, expect, it } from "vitest";

import type { Task, TodoList } from "../types/app";
import type { OutboxEntry, OutboxOpPayload } from "../types/sync";
import {
  blockKeys,
  compactOutbox,
  createOutboxEntry,
  isPermanentError,
  nextBatch,
  pruneQueueForList,
  pruneQueueForTodoList,
  readyEntries,
  UNKNOWN_OPERATION_CODE,
} from "./outbox";

/**
 * Takenlijsten (LST-0050) gaan door dezelfde engine als lijsten en taken, in
 * de taakwachtrij: samenvoegen, wachten achter een geparkeerde operatie en
 * opruimen bij het verwijderen van een lijst.
 */

const entry = (op: OutboxOpPayload): OutboxEntry => createOutboxEntry(op);
const types = (q: OutboxEntry[]): string[] => q.map((e) => e.type);
const failed = (e: OutboxEntry): OutboxEntry => ({
  ...e,
  attempts: 1,
  lastError: "Synchronisatie mislukt. Probeer het opnieuw.",
});
const parked = (e: OutboxEntry): OutboxEntry => ({
  ...failed(e),
  parkedAt: "2026-12-07T10:00:00.000Z",
});

const list = (id: string, title = id): TodoList => ({
  id,
  title,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
});

const task = (id: string, todoListId: string): Task => ({
  id,
  todoListId,
  name: id,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-07T09:00:00.000Z",
  updatedAt: "2026-12-07T09:00:00.000Z",
});

describe("compactOutbox — takenlijsten (LST-0050)", () => {
  it("create + updates → één todo_list.create met de laatste titel", () => {
    const out = compactOutbox([
      entry({ type: "todo_list.create", todoList: list("A") }),
      entry({ type: "todo_list.update", todoList: list("A", "x") }),
      entry({ type: "todo_list.update", todoList: list("A", "y") }),
    ]);
    expect(types(out)).toEqual(["todo_list.create"]);
    expect(out[0]).toMatchObject({ todoList: { id: "A", title: "y" } });
  });

  it("meerdere updates van een bestaande lijst → alleen de laatste", () => {
    const out = compactOutbox([
      entry({ type: "todo_list.update", todoList: list("A", "x") }),
      entry({ type: "todo_list.update", todoList: list("A", "y") }),
    ]);
    expect(types(out)).toEqual(["todo_list.update"]);
    expect(out[0]).toMatchObject({ todoList: { title: "y" } });
  });

  it("aangemaakt en weer verwijderd → beide weg", () => {
    const out = compactOutbox([
      entry({ type: "todo_list.create", todoList: list("A") }),
      entry({ type: "todo_list.update", todoList: list("A", "x") }),
      entry({ type: "todo_list.delete", todoListId: "A" }),
    ]);
    expect(out).toEqual([]);
  });

  it("verwijderen van een bestaande lijst schrapt een wachtende update", () => {
    const out = compactOutbox([
      entry({ type: "todo_list.update", todoList: list("A", "x") }),
      entry({ type: "todo_list.delete", todoListId: "A" }),
    ]);
    expect(types(out)).toEqual(["todo_list.delete"]);
  });

  it("een gefaalde create blijft staan; de delete wordt dan echt verstuurd", () => {
    const out = compactOutbox([
      failed(entry({ type: "todo_list.create", todoList: list("A") })),
      entry({ type: "todo_list.delete", todoListId: "A" }),
    ]);
    expect(types(out)).toEqual(["todo_list.create", "todo_list.delete"]);
  });

  it("meerdere todo_list.reorder → alleen de laatste, op de plek van de laatste", () => {
    const out = compactOutbox([
      entry({ type: "todo_list.reorder", todoListIds: ["A", "B"] }),
      entry({ type: "todo_list.create", todoList: list("C") }),
      entry({ type: "todo_list.reorder", todoListIds: ["C", "B", "A"] }),
    ]);
    expect(types(out)).toEqual(["todo_list.create", "todo_list.reorder"]);
    expect(out[1]).toMatchObject({ todoListIds: ["C", "B", "A"] });
  });

  it("een task.reorder vervangt alleen een reorder van dezelfde lijst", () => {
    const out = compactOutbox([
      entry({ type: "task.reorder", todoListId: "A", taskIds: ["T1"] }),
      entry({ type: "task.reorder", todoListId: "B", taskIds: ["T1"] }),
      entry({ type: "task.reorder", todoListId: "A", taskIds: ["T2", "T1"] }),
    ]);
    expect(out.map((e) => e.type === "task.reorder" && e.todoListId)).toEqual([
      "B",
      "A",
    ]);
  });
});

describe("nextBatch — takenlijsten", () => {
  it("bundelt todo_list.create niet (net als list.create)", () => {
    const q = [
      entry({ type: "todo_list.create", todoList: list("A") }),
      entry({ type: "todo_list.create", todoList: list("B") }),
    ];
    expect(nextBatch(q)).toHaveLength(1);
  });
});

describe("blockKeys/readyEntries — takenlijsten", () => {
  it("een geparkeerde todo_list.create laat de taken van die lijst wachten, niet die van een andere", () => {
    const create = parked(
      entry({ type: "todo_list.create", todoList: list("A") }),
    );
    const inA = entry({ type: "task.create", task: task("T1", "A") });
    const inB = entry({ type: "task.create", task: task("T2", "B") });
    const reorderA = entry({
      type: "task.reorder",
      todoListId: "A",
      taskIds: ["T9"],
    });
    const ready = readyEntries(
      [inA, inB, reorderA],
      new Set(blockKeys(create)),
    );
    expect(ready).toEqual([inB]);
  });

  it("een geparkeerde task.reorder houdt alleen de reorders van zijn eigen lijst op", () => {
    const reorderA = parked(
      entry({ type: "task.reorder", todoListId: "A", taskIds: ["T1"] }),
    );
    const laterA = entry({
      type: "task.reorder",
      todoListId: "A",
      taskIds: ["T2"],
    });
    const laterB = entry({
      type: "task.reorder",
      todoListId: "B",
      taskIds: ["T3"],
    });
    const ready = readyEntries([laterA, laterB], new Set(blockKeys(reorderA)));
    expect(ready).toEqual([laterB]);
  });

  it("een geparkeerde todo_list.reorder houdt een latere todo_list.reorder op", () => {
    const first = parked(
      entry({ type: "todo_list.reorder", todoListIds: ["A", "B"] }),
    );
    const later = entry({ type: "todo_list.reorder", todoListIds: ["B", "A"] });
    expect(readyEntries([later], new Set(blockKeys(first)))).toEqual([]);
  });
});

describe("todo_list.delete wacht achter een geparkeerde verhuizing", () => {
  it("houdt de delete vast zolang de verhuizing van een taak uit de lijst geparkeerd is", () => {
    // T1 verhuisde van A naar B; die update is geparkeerd. Ging de delete van
    // A nu, dan verwijdert de cascade T1, die op de server nog in A staat.
    const move = parked(entry({ type: "task.update", task: task("T1", "B") }));
    const del = entry({
      type: "todo_list.delete",
      todoListId: "A",
      waitForTaskIds: ["T1"],
    });
    expect(readyEntries([del], new Set(blockKeys(move)))).toEqual([]);
    expect(readyEntries([del], new Set())).toEqual([del]);
  });

  it("een delete zonder waitForTaskIds (oudere wachtrij) wacht alleen op zijn lijst", () => {
    const move = parked(entry({ type: "task.update", task: task("T1", "B") }));
    const del = entry({ type: "todo_list.delete", todoListId: "A" });
    expect(readyEntries([del], new Set(blockKeys(move)))).toEqual([del]);
  });
});

describe("pruneQueueForTodoList", () => {
  it("haalt de operaties van de lijst en van zijn taken weg, ook geparkeerde", () => {
    const keep = entry({ type: "task.create", task: task("T2", "B") });
    const q = [
      entry({ type: "todo_list.create", todoList: list("A") }),
      entry({ type: "task.create", task: task("T1", "A") }),
      parked(entry({ type: "task.update", task: task("T1", "A") })),
      entry({ type: "task.reorder", todoListId: "A", taskIds: ["T1"] }),
      entry({ type: "todo_list.update", todoList: list("A", "x") }),
      keep,
    ];
    expect(pruneQueueForTodoList(q, "A", ["T1"])).toEqual([keep]);
  });

  it("laat de operaties van een taak die naar een andere lijst verhuisde staan", () => {
    // T1 stond in A en staat nu in B: zijn create en verhuizing gaan vóór de
    // delete van A de deur uit (FIFO), dus de taak blijft bewaard.
    const create = entry({ type: "task.create", task: task("T1", "A") });
    const move = entry({ type: "task.update", task: task("T1", "B") });
    expect(pruneQueueForTodoList([create, move], "A", [])).toEqual([
      create,
      move,
    ]);
  });

  describe("een taak die hierheen verhuisde (LST-0093)", () => {
    const move = (id: string, to: string, from?: string): OutboxEntry =>
      entry({
        type: "task.update",
        task: task(id, to),
        ...(from ? { fromTodoListId: from } : {}),
      });
    const del = { type: "task.delete", taskId: "T1" };

    it("krijgt een task.delete, ook als er daarna nog iets wijzigde", () => {
      const q = [move("T1", "A", "B"), move("T1", "A", "A")];
      expect(pruneQueueForTodoList(q, "A", ["T1"])).toMatchObject([del]);
      expect(
        pruneQueueForTodoList(compactOutbox(q), "A", ["T1"]),
      ).toMatchObject([del]);
    });

    it("alleen een andere wijziging: geen task.delete", () => {
      const q = [move("T1", "A", "A")];
      expect(pruneQueueForTodoList(q, "A", ["T1"])).toEqual([]);
    });

    it("oudere wachtrij zonder herkomst: alleen als de vorige operatie hem elders zet", () => {
      const create = entry({ type: "task.create", task: task("T1", "B") });
      const old = move("T1", "A");
      expect(pruneQueueForTodoList([old], "A", ["T1"])).toEqual([]);
      expect(pruneQueueForTodoList([create, old], "A", ["T1"])).toMatchObject([
        create,
        del,
      ]);
      expect(
        pruneQueueForTodoList([parked(move("T1", "B")), old], "A", ["T1"]),
      ).toMatchObject([del]);
    });

    it("een al geprobeerde create vervalt, de task.delete blijft", () => {
      const create = parked(
        entry({ type: "task.create", task: task("T1", "B") }),
      );
      const q = [create, move("T1", "A", "B")];
      const out = pruneQueueForTodoList(q, "A", ["T1"]);
      expect(out).toHaveLength(1);
      expect(out).toMatchObject([del]);
    });

    it("een samengevoegde create: de kopie zegt dat hij elders stond", () => {
      const create = entry({ type: "task.create", task: task("T1", "A") });
      expect(pruneQueueForTodoList([create], "A", ["T1"])).toEqual([]);
      const out = pruneQueueForTodoList([create], "A", ["T1"], ["T1"]);
      expect(out).toMatchObject([create, del]);
      expect(compactOutbox(out)).toEqual([]);
    });

    it("een delete die al wacht blijft staan en komt er niet dubbel", () => {
      const waiting = entry({ type: "task.delete", taskId: "T1" });
      expect(pruneQueueForTodoList([waiting], "A", ["T1"])).toEqual([waiting]);
      expect(
        pruneQueueForTodoList([move("T1", "A", "B"), waiting], "A", ["T1"]),
      ).toEqual([waiting]);
    });

    it("volgens de wachtrij al door naar een andere lijst: alles blijft staan", () => {
      const q = [move("T1", "A", "B"), move("T1", "C", "A")];
      expect(pruneQueueForTodoList(q, "A", ["T1"])).toEqual(q);
    });

    it("samenvoegen met een oudere wijziging zonder herkomst: onbekend blijft onbekend", () => {
      // De taak kan dan terugkomen in zijn oude lijst, maar raakt nooit kwijt.
      const compacted = compactOutbox([move("T1", "B"), move("T1", "A", "B")]);
      expect(compacted).toHaveLength(1);
      expect(compacted[0]).not.toHaveProperty("fromTodoListId", "B");
      expect(pruneQueueForTodoList(compacted, "A", ["T1"])).toEqual([]);
    });

    it("samenvoegen houdt de eerste herkomst vast", () => {
      const onward = move("T1", "C", "A");
      expect(compactOutbox([move("T1", "A", "B"), onward])).toEqual([
        { ...onward, fromTodoListId: "B" },
      ]);
    });
  });

  it("raakt de lijstenwachtrij-operaties en andere takenlijsten niet", () => {
    const other = entry({ type: "todo_list.delete", todoListId: "B" });
    const reorder = entry({
      type: "todo_list.reorder",
      todoListIds: ["A", "B"],
    });
    expect(pruneQueueForTodoList([other, reorder], "A", [])).toEqual([
      other,
      reorder,
    ]);
  });
});

describe("pruneQueueForList — takenlijsten horen niet bij een lijst", () => {
  it("laat takenlijst-operaties met hetzelfde id staan", () => {
    const op = entry({ type: "todo_list.delete", todoListId: "A" });
    expect(pruneQueueForList([op], "A")).toEqual([op]);
  });
});

describe("oude app-versies (de keuze voor de taakwachtrij)", () => {
  it("een onbekend type telt als blijvende weigering: geparkeerd, nooit weggegooid", () => {
    // Zo behandelt elke versie vanaf LST-0039 een todo_list-operatie die hij
    // niet kent (`applyToClient` → `UNKNOWN_OPERATION_CODE`).
    expect(isPermanentError(UNKNOWN_OPERATION_CODE)).toBe(true);
  });
});
