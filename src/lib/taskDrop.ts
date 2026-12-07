import { addDays } from "./localDate";
import { moveId } from "./utils";

/**
 * Wat een drop van een taak doet (LST-0043), puur en zonder DOM. Elke keuze
 * staat op één plek, zodat hij makkelijk om te zetten is (ontwerpkeuzes
 * A–E, goedgekeurd door Martin op 2026-12-07, docs/plans/LST-0043/PLAN.md).
 *
 * Zones in `TasksSection`: `day` (de getoonde dag), `unassigned` (Niet
 * ingepland), `prev` en `next` (de pijlen).
 */
export type TaskDropZone = "day" | "unassigned" | "prev" | "next";

/**
 * Keuze B: mag een open taak naar een dag vóór vandaag? Zo'n taak rolt meteen
 * door naar Niet ingepland (`was: …`). Uit: de pijl naar gisteren en een
 * verleden dag zijn geen doel om naartoe te verplaatsen.
 */
export const ALLOW_MOVE_TO_PAST_DAY = false;

/**
 * Keuze C: mag een afgeronde taak naar een ander blok of een pijl? Zijn plek
 * is de dag van afronden (§8.17). Uit: hij herschikt alleen binnen zijn dag.
 */
export const ALLOW_MOVE_COMPLETED = false;

export type TaskDropAction =
  /** Nieuwe volgorde binnen het eigen blok: `reorderTasks`. */
  | { kind: "reorder"; ids: string[] }
  /** Naar het andere blok: `moveTask` (datum + volgorde van het doelblok). */
  | { kind: "move"; plannedDate: string | null; orderIds: string[] }
  /** Op een pijl: `moveTaskToDate`, achteraan die dag. */
  | { kind: "date"; date: string };

export interface TaskDropInput {
  taskId: string;
  completed: boolean;
  plannedDate: string | null;
  zone: string;
  /** De rij waar hij boven hangt; `null` = achteraan in de zone. */
  overId: string | null;
  dayIds: readonly string[];
  unassignedIds: readonly string[];
  shownDate: string;
  today: string;
}

/** Vóór `overId` invoegen, of achteraan zonder rij. */
function insert(
  ids: readonly string[],
  id: string,
  overId: string | null,
): string[] {
  const index = overId === null ? -1 : ids.indexOf(overId);
  const rest = ids.filter((other) => other !== id);
  if (index < 0) return [...rest, id];
  return [...rest.slice(0, index), id, ...rest.slice(index)];
}

/** Binnen het eigen blok: op de plek van de rij (`moveId`) of achteraan. */
function reorder(
  ids: readonly string[],
  id: string,
  overId: string | null,
): TaskDropAction | null {
  const next =
    overId === null
      ? [...ids.filter((other) => other !== id), id]
      : moveId(ids, id, overId);
  if (!next || next.every((other, index) => other === ids[index])) return null;
  return { kind: "reorder", ids: next };
}

/** Is `date` een geldige nieuwe plandag (keuze B)? */
function dateAllowed(date: string, today: string): boolean {
  return ALLOW_MOVE_TO_PAST_DAY || date >= today;
}

/**
 * De actie van een drop, of `null` als dit doel hem niet aanneemt (dan licht
 * het ook niet op).
 */
export function planTaskDrop(input: TaskDropInput): TaskDropAction | null {
  const { taskId, zone, overId, dayIds, unassignedIds } = input;
  const inDay = dayIds.includes(taskId);
  const inUnassigned = unassignedIds.includes(taskId);
  const canLeave = !input.completed || ALLOW_MOVE_COMPLETED;

  switch (zone) {
    case "day":
      if (inDay) return reorder(dayIds, taskId, overId);
      if (!canLeave || !dateAllowed(input.shownDate, input.today)) return null;
      return {
        kind: "move",
        plannedDate: input.shownDate,
        orderIds: insert(dayIds, taskId, overId),
      };
    case "unassigned":
      if (inUnassigned) return reorder(unassignedIds, taskId, overId);
      if (!canLeave) return null;
      return {
        kind: "move",
        plannedDate: null,
        orderIds: insert(unassignedIds, taskId, overId),
      };
    case "prev":
    case "next": {
      if (!canLeave) return null;
      const date = addDays(input.shownDate, zone === "prev" ? -1 : 1);
      if (!dateAllowed(date, input.today) || date === input.plannedDate) {
        return null;
      }
      return { kind: "date", date };
    }
    default:
      return null;
  }
}
