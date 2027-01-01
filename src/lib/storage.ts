import type { List, Task, TodoList, TodoTab } from "../types/app";
import { isList, isTask, isTodoList } from "../types/app";
import { isOutboxEntryArray, type OutboxEntry } from "../types/sync";

/**
 * Per-gebruiker opslag in een `Storage`-achtige backend (default: localStorage).
 *
 * De backend is injecteerbaar zodat de logica in Node/tests verifieerbaar is.
 * Keys zijn ALTIJD per `userId` gescopeed (`lijstjes:data:<userId>`, enz.) —
 * een globale key met gebruikersdata bestaat bewust niet (fix voor het cross-user datalek, zie
 * AGENTS.md §11). Enige uitzondering buiten deze module: de auth-diagnoselog
 * (`lib/authLog.ts`), die geen gebruikersgegevens bevat.
 */

export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const browserStorage: StorageBackend = {
  getItem: (key) =>
    typeof localStorage !== "undefined" ? localStorage.getItem(key) : null,
  setItem: (key, value) => {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  },
  removeItem: (key) => {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  },
};

/** De opslag van het apparaat is vol; de schrijfactie is niet gebeurd (§7.5). */
export class StorageFullError extends Error {
  constructor(cause: unknown) {
    super("Local storage is full", { cause });
    this.name = "StorageFullError";
  }
}

/** Zo melden browsers een volle opslag (Firefox heeft een eigen naam). */
const FULL_ERROR_NAMES = ["QuotaExceededError", "NS_ERROR_DOM_QUOTA_REACHED"];

/**
 * Elke schrijfactie loopt hierlangs: een volle opslag wordt één herkenbare
 * fout, elke andere fout gaat ongewijzigd door.
 */
function write(backend: StorageBackend, key: string, value: string): void {
  try {
    backend.setItem(key, value);
  } catch (error) {
    const name = (error as { name?: unknown } | null)?.name;
    if (typeof name === "string" && FULL_ERROR_NAMES.includes(name)) {
      throw new StorageFullError(error);
    }
    throw error;
  }
}

/**
 * Voert `action` uit en zegt of de opslag vol was. Alleen die fout wordt hier
 * gevangen; elke andere komt gewoon naar buiten.
 */
export function storageWasFull(action: () => void): boolean {
  try {
    action();
    return false;
  } catch (error) {
    if (error instanceof StorageFullError) return true;
    throw error;
  }
}

const dataKey = (userId: string): string => `lijstjes:data:${userId}`;
const queueKey = (userId: string): string => `lijstjes:queue:${userId}`;
const syncMetaKey = (userId: string): string => `lijstjes:sync:${userId}`;
const viewKey = (userId: string): string => `lijstjes:view:${userId}`;
const todoTabKey = (userId: string): string => `lijstjes:todo-tab:${userId}`;
const flushLeaseKey = (userId: string): string =>
  `lijstjes:flush-lease:${userId}`;
/**
 * Taken (LST-0039): eigen keys, zodat een oudere app-versie ze nooit leest. In
 * de gedeelde lijstenwachtrij zou die een onbekend operatietype als verstuurd
 * weggooien; de taak-sync-meta zou hij bij elke flush overschrijven.
 */
const tasksKey = (userId: string): string => `lijstjes:tasks:${userId}`;
/**
 * Staat er alleen als de taken-cache is geschreven vóór de taken ooit zijn
 * opgehaald (LST-0077): de cache is dan niet volledig.
 */
const tasksPartialKey = (userId: string): string =>
  `lijstjes:tasks-partial:${userId}`;
const taskQueueKey = (userId: string): string =>
  `lijstjes:task-queue:${userId}`;
const taskSyncMetaKey = (userId: string): string =>
  `lijstjes:task-sync:${userId}`;
/**
 * Takenlijsten (LST-0050): een eigen cache-key. Hun operaties staan in de
 * taakwachtrij (`taskQueueKey`), zodat een lijst altijd vóór zijn taken
 * verstuurd wordt (FIFO).
 */
const todoListsKey = (userId: string): string =>
  `lijstjes:todo-lists:${userId}`;
/** De versie waarvan "Wat is er nieuw" hier het laatst gezien is (LST-0082). */
const whatsNewKey = (userId: string): string => `lijstjes:whats-new:${userId}`;

export interface SyncMeta {
  /** ISO-tijdstip van de laatste succesvolle sync, of null als nog nooit. */
  lastSyncedAt: string | null;
  /** Laatste foutmelding van een (poging tot) sync. */
  lastError: string | null;
}

function parseJson<T>(raw: string | null): T | null {
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Leest de lijsten-cache van één gebruiker. `null` = nog nooit opgeslagen. */
export function loadLists(
  userId: string,
  backend: StorageBackend = browserStorage,
): List[] | null {
  const parsed = parseJson<unknown>(backend.getItem(dataKey(userId)));
  if (parsed === null) return null;
  if (!Array.isArray(parsed)) return null;
  return parsed.every(isList) ? (parsed as List[]) : null;
}

export function saveLists(
  userId: string,
  lists: List[],
  backend: StorageBackend = browserStorage,
): void {
  write(backend, dataKey(userId), JSON.stringify(lists));
}

/** Leest de outbox van één gebruiker. `[]` = leeg. */
export function loadQueue(
  userId: string,
  backend: StorageBackend = browserStorage,
): OutboxEntry[] {
  const parsed = parseJson<unknown>(backend.getItem(queueKey(userId)));
  return isOutboxEntryArray(parsed) ? parsed : [];
}

export function saveQueue(
  userId: string,
  queue: OutboxEntry[],
  backend: StorageBackend = browserStorage,
): void {
  write(backend, queueKey(userId), JSON.stringify(queue));
}

/** Leest de taken-cache van één gebruiker. `null` = nog nooit opgeslagen. */
export function loadTasks(
  userId: string,
  backend: StorageBackend = browserStorage,
): Task[] | null {
  const parsed = parseJson<unknown>(backend.getItem(tasksKey(userId)));
  if (!Array.isArray(parsed)) return null;
  return parsed.every(isTask) ? (parsed as Task[]) : null;
}

export function saveTasks(
  userId: string,
  tasks: Task[],
  backend: StorageBackend = browserStorage,
): void {
  write(backend, tasksKey(userId), JSON.stringify(tasks));
}

/** Is de taken-cache geschreven vóór de taken ooit zijn opgehaald? */
export function loadTasksPartial(
  userId: string,
  backend: StorageBackend = browserStorage,
): boolean {
  return backend.getItem(tasksPartialKey(userId)) !== null;
}

export function saveTasksPartial(
  userId: string,
  partial: boolean,
  backend: StorageBackend = browserStorage,
): void {
  if (partial) write(backend, tasksPartialKey(userId), "true");
  else backend.removeItem(tasksPartialKey(userId));
}

/** Leest de takenlijsten-cache van één gebruiker. `null` = nog nooit opgeslagen. */
export function loadTodoLists(
  userId: string,
  backend: StorageBackend = browserStorage,
): TodoList[] | null {
  const parsed = parseJson<unknown>(backend.getItem(todoListsKey(userId)));
  if (!Array.isArray(parsed)) return null;
  return parsed.every(isTodoList) ? (parsed as TodoList[]) : null;
}

export function saveTodoLists(
  userId: string,
  todoLists: TodoList[],
  backend: StorageBackend = browserStorage,
): void {
  write(backend, todoListsKey(userId), JSON.stringify(todoLists));
}

/** Leest de taak-outbox van één gebruiker. `[]` = leeg. */
export function loadTaskQueue(
  userId: string,
  backend: StorageBackend = browserStorage,
): OutboxEntry[] {
  const parsed = parseJson<unknown>(backend.getItem(taskQueueKey(userId)));
  return isOutboxEntryArray(parsed) ? parsed : [];
}

export function saveTaskQueue(
  userId: string,
  queue: OutboxEntry[],
  backend: StorageBackend = browserStorage,
): void {
  write(backend, taskQueueKey(userId), JSON.stringify(queue));
}

export function loadSyncMeta(
  userId: string,
  backend: StorageBackend = browserStorage,
): SyncMeta {
  return readSyncMeta(syncMetaKey(userId), backend);
}

/** Sync-meta van de taakwachtrij (diagnose; de pill leest hem niet). */
export function loadTaskSyncMeta(
  userId: string,
  backend: StorageBackend = browserStorage,
): SyncMeta {
  return readSyncMeta(taskSyncMetaKey(userId), backend);
}

export function saveTaskSyncMeta(
  userId: string,
  meta: SyncMeta,
  backend: StorageBackend = browserStorage,
): void {
  write(backend, taskSyncMetaKey(userId), JSON.stringify(meta));
}

function readSyncMeta(key: string, backend: StorageBackend): SyncMeta {
  const parsed = parseJson<unknown>(backend.getItem(key));
  if (parsed !== null && typeof parsed === "object") {
    const m = parsed as Partial<SyncMeta>;
    if (typeof m.lastSyncedAt === "string" || m.lastSyncedAt === null) {
      return {
        lastSyncedAt: m.lastSyncedAt,
        lastError: typeof m.lastError === "string" ? m.lastError : null,
      };
    }
  }
  return { lastSyncedAt: null, lastError: null };
}

export function saveSyncMeta(
  userId: string,
  meta: SyncMeta,
  backend: StorageBackend = browserStorage,
): void {
  write(backend, syncMetaKey(userId), JSON.stringify(meta));
}

/** De twee secties van het beginscherm (LST-0041). */
export type Section = "lists" | "tasks";

/**
 * Laatst bezochte pagina: `listId` is de open lijst (alleen bij `lists`),
 * `todoListId` de open takenlijst (alleen bij `tasks`, LST-0051).
 */
interface StoredView {
  section: Section;
  listId: string | null;
  todoListId: string | null;
}

/**
 * Laatst bezochte pagina (AGENTS.md §8.13), per gebruiker. Het formaat blijft
 * leesbaar voor een oudere app-versie, die alleen een string als lijst-id
 * kent en al het andere als het overzicht leest:
 * - lijstenoverzicht: geen key;
 * - een open lijst: het id als JSON-string;
 * - Taken: `{"section":"tasks"}` (een versie van vóór LST-0041 landt op het
 *   overzicht);
 * - een open takenlijst: `{"section":"tasks","todoListId":"…"}` (een versie
 *   van LST-0041/0050 leest alleen de sectie en landt op Taken).
 */
export function loadView(
  userId: string,
  backend: StorageBackend = browserStorage,
): StoredView {
  const parsed = parseJson<unknown>(backend.getItem(viewKey(userId)));
  if (typeof parsed === "string") {
    return { section: "lists", listId: parsed, todoListId: null };
  }
  if (typeof parsed === "object" && parsed !== null) {
    const view = parsed as { section?: unknown; todoListId?: unknown };
    if (view.section === "tasks") {
      const todoListId =
        typeof view.todoListId === "string" && view.todoListId !== ""
          ? view.todoListId
          : null;
      return { section: "tasks", listId: null, todoListId };
    }
  }
  return { section: "lists", listId: null, todoListId: null };
}

export function saveView(
  userId: string,
  view: StoredView,
  backend: StorageBackend = browserStorage,
): void {
  if (view.section === "tasks") {
    const value = view.todoListId
      ? { section: "tasks", todoListId: view.todoListId }
      : { section: "tasks" };
    write(backend, viewKey(userId), JSON.stringify(value));
  } else if (view.listId === null) {
    backend.removeItem(viewKey(userId));
  } else {
    write(backend, viewKey(userId), JSON.stringify(view.listId));
  }
}

/**
 * De laatst gebruikte weergave van een takenlijst (LST-0088, AGENTS.md §8.13),
 * per gebruiker en voor al zijn takenlijsten. Een eigen key, zodat het formaat
 * van `viewKey` gelijk blijft. Ontbreekt hij, of staat er iets onbekends, dan
 * is het Per dag.
 */
export function loadTodoTab(
  userId: string,
  backend: StorageBackend = browserStorage,
): TodoTab {
  const parsed = parseJson<unknown>(backend.getItem(todoTabKey(userId)));
  return parsed === "overview" ? "overview" : "day";
}

export function saveTodoTab(
  userId: string,
  tab: TodoTab,
  backend: StorageBackend = browserStorage,
): void {
  write(backend, todoTabKey(userId), JSON.stringify(tab));
}

/**
 * Lease op het versturen van de outbox (terugval als Web Locks ontbreekt, zie
 * `lib/flushLock.ts`): welke instantie verstuurt nu, en tot wanneer geldt dat
 * als er geen verlenging komt.
 */
interface FlushLease {
  owner: string;
  /** Epoch-ms; daarna mag een andere instantie de lease overnemen. */
  expiresAt: number;
}

export function loadFlushLease(
  userId: string,
  backend: StorageBackend = browserStorage,
): FlushLease | null {
  const parsed = parseJson<unknown>(backend.getItem(flushLeaseKey(userId)));
  if (parsed === null || typeof parsed !== "object") return null;
  const lease = parsed as Partial<FlushLease>;
  return typeof lease.owner === "string" && typeof lease.expiresAt === "number"
    ? { owner: lease.owner, expiresAt: lease.expiresAt }
    : null;
}

export function saveFlushLease(
  userId: string,
  lease: FlushLease,
  backend: StorageBackend = browserStorage,
): void {
  write(backend, flushLeaseKey(userId), JSON.stringify(lease));
}

/** Geeft de lease vrij, maar alleen als `owner` hem nog heeft. */
export function releaseFlushLease(
  userId: string,
  owner: string,
  backend: StorageBackend = browserStorage,
): void {
  if (loadFlushLease(userId, backend)?.owner === owner) {
    backend.removeItem(flushLeaseKey(userId));
  }
}

/** De laatst geziene versie zoals opgeslagen; `null` = nog nooit. */
export function loadSeenVersion(
  userId: string,
  backend: StorageBackend = browserStorage,
): string | null {
  return backend.getItem(whatsNewKey(userId));
}

export function saveSeenVersion(
  userId: string,
  version: string,
  backend: StorageBackend = browserStorage,
): void {
  write(backend, whatsNewKey(userId), version);
}

/**
 * Wist alle per-user keys (data + outbox + sync-meta + pagina + weergave van
 * een takenlijst + lease, de drie taakkeys, de takenlijsten en de laatst
 * geziene versie). Wordt aangeroepen bij uitloggen.
 */
export function clearUserData(
  userId: string,
  backend: StorageBackend = browserStorage,
): void {
  backend.removeItem(dataKey(userId));
  backend.removeItem(queueKey(userId));
  backend.removeItem(syncMetaKey(userId));
  backend.removeItem(viewKey(userId));
  backend.removeItem(todoTabKey(userId));
  backend.removeItem(flushLeaseKey(userId));
  backend.removeItem(tasksKey(userId));
  backend.removeItem(tasksPartialKey(userId));
  backend.removeItem(taskQueueKey(userId));
  backend.removeItem(taskSyncMetaKey(userId));
  backend.removeItem(todoListsKey(userId));
  backend.removeItem(whatsNewKey(userId));
}

export {
  dataKey,
  queueKey,
  syncMetaKey,
  viewKey,
  todoTabKey,
  flushLeaseKey,
  tasksKey,
  tasksPartialKey,
  taskQueueKey,
  taskSyncMetaKey,
  todoListsKey,
  whatsNewKey,
};
