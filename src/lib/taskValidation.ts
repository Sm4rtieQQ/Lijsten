/**
 * Validatie van taaktekst vóór het in de outbox gaat (LST-0039). Dezelfde
 * grenzen als de checks in `supabase/tasks.sql`, zodat de server een geldige
 * operatie nooit weigert (een weigering zou na drie keer geparkeerd worden).
 */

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
