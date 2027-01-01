import type { Task } from "../types/app";
import { addDays } from "./localDate";
import { TASK_WINDOW_DAYS } from "./sync";
import { dayOfTask, unassignedTasks } from "./taskSelectors";

/**
 * Regels van de kalender van een takenlijst (LST-0084), zonder DOM: welke
 * dagen een pagina toont en wat er per dag staat. Een pagina is vijf hele
 * weken; pagina 0 begint met deze week, een negatieve pagina ligt terug.
 */

/** Het aantal dagen op één pagina: vijf weken. */
export const CALENDAR_DAYS = 35;

/** Wat er op een dag staat: aantal open en aantal afgeronde taken. */
export interface DayMark {
  open: number;
  done: number;
}

/** De maandag van de week van `date`. */
export function weekStart(date: string): string {
  // Op UTC-middernacht, zoals `addDays`: zomertijd verschuift de weekdag niet.
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  // `getUTCDay` telt vanaf zondag (0); hier is maandag de eerste dag.
  return addDays(date, -((weekday + 6) % 7));
}

const pageStart = (today: string, page: number): string =>
  addDays(weekStart(today), page * CALENDAR_DAYS);

/** De 35 dagen van een pagina, van maandag tot en met zondag. */
export function calendarDays(today: string, page: number): string[] {
  const start = pageStart(today, page);
  return Array.from({ length: CALENDAR_DAYS }, (_, i) => addDays(start, i));
}

/**
 * De oudste pagina die het apparaat helemaal kent: de eerste dag valt nog in
 * het venster van `TASK_WINDOW_DAYS`. Verder terug zou een dag leeg lijken
 * terwijl er wel iets is afgerond.
 */
export function earliestPage(today: string): number {
  const windowStart = addDays(today, -TASK_WINDOW_DAYS);
  let page = 0;
  while (pageStart(today, page - 1) >= windowStart) page -= 1;
  return page;
}

/**
 * Per dag het aantal open en afgeronde taken van één takenlijst, in één keer
 * door de taken. Dezelfde regel als "Per dag" (`dayOfTask`); een dag zonder
 * taken staat er niet in.
 */
export function dayMarks(
  tasks: readonly Task[],
  todoListId: string,
  today: string,
): Map<string, DayMark> {
  const marks = new Map<string, DayMark>();
  for (const task of tasks) {
    if (task.todoListId !== todoListId) continue;
    const day = dayOfTask(task, today);
    if (day === null) continue;
    const mark = marks.get(day) ?? { open: 0, done: 0 };
    if (task.completedAt === null) mark.open += 1;
    else mark.done += 1;
    marks.set(day, mark);
  }
  return marks;
}

/** Wat een pull in één takenlijst veranderde, voor de tint (LST-0087). */
export interface PullChanges {
  /** De dagen met een ander aantal open of afgeronde taken. */
  days: string[];
  /** Is het aantal in Niet ingepland anders? */
  unassigned: boolean;
  /** Nieuwe taken, en taken met een andere naam, plandag of afrondingsdag. */
  taskIds: string[];
}

/**
 * Vergelijkt de taken van vlak vóór en ná een pull. Een wijziging van dit
 * apparaat staat al in `before` en telt dus niet, ook niet als de server haar
 * terugstuurt met een nieuwe `updatedAt`. Stond er nog geen enkele taak op het
 * apparaat, dan is dit de eerste vulling en geen wijziging.
 */
export function changedByPull(
  before: readonly Task[],
  after: readonly Task[],
  todoListId: string,
  today: string,
): PullChanges {
  if (before.length === 0) return { days: [], unassigned: false, taskIds: [] };

  const marksBefore = dayMarks(before, todoListId, today);
  const marksAfter = dayMarks(after, todoListId, today);
  const days = [...new Set([...marksBefore.keys(), ...marksAfter.keys()])];

  const inList = (task: Task): boolean => task.todoListId === todoListId;
  const known = new Map(before.filter(inList).map((task) => [task.id, task]));

  return {
    days: days.filter((day) => {
      const a = marksBefore.get(day);
      const b = marksAfter.get(day);
      return a?.open !== b?.open || a?.done !== b?.done;
    }),
    unassigned:
      unassignedTasks(before, todoListId, today).length !==
      unassignedTasks(after, todoListId, today).length,
    taskIds: after
      .filter((task) => {
        if (!inList(task)) return false;
        const old = known.get(task.id);
        return (
          !old ||
          old.name !== task.name ||
          old.plannedDate !== task.plannedDate ||
          old.completedOn !== task.completedOn
        );
      })
      .map((task) => task.id),
  };
}
