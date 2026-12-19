/**
 * Datum- en tijdteksten van de Taken-sectie (LST-0041). Eigen vormen in
 * plaats van `Intl`: de uitvoer verschilt per ICU-versie en per apparaat, en
 * een datum moet overal hetzelfde ogen. Vormen (Martin, LST-0051):
 * - dagkop: `Maandag` met daaronder `07-12` (`formatDayHeader`);
 * - doorgerold: `was: 04-12` (`formatShortDay`, de dag van de dagkop);
 * - datumveld: `07/12/2026` (`formatDate`), tijdstip `07/12/2026, 14:05`.
 * Een dag buiten het jaar van vandaag krijgt het jaar: `07-12-2025`.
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

/** `07-12`, met `-2025` erachter als de dag niet in het jaar van `today` valt. */
function shortDay(
  { y, m, d }: { y: number; m: number; d: number },
  today: string,
): string {
  const label = `${pad(d)}-${pad(m)}`;
  const year = String(y).padStart(4, "0");
  return year === today.slice(0, 4) ? label : `${label}-${year}`;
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
    weekday: name.charAt(0).toUpperCase() + name.slice(1),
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
