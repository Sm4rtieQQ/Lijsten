/**
 * Datum- en tijdteksten van de Taken-sectie (LST-0041). Eigen NL-namen in
 * plaats van `Intl`: de korte vormen verschillen per ICU-versie ("dec." met
 * of zonder punt), en de dagkop moet overal hetzelfde ogen.
 */

const WEEKDAYS = ["zo", "ma", "di", "wo", "do", "vr", "za"] as const;
const MONTHS = [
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

/**
 * `YYYY-MM-DD` als korte dag, bv. `ma 7 dec`; met het jaar erachter als de
 * dag niet in het jaar van `today` valt. Gerekend op de kalenderdag (UTC), dus
 * zomertijd of de tijdzone verschuift de weekdag nooit.
 */
export function formatDayLabel(date: string, today: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const label = `${WEEKDAYS[weekday]} ${d} ${MONTHS[m - 1]}`;
  return date.slice(0, 4) === today.slice(0, 4) ? label : `${label} ${y}`;
}

const pad = (value: number): string => String(value).padStart(2, "0");

/** Lokale tijd `HH:MM` van een ISO-tijdstip; leeg als het geen tijdstip is. */
export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Lokaal tijdstip met jaar, bv. `ma 7 dec 2026, 14:05` (het taakdetail,
 * LST-0042). Leeg als het geen tijdstip is.
 */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const day = `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
  return `${day}, ${formatTime(iso)}`;
}
