import { describe, expect, it } from "vitest";

import type { Task } from "../types/app";
import { tasksForDay, unassignedTasks } from "./taskSelectors";

let counter = 0;
function task(overrides: Partial<Task> = {}): Task {
  counter += 1;
  return {
    id: `t${counter}`,
    todoListId: "L",
    name: `Taak ${counter}`,
    description: null,
    plannedDate: null,
    position: 0,
    completedAt: null,
    completedOn: null,
    createdAt: "2026-12-01T08:00:00.000Z",
    updatedAt: "2026-12-01T08:00:00.000Z",
    ...overrides,
  };
}
const done = (completedOn: string, overrides: Partial<Task> = {}): Task =>
  task({
    completedAt: `${completedOn}T10:00:00.000Z`,
    completedOn,
    ...overrides,
  });
const ids = (list: Task[]): string[] => list.map((t) => t.id);

describe("tasksForDay — open op hun plandag, afgerond op hun afrondingsdag (LST-0040)", () => {
  it("toont open taken met planned_date = dag, en niets van andere dagen", () => {
    const a = task({ id: "a", plannedDate: "2026-12-07" });
    const other = task({ id: "other", plannedDate: "2026-12-08" });
    const none = task({ id: "none" });
    expect(ids(tasksForDay([a, other, none], "L", "2026-12-07"))).toEqual([
      "a",
    ]);
  });

  it("een taak afgerond op een andere dag dan gepland staat op de afrondingsdag", () => {
    // Gepland maandag, afgevinkt woensdag: woensdag, niet maandag.
    const t = done("2026-12-09", { id: "t", plannedDate: "2026-12-07" });
    expect(ids(tasksForDay([t], "L", "2026-12-09"))).toEqual(["t"]);
    expect(tasksForDay([t], "L", "2026-12-07")).toEqual([]);
  });

  it("een afgeronde taak zonder plandatum staat ook op zijn afrondingsdag", () => {
    const t = done("2026-12-07", { id: "t", plannedDate: null });
    expect(ids(tasksForDay([t], "L", "2026-12-07"))).toEqual(["t"]);
  });

  it("zonder 'vandaag' hoort een open taak bij zijn plandag", () => {
    const t = task({ id: "t", plannedDate: "2026-12-03" });
    expect(ids(tasksForDay([t], "L", "2026-12-03"))).toEqual(["t"]);
  });

  it("met 'vandaag' staat een verlopen open taak niet meer op zijn oude dag: hij staat in Niet ingepland", () => {
    const overdue = task({ id: "o", plannedDate: "2026-12-03" });
    const todays = task({ id: "d", plannedDate: "2026-12-07" });
    const finished = done("2026-12-03", { id: "f", plannedDate: "2026-12-03" });
    const all = [overdue, todays, finished];
    // Een verleden dag is een logboek: alleen wat toen is afgerond.
    expect(ids(tasksForDay(all, "L", "2026-12-03", "2026-12-07"))).toEqual([
      "f",
    ]);
    // Vandaag en later blijven gewoon open taken tonen.
    expect(ids(tasksForDay(all, "L", "2026-12-07", "2026-12-07"))).toEqual([
      "d",
    ]);
    // Geen taak staat tegelijk op zijn oude dag en in Niet ingepland.
    expect(
      ids(unassignedTasks(all, "L", "2026-12-07")).filter((id) =>
        ids(tasksForDay(all, "L", "2026-12-03", "2026-12-07")).includes(id),
      ),
    ).toEqual([]);
  });

  it("sorteert op position, dan created_at, dan id, en schrijft de invoer niet om", () => {
    const early = "2026-12-01T08:00:00.000Z";
    const late = "2026-12-02T08:00:00.000Z";
    const input = [
      task({ id: "z", plannedDate: "2026-12-07", position: 1 }),
      task({
        id: "b",
        plannedDate: "2026-12-07",
        position: 0,
        createdAt: late,
      }),
      task({
        id: "c",
        plannedDate: "2026-12-07",
        position: 0,
        createdAt: early,
      }),
      task({
        id: "a",
        plannedDate: "2026-12-07",
        position: 0,
        createdAt: early,
      }),
    ];
    const copy = [...input];
    expect(ids(tasksForDay(input, "L", "2026-12-07"))).toEqual([
      "a",
      "c",
      "b",
      "z",
    ]);
    expect(input).toEqual(copy);
  });
});

describe("unassignedTasks — één lijst: zonder datum plus open met verlopen datum", () => {
  const today = "2026-12-07";

  it("neemt open taken zonder datum en open taken van vóór vandaag mee", () => {
    const noDate = task({ id: "noDate" });
    const overdue = task({ id: "overdue", plannedDate: "2026-12-03" });
    const todays = task({ id: "todays", plannedDate: today });
    const future = task({ id: "future", plannedDate: "2026-12-08" });
    expect(
      ids(
        unassignedTasks([noDate, overdue, todays, future], "L", today),
      ).sort(),
    ).toEqual(["noDate", "overdue"]);
  });

  it("een taak rolt precies op middernacht door: vandaag nog niet, morgen wel", () => {
    const t = task({ id: "t", plannedDate: today });
    expect(unassignedTasks([t], "L", today)).toEqual([]);
    expect(ids(unassignedTasks([t], "L", "2026-12-08"))).toEqual(["t"]);
  });

  it("afgeronde taken rollen nooit door, ook niet met een verlopen of lege datum", () => {
    const pastDone = done("2026-12-03", { plannedDate: "2026-12-01" });
    const noDateDone = done("2026-12-03", { plannedDate: null });
    expect(unassignedTasks([pastDone, noDateDone], "L", today)).toEqual([]);
  });

  it("uitvinken van een afgeronde taak van een verleden dag: Niet ingepland via de regel", () => {
    const completed = done("2026-12-03", {
      id: "t",
      plannedDate: "2026-12-02",
    });
    const unticked: Task = {
      ...completed,
      completedAt: null,
      completedOn: null,
    };
    expect(unassignedTasks([completed], "L", today)).toEqual([]);
    expect(ids(unassignedTasks([unticked], "L", today))).toEqual(["t"]);
    // ... en met een leeg plandatum ook.
    expect(
      ids(unassignedTasks([{ ...unticked, plannedDate: null }], "L", today)),
    ).toEqual(["t"]);
  });

  it("behoudt de oorspronkelijke datum (er wordt niets herschreven)", () => {
    const overdue = task({ id: "o", plannedDate: "2026-12-03" });
    const [result] = unassignedTasks([overdue], "L", today);
    expect(result).toBe(overdue);
    expect(result!.plannedDate).toBe("2026-12-03");
  });

  it("sorteert op position, dan created_at, dan id", () => {
    const input = [
      task({ id: "b", position: 2 }),
      task({ id: "d", position: 0, plannedDate: "2026-12-01" }),
      task({ id: "c", position: 0 }),
    ];
    expect(ids(unassignedTasks(input, "L", today))).toEqual(["c", "d", "b"]);
  });
});

describe("per takenlijst (LST-0050)", () => {
  const today = "2026-12-07";

  it("een taak uit lijst A staat nooit op een dag van lijst B", () => {
    const a = task({ id: "a", todoListId: "A", plannedDate: today });
    const b = task({ id: "b", todoListId: "B", plannedDate: today });
    const doneA = done(today, { id: "doneA", todoListId: "A" });
    expect(ids(tasksForDay([a, b, doneA], "A", today, today))).toEqual([
      "a",
      "doneA",
    ]);
    expect(ids(tasksForDay([a, b, doneA], "B", today, today))).toEqual(["b"]);
  });

  it("Niet ingepland en de rollover blijven binnen de lijst van de taak", () => {
    const noDateA = task({ id: "noDateA", todoListId: "A" });
    const overdueA = task({
      id: "overdueA",
      todoListId: "A",
      plannedDate: "2026-12-03",
    });
    const overdueB = task({
      id: "overdueB",
      todoListId: "B",
      plannedDate: "2026-12-03",
    });
    const all = [noDateA, overdueA, overdueB];
    expect(ids(unassignedTasks(all, "A", today)).sort()).toEqual([
      "noDateA",
      "overdueA",
    ]);
    expect(ids(unassignedTasks(all, "B", today))).toEqual(["overdueB"]);
    expect(unassignedTasks(all, "C", today)).toEqual([]);
  });
});
