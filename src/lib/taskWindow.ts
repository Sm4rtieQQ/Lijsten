import type { Task } from "../types/app";
import { addDays, localDateString } from "./localDate";

/** Zoveel dagen afgeronde taken houdt het apparaat bij (besluit 7, LST-0039). */
export const TASK_WINDOW_DAYS = 90;

/** Eerste dag van het venster: afgeronde taken van vóór deze dag staan niet op het apparaat. */
export function taskWindowStart(): string {
  return addDays(localDateString(), -TASK_WINDOW_DAYS);
}

/** Hoort deze taak in de lokale kopie (open, of afgerond binnen het venster)? */
export function inTaskWindow(task: Task): boolean {
  return task.completedOn === null || task.completedOn >= taskWindowStart();
}
