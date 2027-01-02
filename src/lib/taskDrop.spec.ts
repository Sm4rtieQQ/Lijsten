import { describe, expect, it } from "vitest";

import { planTaskDrop, type TaskDropInput } from "./taskDrop";

const TODAY = "2026-12-07";
const base = (patch: Partial<TaskDropInput>): TaskDropInput => ({
  taskId: "d1",
  completed: false,
  plannedDate: TODAY,
  zone: "day",
  overId: null,
  dayIds: ["d1", "d2", "d3"],
  unassignedIds: ["u1", "u2"],
  shownDate: TODAY,
  today: TODAY,
  ...patch,
});

describe("planTaskDrop (LST-0043)", () => {
  it("binnen de dag: op de plek van de rij, of achteraan zonder rij", () => {
    expect(planTaskDrop(base({ overId: "d3" }))).toEqual({
      kind: "reorder",
      ids: ["d2", "d3", "d1"],
    });
    expect(planTaskDrop(base({ taskId: "d3", overId: "d1" }))).toEqual({
      kind: "reorder",
      ids: ["d3", "d1", "d2"],
    });
    expect(planTaskDrop(base({ overId: null }))).toEqual({
      kind: "reorder",
      ids: ["d2", "d3", "d1"],
    });
  });

  it("niets als de volgorde gelijk blijft", () => {
    expect(planTaskDrop(base({ taskId: "d3", overId: null }))).toBeNull();
  });

  it("dag → Niet ingepland: datum null, vóór de rij of achteraan", () => {
    expect(planTaskDrop(base({ zone: "unassigned", overId: "u2" }))).toEqual({
      kind: "move",
      plannedDate: null,
      orderIds: ["u1", "d1", "u2"],
    });
    expect(planTaskDrop(base({ zone: "unassigned" }))).toEqual({
      kind: "move",
      plannedDate: null,
      orderIds: ["u1", "u2", "d1"],
    });
  });

  it("Niet ingepland → de getoonde dag: krijgt die datum (ook een doorgerolde taak)", () => {
    expect(
      planTaskDrop(
        base({ taskId: "u2", plannedDate: "2026-12-04", overId: "d1" }),
      ),
    ).toEqual({
      kind: "move",
      plannedDate: TODAY,
      orderIds: ["u2", "d1", "d2", "d3"],
    });
  });

  it("de pijlen: een dag eerder of later dan de getoonde dag", () => {
    expect(planTaskDrop(base({ zone: "next" }))).toEqual({
      kind: "date",
      date: "2026-12-08",
    });
    expect(
      planTaskDrop(
        base({
          zone: "prev",
          shownDate: "2026-12-09",
          plannedDate: "2026-12-09",
        }),
      ),
    ).toEqual({ kind: "date", date: "2026-12-08" });
    expect(
      planTaskDrop(base({ taskId: "u1", plannedDate: null, zone: "next" })),
    ).toEqual({ kind: "date", date: "2026-12-08" });
  });

  it("keuze B: niet naar een dag vóór vandaag (pijl of verleden dag)", () => {
    expect(planTaskDrop(base({ zone: "prev" }))).toBeNull();
    expect(
      planTaskDrop(
        base({
          taskId: "u1",
          plannedDate: null,
          shownDate: "2026-12-05",
          dayIds: [],
        }),
      ),
    ).toBeNull();
  });

  it("keuze C: een afgeronde taak herschikt alleen binnen zijn dag", () => {
    const done = { completed: true, plannedDate: "2026-12-06" };
    expect(planTaskDrop(base({ ...done, overId: "d2" }))?.kind).toBe("reorder");
    expect(planTaskDrop(base({ ...done, zone: "unassigned" }))).toBeNull();
    expect(planTaskDrop(base({ ...done, zone: "next" }))).toBeNull();
  });

  it("een onbekende zone is geen doel", () => {
    expect(planTaskDrop(base({ zone: "" }))).toBeNull();
  });
});
