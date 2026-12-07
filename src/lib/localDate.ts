/**
 * Kalenderdagen als `YYYY-MM-DD` (Postgres `date`), zoals de taken ze
 * gebruiken (`planned_date`, `completed_on`; LST-0039). Een dag is geen moment:
 * "vandaag" is altijd de lokale datum van het apparaat, nooit afgeleid uit
 * UTC. Rekenen gebeurt op de datum zelf (UTC-middernacht), zodat zomertijd
 * nooit een dag laat verspringen.
 */

const pad = (value: number): string => String(value).padStart(2, "0");

/** De lokale kalenderdag van `now` (standaard: nu) als `YYYY-MM-DD`. */
export function localDateString(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Is dit een bestaande kalenderdag in de vorm `YYYY-MM-DD`? */
export function isLocalDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

/** `date` plus `days` kalenderdagen (negatief = terug). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const result = new Date(Date.UTC(y, m - 1, d + days));
  return `${result.getUTCFullYear()}-${pad(result.getUTCMonth() + 1)}-${pad(
    result.getUTCDate(),
  )}`;
}

/**
 * Milliseconden tot de volgende lokale middernacht. Rekent op de kalender (de
 * lokale `Date`-constructor kent de zomertijd), dus een dag van 23 of 25 uur
 * telt goed; een vaste 24 uur zou een uur te vroeg of te laat afgaan.
 */
export function msUntilNextLocalDay(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return Math.max(1, next.getTime() - now.getTime());
}
