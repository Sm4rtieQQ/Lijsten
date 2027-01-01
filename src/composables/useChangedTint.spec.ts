import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, shallowRef, type EffectScope } from "vue";

import type { Task } from "../types/app";

type Pull = { before: readonly Task[]; after: readonly Task[] } | null;

const mocks = vi.hoisted(() => ({
  lastPull: null as unknown as import("vue").ShallowRef<Pull>,
}));

vi.mock("./useTasks", () => ({
  useTasks: () => ({ lastPull: mocks.lastPull }),
}));
vi.mock("./useToday", async () => {
  const { ref: vueRef } = await import("vue");
  return { useToday: () => ({ today: vueRef("2026-12-30") }) };
});
vi.mock("../lib/sync", () => ({ TASK_WINDOW_DAYS: 90 }));

import { CHANGED_TINT_MS, useChangedTint } from "./useChangedTint";

const task = (id: string, overrides: Partial<Task> = {}): Task => ({
  id,
  todoListId: "L",
  name: `Taak ${id}`,
  description: null,
  plannedDate: null,
  position: 0,
  completedAt: null,
  completedOn: null,
  createdAt: "2026-12-01T08:00:00.000Z",
  updatedAt: "2026-12-01T08:00:00.000Z",
  ...overrides,
});
const A = task("a", { plannedDate: "2027-01-04" });
const B = task("b", { plannedDate: "2027-01-05" });
const C = task("c");

let scope: EffectScope;
function setup(options: { active?: boolean } = {}) {
  const active = ref(options.active ?? true);
  const listId = ref("L");
  scope = effectScope();
  const tint = scope.run(() => useChangedTint(listId, active))!;
  const pull = async (before: Task[], after: Task[]) => {
    mocks.lastPull.value = { before, after };
    await nextTick();
  };
  const shown = () => ({
    days: [...tint.changedDays.value],
    unassigned: tint.unassignedChanged.value,
    tasks: [...tint.changedTaskIds.value],
  });
  return { active, listId, pull, shown };
}
const NOTHING = { days: [], unassigned: false, tasks: [] };

beforeEach(() => {
  vi.useFakeTimers();
  mocks.lastPull = shallowRef<Pull>(null);
});
afterEach(() => {
  scope.stop();
  vi.useRealTimers();
});

describe("useChangedTint — twee seconden na een synchronisatie (LST-0087)", () => {
  it("toont wat de pull veranderde en vergeet het na 2000 ms", async () => {
    const { pull, shown } = setup();
    expect(shown()).toEqual(NOTHING);

    await pull([A], [A, B, C]);
    const changed = {
      days: ["2027-01-05"],
      unassigned: true,
      tasks: ["b", "c"],
    };
    expect(shown()).toEqual(changed);

    expect(CHANGED_TINT_MS).toBe(2000);
    vi.advanceTimersByTime(1999);
    expect(shown()).toEqual(changed);
    vi.advanceTimersByTime(1);
    expect(shown()).toEqual(NOTHING);
  });

  it("een volgende pull met wijzigingen neemt het over en telt opnieuw", async () => {
    const { pull, shown } = setup();
    await pull([A], [A, B]);
    vi.advanceTimersByTime(1500);
    await pull([A, B], [B]);
    expect(shown().days).toEqual(["2027-01-04"]);
    vi.advanceTimersByTime(1999);
    expect(shown().days).toEqual(["2027-01-04"]);
    vi.advanceTimersByTime(1);
    expect(shown()).toEqual(NOTHING);
  });

  it("een pull zonder wijzigingen tint niets en rekt een lopende tint niet", async () => {
    const { pull, shown } = setup();
    await pull([A], [{ ...A, updatedAt: "2026-12-30T09:00:00.000Z" }]);
    expect(shown()).toEqual(NOTHING);
    expect(vi.getTimerCount()).toBe(0);

    await pull([A], [A, B]);
    vi.advanceTimersByTime(1500);
    await pull([A, B], [A, B]);
    expect(shown().days).toEqual(["2027-01-05"]);
    vi.advanceTimersByTime(500);
    expect(shown()).toEqual(NOTHING);
  });

  it("verborgen: een pull tint niet, ook niet als de kalender daarna verschijnt", async () => {
    const { active, pull, shown } = setup({ active: false });
    await pull([A], [A, B]);
    expect(shown()).toEqual(NOTHING);
    active.value = true;
    await nextTick();
    expect(shown()).toEqual(NOTHING);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("een pull van vóór het openen tint niet alsnog", async () => {
    mocks.lastPull.value = { before: [A], after: [A, B] };
    const { shown } = setup();
    await nextTick();
    expect(shown()).toEqual(NOTHING);
  });

  it.each([
    ["verbergen", (s: ReturnType<typeof setup>) => (s.active.value = false)],
    [
      "een andere takenlijst",
      (s: ReturnType<typeof setup>) => (s.listId.value = "M"),
    ],
    ["uitloggen", () => (mocks.lastPull.value = null)],
    ["unmounten", () => scope.stop()],
  ])("%s wist de tint en de timer meteen", async (_name, act) => {
    const s = setup();
    await s.pull([A], [A, B]);
    expect(vi.getTimerCount()).toBe(1);
    act(s);
    await nextTick();
    expect(vi.getTimerCount()).toBe(0);
    if (_name !== "unmounten") expect(s.shown()).toEqual(NOTHING);
  });
});
