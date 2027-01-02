import {
  browserStorage,
  dataKey,
  queueKey,
  taskQueueKey,
  tasksKey,
  todoListsKey,
  viewKey,
  type StorageBackend,
} from "./storage";
import { createId, isUuid } from "./utils";

/**
 * Eenmalige reparatie van lokale ids (LST-0054).
 *
 * Vóór LST-0054 gaf `createId` buiten een secure context (http op het LAN)
 * een id als `1796726846955-qzucqr43`. De server weigert die (`22P02`, alle
 * id-kolommen zijn `uuid`), dus zulke rijen staan alleen lokaal en hun
 * operaties blijven hangen of zijn geparkeerd. Deze functie geeft elk id dat
 * geen UUID is een nieuwe UUID, in de caches, beide wachtrijen en de laatst
 * bezochte pagina, met één gedeelde vertaling zodat elke verwijzing
 * (`listId`, `todoListId`, payloads, volgordes) meegaat.
 *
 * Idempotent: na één keer staat er geen niet-UUID-id meer, dus een tweede
 * keer schrijft niets. Een key die ontbreekt of geen geldige JSON is, wordt
 * overgeslagen. Eerst worden alle nieuwe waarden berekend, daarna pas
 * geschreven (alles of niets), en alleen de keys die echt veranderen.
 */

/**
 * Eventnaam in de diagnoselog (`lib/authLog.ts`) als de reparatie mislukt
 * (bv. een volle opslag). Geen ids of gegevens: alleen dat het gebeurde.
 */
export const ID_MIGRATION_FAILED = "ID_MIGRATION_FAILED";

/** Velden met één entiteit-id (`opId` hoort er bewust niet bij: alleen lokaal). */
const ID_FIELDS = new Set([
  "id",
  "listId",
  "itemId",
  "taskId",
  "todoListId",
  "fromTodoListId",
]);
/** Velden met een lijst van entiteit-ids. */
const ID_LIST_FIELDS = new Set([
  "listIds",
  "itemIds",
  "taskIds",
  "todoListIds",
  "waitForTaskIds",
]);

/** Pogingstatus van een outbox-entry; gaat terug naar "nog niet geprobeerd". */
const ATTEMPT_FIELDS = [
  "lastCode",
  "rejections",
  "refusedOnly",
  "parkedAt",
] as const;

type Json = unknown;

function parse(raw: string | null): Json {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw) as Json;
  } catch {
    return undefined;
  }
}

/** Loopt door elke id-waarde in `value` (in velden uit `ID_FIELDS`/`ID_LIST_FIELDS`). */
function visitIds(value: Json, visit: (id: string) => void): void {
  if (Array.isArray(value)) {
    for (const v of value) visitIds(v, visit);
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, v] of Object.entries(value)) {
    if (ID_FIELDS.has(key) && typeof v === "string") visit(v);
    else if (ID_LIST_FIELDS.has(key) && Array.isArray(v)) {
      for (const id of v) if (typeof id === "string") visit(id);
    } else visitIds(v, visit);
  }
}

/** Kopie van `value` met elk id uit `map` vervangen. */
function rewrite(value: Json, map: Map<string, string>): Json {
  if (Array.isArray(value)) return value.map((v) => rewrite(v, map));
  if (typeof value !== "object" || value === null) return value;
  const out: Record<string, Json> = {};
  for (const [key, v] of Object.entries(value)) {
    if (ID_FIELDS.has(key) && typeof v === "string") out[key] = map.get(v) ?? v;
    else if (ID_LIST_FIELDS.has(key) && Array.isArray(v)) {
      out[key] = v.map((id) =>
        typeof id === "string" ? (map.get(id) ?? id) : id,
      );
    } else out[key] = rewrite(v, map);
  }
  return out;
}

/**
 * Een wachtrij herschrijven. Een entry waarvan een id verandert, krijgt een
 * schone pogingstatus: de server weigerde hem om dat id (`22P02` is blijvend,
 * dus hij kan geparkeerd zijn), en met het nieuwe id moet hij gewoon weer
 * mee. Andere entries, ook geparkeerde met een andere oorzaak, blijven zoals
 * ze zijn.
 */
function rewriteQueue(queue: Json, map: Map<string, string>): Json {
  if (!Array.isArray(queue)) return queue;
  return queue.map((entry: Json) => {
    let touched = false;
    visitIds(entry, (id) => {
      if (map.has(id)) touched = true;
    });
    if (!touched || typeof entry !== "object" || entry === null) return entry;
    const next = rewrite(entry, map) as Record<string, Json>;
    next.attempts = 0;
    next.lastError = null;
    for (const field of ATTEMPT_FIELDS) delete next[field];
    return next;
  });
}

/**
 * Repareert de lokale ids van één gebruiker. Geeft het aantal vervangen ids
 * terug (0 = niets te doen, niets geschreven).
 */
export function migrateLocalIds(
  userId: string,
  backend: StorageBackend = browserStorage,
): number {
  const cacheKeys = [dataKey, tasksKey, todoListsKey].map((k) => k(userId));
  const queueKeys = [queueKey, taskQueueKey].map((k) => k(userId));
  const view = viewKey(userId);

  const stored = new Map<string, Json>();
  const originals = new Map<string, string>();
  for (const key of [...cacheKeys, ...queueKeys, view]) {
    const raw = backend.getItem(key);
    const value = parse(raw);
    if (value !== undefined && raw !== null) {
      stored.set(key, value);
      originals.set(key, raw);
    }
  }

  const map = new Map<string, string>();
  const collect = (id: string): void => {
    if (id !== "" && !isUuid(id) && !map.has(id)) map.set(id, createId());
  };
  for (const value of stored.values()) visitIds(value, collect);
  // Een open lijst staat als kale JSON-string (`saveView`).
  const viewValue = stored.get(view);
  if (typeof viewValue === "string") collect(viewValue);
  if (map.size === 0) return 0;

  const writes: Array<[string, string]> = [];
  for (const [key, value] of stored) {
    let next: Json;
    if (queueKeys.includes(key)) next = rewriteQueue(value, map);
    else if (typeof value === "string") next = map.get(value) ?? value;
    else next = rewrite(value, map);
    const raw = JSON.stringify(next);
    if (raw !== JSON.stringify(value)) writes.push([key, raw]);
  }
  // Alles of niets: de vertaling is willekeurig, dus een half geschreven
  // reparatie zou bij de volgende start een andere vertaling krijgen en
  // cache en wachtrij uit elkaar trekken. Lukt een write niet (bv. vol), dan
  // gaan de al geschreven keys terug naar hun oude waarde.
  const done: string[] = [];
  try {
    for (const [key, raw] of writes) {
      backend.setItem(key, raw);
      done.push(key);
    }
  } catch (error) {
    for (const key of done) backend.setItem(key, originals.get(key)!);
    throw error;
  }
  return map.size;
}
