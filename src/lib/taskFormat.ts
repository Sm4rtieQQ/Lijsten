import { openTasksText } from "./openTasks";

/**
 * Datum- en tijdteksten van de Taken-sectie (LST-0041). Eigen vormen in
 * plaats van `Intl`: de uitvoer verschilt per ICU-versie en per apparaat, en
 * een datum moet overal hetzelfde ogen. Vormen (de eigenaar, LST-0051):
 * - dagkop: `Maandag` met daaronder `07-12` (`formatDayHeader`);
 * - doorgerold: `was: 04-12` (`formatShortDay`, de dag van de dagkop);
 * - datumveld: `07/12/2026` (`formatDate`), tijdstip `07/12/2026, 14:05`.
 * Een dag buiten het jaar van vandaag krijgt het jaar: `07-12-2025`.
 *
 * De kalender (LST-0084) schrijft maanden als woorden: `28 dec – 31 jan`,
 * `woensdag 30 december`. "Per dag" houdt `07-12`.
 */

const WEEKDAYS = [
  "zondag",
  "maandag",
  "dinsdag",
  "woensdag",
  "donderdag",
  "vrijdag",
  "zaterdag",
] as const;

/** De kolomkoppen van de kalender; de week begint op maandag. */
export const WEEKDAYS_SHORT = [
  "ma",
  "di",
  "wo",
  "do",
  "vr",
  "za",
  "zo",
] as const;

const MONTHS = [
  "januari",
  "februari",
  "maart",
  "april",
  "mei",
  "juni",
  "juli",
  "augustus",
  "september",
  "oktober",
  "november",
  "december",
] as const;

const MONTHS_SHORT = [
  "jan",
  "feb",
  "mrt",
  "apr",
  "mei",
  "jun",
  "jul",
  "aug",
  "sep",
  "okt",
  "nov",
  "dec",
] as const;

const pad = (value: number): string => String(value).padStart(2, "0");

/** `YYYY-MM-DD` als kalenderdag; `null` als het geen geldige datum is. */
function parseDate(
  date: string,
): { y: number; m: number; d: number; weekday: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  // `setUTCFullYear`, niet `Date.UTC`: die maakt van jaar 0–99 1900–1999.
  const utc = new Date(0);
  utc.setUTCFullYear(y, m - 1, d);
  if (utc.getUTCMonth() !== m - 1 || utc.getUTCDate() !== d) return null;
  return { y, m, d, weekday: utc.getUTCDay() };
}

/** Het jaar als tekst als het niet het jaar van `today` is, anders leeg. */
function otherYear(y: number, today: string): string {
  const year = String(y).padStart(4, "0");
  return year === today.slice(0, 4) ? "" : year;
}

/** `07-12`, met `-2025` erachter als de dag niet in het jaar van `today` valt. */
function shortDay(
  { y, m, d }: { y: number; m: number; d: number },
  today: string,
): string {
  const label = `${pad(d)}-${pad(m)}`;
  const year = otherYear(y, today);
  return year ? `${label}-${year}` : label;
}

/** Met een hoofdletter vooraan: `woensdag 30 december` wordt `Woensdag 30 december`. */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * De dagkop in twee regels: `{ weekday: "Maandag", day: "07-12" }`. Gerekend
 * op de kalenderdag (UTC), dus zomertijd of de tijdzone verschuift de weekdag
 * nooit. Een ongeldige datum geeft zichzelf als `day` en geen weekdag.
 */
export function formatDayHeader(
  date: string,
  today: string,
): { weekday: string; day: string } {
  const parsed = parseDate(date);
  if (!parsed) return { weekday: "", day: date };
  const name = WEEKDAYS[parsed.weekday] ?? "";
  return {
    weekday: capitalize(name),
    day: shortDay(parsed, today),
  };
}

/** De dag zoals onder de dagkop: `07-12` (met jaar buiten dit jaar). */
export function formatShortDay(date: string, today: string): string {
  const parsed = parseDate(date);
  return parsed ? shortDay(parsed, today) : date;
}

/**
 * De dag in een zin of toegankelijke naam: `maandag 07-12`, bv.
 * `Nieuwe taak voor maandag 07-12`.
 */
export function formatDayLabel(date: string, today: string): string {
  const parsed = parseDate(date);
  if (!parsed) return date;
  return `${WEEKDAYS[parsed.weekday]} ${shortDay(parsed, today)}`;
}

/**
 * `YYYY-MM-DD` als `07/12/2026` (het datumveld van het taakdetail), welke
 * taal het apparaat ook heeft. Leeg bij geen of een ongeldige datum.
 */
export function formatDate(date: string): string {
  const parsed = parseDate(date);
  if (!parsed) return "";
  const { y, m, d } = parsed;
  return `${pad(d)}/${pad(m)}/${String(y).padStart(4, "0")}`;
}

/** Lokale tijd `HH:MM` van een ISO-tijdstip; leeg als het geen tijdstip is. */
export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Lokaal tijdstip, bv. `07/12/2026, 14:05` (het taakdetail, LST-0042): de
 * vorm van het datumveld plus de tijd. Leeg als het geen tijdstip is.
 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  return `${day}, ${formatTime(iso)}`;
}

/**
 * De titel boven de kalender: `28 dec – 31 jan`. Een datum buiten dit jaar
 * krijgt het jaar (`28 dec – 31 jan 2027`, `28 dec 2026 – 31 jan`); vallen
 * beide in hetzelfde andere jaar, dan staat het er één keer, achteraan.
 */
export function formatCalendarRange(
  start: string,
  end: string,
  today: string,
): string {
  const from = parseDate(start);
  const to = parseDate(end);
  if (!from || !to) return `${start} – ${end}`;
  const startYear = from.y === to.y ? "" : otherYear(from.y, today);
  const endYear = otherYear(to.y, today);
  const startText = `${from.d} ${MONTHS_SHORT[from.m - 1]}`;
  const endText = `${to.d} ${MONTHS_SHORT[to.m - 1]}`;
  return `${startText}${startYear && ` ${startYear}`} – ${endText}${endYear && ` ${endYear}`}`;
}

/** De tekst in een dagvak: `30`, of `1 jan` op de eerste van een maand. */
export function formatCalendarCell(date: string): string {
  const parsed = parseDate(date);
  if (!parsed) return date;
  const { m, d } = parsed;
  return d === 1 ? `1 ${MONTHS_SHORT[m - 1]}` : String(d);
}

/** De gekozen dag: `woensdag 30 december`, met jaar buiten dit jaar. */
export function formatCalendarDay(date: string, today: string): string {
  const parsed = parseDate(date);
  if (!parsed) return date;
  const { y, m, d, weekday } = parsed;
  const label = `${WEEKDAYS[weekday]} ${d} ${MONTHS[m - 1]}`;
  const year = otherYear(y, today);
  return year ? `${label} ${year}` : label;
}

/**
 * De naam van een dagvak voor de schermlezer:
 * `woensdag 30 december, 3 open taken, 2 afgerond`. Een aantal van nul blijft
 * weg; zijn beide nul, dan `geen taken`.
 */
export function formatCalendarDayLabel(
  date: string,
  today: string,
  open: number,
  done: number,
): string {
  const parts = [formatCalendarDay(date, today)];
  if (open > 0) parts.push(openTasksText(open));
  if (done > 0) parts.push(`${done} afgerond`);
  if (parts.length === 1) parts.push("geen taken");
  return parts.join(", ");
}

/**
 * De naam van de brede knop voor de schermlezer: `Niet ingepland, 4 taken`.
 * `null`: het aantal is onbekend, dan alleen `Niet ingepland` (LST-0077).
 */
export function formatUnassignedLabel(count: number | null): string {
  if (count === null) return "Niet ingepland";
  if (count === 0) return "Niet ingepland, geen taken";
  return `Niet ingepland, ${count === 1 ? "1 taak" : `${count} taken`}`;
}
