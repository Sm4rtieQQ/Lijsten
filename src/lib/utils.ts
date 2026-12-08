/**
 * Uniek id: altijd een UUID v4, want elke id-kolom op de server is `uuid`
 * (LST-0054). `crypto.randomUUID` bestaat alleen in een secure context
 * (https/localhost); op een http-adres op het LAN valt dit terug op
 * `crypto.getRandomValues`, dat er wel altijd is.
 */
export function createId(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // versie 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant RFC 4122
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Accepteert de `uuid`-kolom van Postgres dit id (canonieke vorm)? */
export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/**
 * Vergelijkt de ingevoerde titel met de werkelijke lijsttitel.
 *
 * Regel uit AGENTS.md §8.3: de vergelijking is **exact** en
 * **hoofdlettergevoelig**, na `trim()`. Dus "boodschappen" matcht niet met
 * "Boodschappen", maar "  Boodschappen  " wel.
 */
export function isExactTitleMatch(input: string, title: string): boolean {
  return input.trim() === title;
}

/**
 * Drag & drop: verplaatst `fromId` naar de plek van `toId`. Geeft `null` als er
 * niets te verplaatsen valt (zelfde id of onbekend id).
 */
export function moveId(
  ids: readonly string[],
  fromId: string,
  toId: string,
): string[] | null {
  if (fromId === toId) return null;
  const fromIndex = ids.indexOf(fromId);
  const toIndex = ids.indexOf(toId);
  if (fromIndex === -1 || toIndex === -1) return null;
  const next = [...ids];
  next.splice(fromIndex, 1);
  next.splice(toIndex, 0, fromId);
  return next;
}

/**
 * Zet `ids` om naar de entiteiten in die volgorde — alleen als het een
 * volledige permutatie is (elk id één keer) die ook echt iets verandert;
 * anders `null`. Voor lijsten, items en takenlijsten.
 */
export function reorderedBy<T extends { id: string }>(
  current: readonly T[],
  ids: readonly string[],
): T[] | null {
  if (new Set(ids).size !== ids.length) return null;
  const byId = new Map(current.map((entity) => [entity.id, entity]));
  const next = ids
    .map((id) => byId.get(id))
    .filter((entity): entity is T => entity !== undefined);
  if (next.length !== current.length) return null;
  if (next.every((entity, index) => entity.id === current[index]?.id)) {
    return null;
  }
  return next;
}
