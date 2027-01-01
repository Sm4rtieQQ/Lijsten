import type { Task } from "../types/app";

/**
 * Het aantal open taken per takenlijst, met de tekst erbij: één bron voor de
 * kaart in het takenoverzicht en de pagina van de takenlijst (§8.18).
 */
export function countOpenTasks(tasks: readonly Task[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const task of tasks) {
    if (task.completedAt !== null) continue;
    counts.set(task.todoListId, (counts.get(task.todoListId) ?? 0) + 1);
  }
  return counts;
}

export function openTasksText(count: number): string {
  if (count === 0) return "Geen open taken";
  return count === 1 ? "1 open taak" : `${count} open taken`;
}
