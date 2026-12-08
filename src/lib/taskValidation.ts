/**
 * Validatie van taaktekst vóór het in de outbox gaat (LST-0039). Dezelfde
 * grenzen als de checks in `supabase/tasks.sql`, zodat de server een geldige
 * operatie nooit weigert (een weigering zou na drie keer geparkeerd worden).
 */

import { MAX_TITLE_LENGTH } from "./titleSize";

export const TASK_NAME_MAX = 160;
export const TASK_DESCRIPTION_MAX = 2000;

export const TASK_NAME_REQUIRED = "Geef de taak een naam.";
export const TASK_NAME_TOO_LONG = `De naam mag hooguit ${TASK_NAME_MAX} tekens hebben.`;
export const TASK_DESCRIPTION_TOO_LONG = `De beschrijving mag hooguit ${TASK_DESCRIPTION_MAX} tekens hebben.`;

export type Normalized<T> =
  { ok: true; value: T } | { ok: false; error: string };

/** Aantal tekens zoals Postgres `char_length` ze telt (code points). */
function charLength(value: string): number {
  return [...value].length;
}

/** Getrimde naam van 1 tot en met 160 tekens. */
export function normalizeTaskName(name: string): Normalized<string> {
  const value = name.trim();
  if (!value) return { ok: false, error: TASK_NAME_REQUIRED };
  if (charLength(value) > TASK_NAME_MAX) {
    return { ok: false, error: TASK_NAME_TOO_LONG };
  }
  return { ok: true, value };
}

/**
 * Titel van een lijstje én van een takenlijst (LST-0060): één normalizer,
 * dezelfde grens als de `maxlength` van het veld (24, `MAX_TITLE_LENGTH`) en
 * dezelfde lengtemelding (de melding voor een lege naam noemt het soort). De database-check blijft 60 (`lists.title`), zodat oude
 * langere titels en oudere app-versies blijven werken.
 */
export const LIST_TITLE_MAX = MAX_TITLE_LENGTH;
export const LIST_TITLE_REQUIRED = "Geef het lijstje een naam.";
export const TODO_LIST_TITLE_REQUIRED = "Geef de takenlijst een naam.";
export const LIST_TITLE_TOO_LONG = `De naam mag hooguit ${LIST_TITLE_MAX} tekens hebben.`;

/**
 * Getrimde titel van 1 tot en met 24 tekens. Heeft het lijstje al een oudere,
 * langere titel (`current`, tot 60 tekens), dan mag een hernoeming daar niet
 * langer dan uitkomen: een typefout herstellen of inkorten blijft kunnen.
 */
export function normalizeListTitle(
  title: string,
  kind: "list" | "todo",
  current?: string,
): Normalized<string> {
  const value = title.trim();
  if (!value) {
    return {
      ok: false,
      error: kind === "todo" ? TODO_LIST_TITLE_REQUIRED : LIST_TITLE_REQUIRED,
    };
  }
  const max = Math.max(LIST_TITLE_MAX, current ? charLength(current) : 0);
  if (charLength(value) > max) {
    return { ok: false, error: LIST_TITLE_TOO_LONG };
  }
  return { ok: true, value };
}

/** Getrimde beschrijving van hooguit 2000 tekens; leeg wordt `null`. */
export function normalizeTaskDescription(
  description: string | null | undefined,
): Normalized<string | null> {
  const value = (description ?? "").trim();
  if (!value) return { ok: true, value: null };
  if (charLength(value) > TASK_DESCRIPTION_MAX) {
    return { ok: false, error: TASK_DESCRIPTION_TOO_LONG };
  }
  return { ok: true, value };
}

export const TASK_DATE_INVALID = "Kies een geldige datum.";
export const TASK_POSITION_INVALID = "Deze plek in de lijst kan niet.";
/** Een taak hoort altijd bij een takenlijst (LST-0050, `tasks.todo_list_id`). */
export const TASK_LIST_REQUIRED = "Kies een takenlijst voor de taak.";
