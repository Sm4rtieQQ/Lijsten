import type { Task } from "../types/app";

/**
 * Pure selectors voor de Taken-schermen (LST-0040). Ze lezen alleen en
 * schrijven nooit: de rollover is afgeleid (research 05 §3), er verdwijnt of
 * verhuist niets in cache of outbox. "Vandaag" komt van buiten (`useToday`).
 *
 * Alles is per takenlijst (LST-0050): Niet ingepland en de rollover blijven
 * binnen de lijst van de taak, een taak uit lijst A staat nooit in lijst B.
 */

/** Op `position`, dan `createdAt`, dan `id`: een vaste volgorde bij gelijke posities. */
function byPosition(a: Task, b: Task): number {
  if (a.position !== b.position) return a.position - b.position;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const isOpen = (task: Task): boolean => task.completedAt === null;

/**
 * De dag waarop een taak staat: afgerond op de dag van afronden, open op de
 * plandag. `null` = op geen dag; een open taak staat dan in Niet ingepland
 * (geen datum, of met `today` erbij een datum vóór vandaag). Eén regel voor
 * "Per dag" en de kalender (`dayMarks`, LST-0084).
 */
export function dayOfTask(task: Task, today?: string): string | null {
  if (!isOpen(task)) return task.completedOn;
  if (task.plannedDate === null) return null;
  return today !== undefined && task.plannedDate < today
    ? null
    : task.plannedDate;
}

/**
 * De taken van één dag in één takenlijst: open taken met `plannedDate === date`, plus afgeronde
 * taken met `completedOn === date` (een afgeronde taak staat op de dag van
 * afronden, niet op zijn plandag).
 *
 * Geef `today` mee voor de dagweergave: een open taak die vóór vandaag gepland
 * was staat dan in `unassignedTasks`, en dus niet óók op zijn oude dag. Een
 * verleden dag toont zo alleen wat toen is afgerond.
 */
export function tasksForDay(
  tasks: readonly Task[],
  todoListId: string,
  date: string,
  today?: string,
): Task[] {
  return tasks
    .filter(
      (task) =>
        task.todoListId === todoListId && dayOfTask(task, today) === date,
    )
    .sort(byPosition);
}

/**
 * Niet ingepland van één takenlijst: open taken zonder datum, plus open taken waarvan de datum
 * vóór `today` ligt, in één lijst. De oorspronkelijke `plannedDate` blijft op
 * de taak staan. Afgeronde taken rollen nooit door.
 */
export function unassignedTasks(
  tasks: readonly Task[],
  todoListId: string,
  today: string,
): Task[] {
  return tasks
    .filter(
      (task) =>
        task.todoListId === todoListId &&
        isOpen(task) &&
        dayOfTask(task, today) === null,
    )
    .sort(byPosition);
}
