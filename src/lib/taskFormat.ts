/**
 * Datum- en tijdteksten van de Taken-sectie (LST-0041). Eigen NL-namen in
 * plaats van `Intl`: de uitvoer verschilt per ICU-versie en per apparaat, en
 * een datum moet overal hetzelfde ogen. Volledige namen (Martin, LST-0051):
 * `maandag 7 december`. Alle taakdatums lopen via `formatDay`.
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

/** De gedeelde vorm: `maandag 7 december`, met `2026` erachter als `withYear`. */
function formatDay(
  year: number,
  monthIndex: number,
  day: number,
  weekday: number,
  withYear: boolean,
): string {
  const label = `${WEEKDAYS[weekday]} ${day} ${MONTHS[monthIndex]}`;
  return withYear ? `${label} ${year}` : label;
}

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

/**
 * `YYYY-MM-DD` als dag, bv. `maandag 7 december`; met het jaar erachter als
 * de dag niet in het jaar van `today` valt. Gerekend op de kalenderdag (UTC),
 * dus zomertijd of de tijdzone verschuift de weekdag nooit.
 */
export function formatDayLabel(date: string, today: string): string {
  const parsed = parseDate(date);
  if (!parsed) return date;
  const { y, m, d, weekday } = parsed;
  return formatDay(
    y,
    m - 1,
    d,
    weekday,
    date.slice(0, 4) !== today.slice(0, 4),
  );
}

/**
 * `YYYY-MM-DD` altijd met jaar, bv. `maandag 7 december 2026` (het datumveld
 * van het taakdetail). Leeg bij geen of een ongeldige datum.
 */
export function formatFullDate(date: string): string {
  const parsed = parseDate(date);
  if (!parsed) return "";
  const { y, m, d, weekday } = parsed;
  return formatDay(y, m - 1, d, weekday, true);
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** Lokale tijd `HH:MM` van een ISO-tijdstip; leeg als het geen tijdstip is. */
export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Lokaal tijdstip met jaar, bv. `maandag 7 december 2026, 14:05` (het
 * taakdetail, LST-0042). Leeg als het geen tijdstip is.
 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = formatDay(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    date.getDay(),
    true,
  );
  return `${day}, ${formatTime(iso)}`;
}
