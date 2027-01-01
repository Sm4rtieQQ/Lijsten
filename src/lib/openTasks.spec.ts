import { describe, expect, it } from "vitest";

import { countOpenTasks, openTasksText } from "./openTasks";
import type { Task } from "../types/app";

const NOW = "2026-12-07T10:00:00.000Z";

function task(id: string, todoListId: string, done = false): Task {
  return {
    id,
    todoListId,
    name: id,
    description: null,
    plannedDate: null,
    position: 0,
    completedAt: done ? NOW : null,
    completedOn: done ? "2026-12-07" : null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe("openTasks", () => {
  it("telt per takenlijst alleen de open taken", () => {
    const counts = countOpenTasks([
      task("1", "A"),
      task("2", "A"),
      task("3", "A", true),
      task("4", "B", true),
    ]);
    expect(counts.get("A")).toBe(2);
    expect(counts.get("B")).toBeUndefined();
  });

  it("de drie teksten", () => {
    expect(openTasksText(0)).toBe("Geen open taken");
    expect(openTasksText(1)).toBe("1 open taak");
    expect(openTasksText(3)).toBe("3 open taken");
  });

  it("aantal onbekend: nog nooit opgehaald (LST-0077)", () => {
    expect(openTasksText(null)).toBe("Taken ophalen…");
  });
});
