import type { ListItem, Task, TodoList } from "./app";

/**
 * Outbox-operaties (discriminated union).
 *
 * De server wordt UITSLUITEND geschreven vanuit deze outbox, in FIFO-volgorde.
 * Deze types zijn ook de basis voor de sync-status: een entry met
 * `attempts > 0` of `lastError` is gefaald en wordt met backoff opnieuw
 * geprobeerd (`hasFailed`; een lege `lastError` is geen fout, zie `SENDING`).
 * Een entry met `parkedAt` is geparkeerd (#10): de server weigerde
 * hem blijvend; hij blijft bewaard maar houdt de rest niet meer op. Zie
 * `src/lib/sync.ts`.
 */
export type OutboxEntry = ListOutboxEntry | TaskOutboxEntry;

/** Operaties op lijsten en items: de wachtrij `lijstjes:queue:<userId>`. */
type ListOutboxEntry =
  | CreateListOp
  | UpdateListOp
  | DeleteListOp
  | CreateItemOp
  | UpdateItemOp
  | DeleteItemOp
  | ReorderListsOp
  | ReorderItemsOp;

/**
 * Operaties op taken (LST-0039) en takenlijsten (LST-0050): een **eigen**
 * wachtrij (`lijstjes:task-queue:<userId>`). Een uitgebrachte versie (t/m
 * 1.5.1) leest die nooit; in de gedeelde lijstenwachtrij zou hij een onbekend
 * type als verstuurd weggooien. Elke versie die deze wachtrij wél leest
 * (LST-0039 en later) parkeert een onbekend type in plaats van hem weg te
 * gooien. Zo gaat `todo_list.create` altijd vóór de `task.create` van een
 * taak in die lijst (FIFO).
 */
type TaskOutboxEntry =
  | CreateTaskOp
  | UpdateTaskOp
  | DeleteTaskOp
  | ReorderTasksOp
  | CreateTodoListOp
  | UpdateTodoListOp
  | DeleteTodoListOp
  | ReorderTodoListsOp;

/** Welke wachtrij: lijsten en items, of taken. */
export type QueueKind = "lists" | "tasks";

interface OutboxEntryBase {
  /** Uniek id van de operatie (geen id van de entiteit zelf). */
  opId: string;
  createdAt: string;
  attempts: number;
  /** Ook het merkteken van een create of verhuizing die weggaat (`SENDING`). */
  lastError: string | null;
  /**
   * Postgres/PostgREST-foutcode van de laatste mislukte poging (bv. `23503`),
   * alleen voor diagnose; nooit tonen (§7.5). Ontbreekt in oudere wachtrijen.
   */
  lastCode?: string | null;
  /**
   * Zoveel keer op rij weigerde de server deze operatie blijvend (#10); een
   * tijdelijke fout zet hem terug op 0. Bij `PARK_AFTER_ATTEMPTS` wordt hij
   * geparkeerd. Ontbreekt in oudere wachtrijen (= 0).
   */
  rejections?: number;
  /**
   * Alleen bij een `task.create`: de server weigerde élke poging, dus de taak is
   * zeker niet aangekomen (LST-0114). Ontbreekt = onbekend, ook in oudere
   * wachtrijen.
   */
  refusedOnly?: true | undefined;
  /**
   * ISO-tijdstip waarop de operatie geparkeerd werd (#10): de server weigerde
   * hem blijvend. Hij blijft bewaard (tot de gebruiker verwijdert waar hij over
   * gaat), gaat niet meer automatisch opnieuw en houdt de rest van de wachtrij
   * niet op. Ontbreekt = niet geparkeerd.
   */
  parkedAt?: string;
}

interface CreateListOp extends OutboxEntryBase {
  type: "list.create";
  listId: string;
  title: string;
}

interface UpdateListOp extends OutboxEntryBase {
  type: "list.update";
  listId: string;
  title: string;
}

interface DeleteListOp extends OutboxEntryBase {
  type: "list.delete";
  listId: string;
}

interface CreateItemOp extends OutboxEntryBase {
  type: "item.create";
  item: ListItem;
}

interface UpdateItemOp extends OutboxEntryBase {
  type: "item.update";
  item: ListItem;
}

interface DeleteItemOp extends OutboxEntryBase {
  type: "item.delete";
  itemId: string;
  listId: string;
}

interface ReorderListsOp extends OutboxEntryBase {
  type: "list.reorder";
  listIds: string[];
}

interface ReorderItemsOp extends OutboxEntryBase {
  type: "item.reorder";
  listId: string;
  itemIds: string[];
}

export interface CreateTaskOp extends OutboxEntryBase {
  type: "task.create";
  task: Task;
}

/** Schrijft de hele (bewerkbare) rij: naam, beschrijving, datum, volgorde en afvinken. */
interface UpdateTaskOp extends OutboxEntryBase {
  type: "task.update";
  task: Task;
  /**
   * De takenlijst waar de taak vóór deze wijziging in stond, ook als hij daar
   * blijft. Zo is een verhuizing te onderscheiden van een andere wijziging
   * (LST-0093), en gaat de wijziging weg (LST-0070), dan staat hij op de server
   * nog daar (`keepTasksOnServer`). Ontbreekt in oudere wachtrijen = onbekend.
   */
  fromTodoListId?: string | undefined;
}

interface DeleteTaskOp extends OutboxEntryBase {
  type: "task.delete";
  taskId: string;
}

/**
 * Zet `position` van precies deze taken op hun index (`reorder_tasks`). Een
 * deel van de taken van één takenlijst (bv. één dag of Niet ingepland).
 */
interface ReorderTasksOp extends OutboxEntryBase {
  type: "task.reorder";
  /** De takenlijst van al deze taken (LST-0050). */
  todoListId: string;
  taskIds: string[];
}

/** Maakt een takenlijst aan (LST-0050), met de tijden van het apparaat. */
interface CreateTodoListOp extends OutboxEntryBase {
  type: "todo_list.create";
  todoList: TodoList;
}

/** Schrijft titel en `updatedAt` van een takenlijst. */
interface UpdateTodoListOp extends OutboxEntryBase {
  type: "todo_list.update";
  todoList: TodoList;
}

/** Verwijdert een takenlijst; de server verwijdert zijn taken mee (cascade). */
interface DeleteTodoListOp extends OutboxEntryBase {
  type: "todo_list.delete";
  todoListId: string;
  /**
   * Taken met een wachtende create/update op het moment van verwijderen (bv.
   * een verhuizing uit deze lijst). Is er daarvan een geparkeerd, dan wacht
   * de delete erachter: anders verwijdert de cascade een taak die op de
   * server nog in deze lijst staat. Een taak met een wachtende `task.delete`
   * staat er niet bij (LST-0093). Ontbreekt = nergens op wachten.
   */
  waitForTaskIds?: string[];
}

/** Zet `position` van de takenlijsten op hun index (`reorder_todo_lists`). */
interface ReorderTodoListsOp extends OutboxEntryBase {
  type: "todo_list.reorder";
  todoListIds: string[];
}

/**
 * Een outbox-operatie zonder de automatisch toegevoegde base-velden.
 * Gebruikt door code die een operatie aanmaakt (zie `useLists.enqueue`).
 */
export type OutboxOpPayload =
  | Omit<CreateListOp, keyof OutboxEntryBase>
  | Omit<UpdateListOp, keyof OutboxEntryBase>
  | Omit<DeleteListOp, keyof OutboxEntryBase>
  | Omit<CreateItemOp, keyof OutboxEntryBase>
  | Omit<UpdateItemOp, keyof OutboxEntryBase>
  | Omit<DeleteItemOp, keyof OutboxEntryBase>
  | Omit<ReorderListsOp, keyof OutboxEntryBase>
  | Omit<ReorderItemsOp, keyof OutboxEntryBase>
  | TaskOpPayload;

/** Een operatie uit de taakwachtrij zonder de base-velden (`useTasks`, `useTodoLists`). */
export type TaskOpPayload =
  | Omit<CreateTaskOp, keyof OutboxEntryBase>
  | Omit<UpdateTaskOp, keyof OutboxEntryBase>
  | Omit<DeleteTaskOp, keyof OutboxEntryBase>
  | Omit<ReorderTasksOp, keyof OutboxEntryBase>
  | Omit<CreateTodoListOp, keyof OutboxEntryBase>
  | Omit<UpdateTodoListOp, keyof OutboxEntryBase>
  | Omit<DeleteTodoListOp, keyof OutboxEntryBase>
  | Omit<ReorderTodoListsOp, keyof OutboxEntryBase>;

/**
 * Een create, of een taak die van lijst wisselt (LST-0118), die verstuurd wordt
 * (LST-0109). Het staat in de opgeslagen wachtrij vóórdat het request weggaat:
 * gaat de app dan dicht, dan is niet bekend of de operatie is aangekomen. Een
 * lege `lastError`, omdat die korter is dan `null`: het merkteken past dus ook
 * als de opslag vol is. Geen fout; lees het alleen via `hasFailed`,
 * `mayHaveArrived` en `hasSendingMark`.
 */
export const SENDING: Pick<OutboxEntry, "lastError"> = { lastError: "" };

/** Haalt `SENDING` weer weg: de server heeft de operatie zeker niet. */
export const NOT_SENT: Pick<OutboxEntry, "lastError"> = { lastError: null };

/**
 * Een pull waarvan het antwoord is weggegooid (of niet eens gevraagd), omdat
 * er intussen lokaal iets wijzigde (LST-0080). Geen fout, maar er is ook niets
 * binnengekomen: `useSync` haalt het later alsnog op.
 */
export const PULL_DROPPED = Symbol("pull dropped");

/** Een NL-foutmelding, `null` (binnen, of niets te halen) of weggegooid. */
export type PullResult = string | null | typeof PULL_DROPPED;

/** Bepaalt of een entry gefaald is en dus in de UI als "fout" telt. */
export function hasFailed(entry: OutboxEntry): boolean {
  return mayHaveArrived(entry) && !isSending(entry);
}

/**
 * Kan deze operatie al op de server staan: gefaald (bv. een timeout), of een
 * create of verhuizing die verstuurd werd toen de app dichtging? Dan nooit
 * samenvoegen, en alleen schrappen als het item of de taak daarna verwijderd is,
 * of als de server een taak weigerde en er een latere wijziging van is
 * (`compactOutbox`, §7.3).
 */
export function mayHaveArrived(entry: OutboxEntry): boolean {
  return entry.attempts > 0 || entry.lastError !== null;
}

/** Draagt deze operatie `SENDING`, ook bij een herhaling (`attempts` > 0)? */
export function hasSendingMark(
  entry: Partial<Pick<OutboxEntry, "lastError">>,
): boolean {
  return entry.lastError === SENDING.lastError;
}

function isSending(entry: OutboxEntry): boolean {
  return entry.attempts === 0 && hasSendingMark(entry);
}

/** Is deze operatie geparkeerd (blijvend geweigerd, #10)? */
export function isParked(entry: OutboxEntry): boolean {
  return typeof entry.parkedAt === "string";
}

function isOutboxEntry(value: unknown): value is OutboxEntry {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.opId === "string" &&
    typeof v.createdAt === "string" &&
    typeof v.attempts === "number" &&
    (typeof v.lastError === "string" || v.lastError === null) &&
    (v.lastCode === undefined ||
      v.lastCode === null ||
      typeof v.lastCode === "string") &&
    (v.rejections === undefined || typeof v.rejections === "number") &&
    (v.refusedOnly === undefined || v.refusedOnly === true) &&
    (v.parkedAt === undefined || typeof v.parkedAt === "string") &&
    typeof v.type === "string"
  );
}

export function isOutboxEntryArray(value: unknown): value is OutboxEntry[] {
  return Array.isArray(value) && value.every(isOutboxEntry);
}
