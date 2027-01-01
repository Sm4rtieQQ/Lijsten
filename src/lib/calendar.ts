import type { Task } from "../types/app";
import { addDays } from "./localDate";
import { TASK_WINDOW_DAYS } from "./sync";
import { dayOfTask } from "./taskSelectors";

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
