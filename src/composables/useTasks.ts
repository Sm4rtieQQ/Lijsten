import { ref, shallowRef, type Ref } from "vue";

import { NETWORK_ERROR, SYNC_GENERIC_ERROR } from "../lib/errorMessages";
import { isLocalDate, localDateString } from "../lib/localDate";
import {
  createOutboxEntry,
  deletedTaskIds,
  pinnedKeys,
  wasRefused,
} from "../lib/outbox";
import { mergeTasks } from "../lib/pullMerge";
import { isReadable, replayTasks } from "../lib/replayQueue";
import {
  browserStorage,
  loadTaskQueue,
  loadTasks,
  loadTasksPartial,
  saveTaskQueue,
  saveTasks,
  saveTasksPartial,
  storageWasFull,
} from "../lib/storage";
import { supabase } from "../lib/supabase";
import { pullTasksForDay, pullTasksFromServer } from "../lib/sync";
import {
  TASK_DATE_INVALID,
  TASK_LIST_REQUIRED,
  TASK_POSITION_INVALID,
  normalizeTaskDescription,
  normalizeTaskName,
} from "../lib/taskValidation";
import { inTaskWindow, taskWindowStart } from "../lib/taskWindow";
import type { Task } from "../types/app";
import {
  PULL_DROPPED,
  type OutboxEntry,
  type PullResult,
  type TaskOpPayload,
} from "../types/sync";
import { todoLists } from "./todoListState";
import { createId } from "../lib/utils";
import {
  getSyncUser,
  markDirty,
  onSyncUserChange,
  registerPuller,
} from "./useSync";

/**
 * Taken: state + acties via de taak-outbox (LST-0039, singleton-state). Geen
 * UI; de schermen komen in LST-0040 en verder.
 *
 * - Cache en outbox per `userId`, in eigen keys (`lijstjes:tasks:<userId>`,
 *   `lijstjes:task-queue:<userId>`, §7.1). De gebruiker komt uit `useSync`
 *   (`onSyncUserChange`), dus `App.vue` hoeft niets extra's aan te roepen;
 *   uitloggen wist de keys via `clearUserData`.
 * - Het apparaat zet alle tijden: `createdAt`/`updatedAt` bij elke wijziging,
 *   en bij afvinken `completedAt` (ISO) plus `completedOn` (de lokale datum,
 *   nooit uit UTC afgeleid). Uitvinken wist beide.
 * - De cache houdt alle open taken plus de afgeronde van de laatste 90 dagen
 *   (`pullTasksFromServer`). Oudere dagen laadt `loadTasksForDay` online in
 *   `olderDays`: niet opgeslagen en buiten de pull, zodat die ze nooit
 *   kwijtraakt.
 * - Naam en beschrijving worden gevalideerd vóór de outbox (zelfde grenzen als
 *   `supabase/tasks.sql`).
 * - Elke taak hoort bij een takenlijst (LST-0050). Posities zijn per lijst:
 *   een nieuwe of verhuisde taak komt achteraan in zijn lijst. De lijsten zelf
 *   staan in `useTodoLists`, dat bij het verwijderen van een lijst
 *   `removeTasksOfList` aanroept.
 */
const tasks: Ref<Task[]> = ref([]);
/**
 * Zijn de taken van deze gebruiker ooit opgehaald (LST-0077)? Zo niet, dan zijn
 * `tasks` alleen de taken die hier zijn toegevoegd, en weet de app niet of er
 * op de server meer staan: geen tekst mag dan zeggen dat er niets is.
 */
const tasksKnown: Ref<boolean> = ref(false);
/** Afgeronde taken van dagen buiten het venster, per `completedOn`. */
const olderDays: Ref<Record<string, Task[]>> = ref({});
/**
 * De taken van vlak vóór en ná de laatste pull die is overgenomen (LST-0087),
 * zodat de kalender kan tonen wat er veranderde (`changedByPull`). Alleen in
 * het geheugen; wisselen van gebruiker wist hem.
 */
const lastPull = shallowRef<{
  before: readonly Task[];
  after: readonly Task[];
} | null>(null);
let boundUser: string | null = null;
/** Verhoogd bij elk wisselen van gebruiker: een lopende pull van de vorige telt niet. */
let bindToken = 0;
/** Telt elke lokale mutatie (zie `useLists`): een pull gaat er nooit overheen. */
let mutationCount = 0;
/** Zo vaak vraagt `loadTasksForDay` een dag hooguit op (LST-0107). */
const DAY_LOAD_TRIES = 3;
/** `olderDays` toont mogelijk nog een weggegooide versie (LST-0070). */
let olderDaysStale = false;

export type TaskResult =
  | { ok: true; id: string }
  /** `error` is `null` als er niemand ingelogd is of de taak niet bestaat. */
  | { ok: false; error: string | null };

interface NewTask {
  /** De takenlijst van de taak (verplicht, LST-0050). */
  todoListId: string;
  name: string;
  description?: string | null;
  /** `YYYY-MM-DD`, of `null`/weglaten voor Niet ingepland. */
  plannedDate?: string | null;
  /** Standaard achteraan in de lijst: één hoger dan de hoogste positie daar. */
  position?: number;
}

export interface TaskPatch {
  /** Verhuizen naar een andere takenlijst (LST-0042): achteraan daar. */
  todoListId?: string;
  name?: string;
  description?: string | null;
  plannedDate?: string | null;
}

function bind(userId: string | null): void {
  boundUser = userId;
  bindToken += 1;
  olderDays.value = {};
  olderDaysStale = false;
  lastPull.value = null;
  const cached = userId ? loadTasks(userId, browserStorage) : null;
  // De kopie kan achterlopen op de wachtrij (volle opslag, LST-0089).
  tasks.value = userId
    ? replayTasks(
        cached ?? [],
        loadTaskQueue(userId, browserStorage),
        inTaskWindow,
      )
    : [];
  tasksKnown.value =
    userId !== null &&
    cached !== null &&
    !loadTasksPartial(userId, browserStorage);
}
onSyncUserChange(bind);
// Laadt deze module pas na het binden (lazy import), dan meteen meedoen.
if (getSyncUser()) bind(getSyncUser());

/**
 * Zet operaties in de taakwachtrij, in één schrijfactie. Roep dit aan vóór elke
 * lokale wijziging (state en cache): lukt de wachtrij niet (volle opslag),
 * dan gooit dit en verandert er niets, in plaats van een wijziging te tonen
 * die nooit verstuurd wordt (LST-0058). `base`: de wachtrij waaraan de
 * operaties worden toegevoegd (bv. eerst geschoond), anders de opgeslagen.
 */
function enqueue(
  ops: TaskOpPayload | TaskOpPayload[],
  base?: OutboxEntry[],
): void {
  const user = boundUser;
  if (!user) return;
  const queue = base ?? loadTaskQueue(user, browserStorage);
  for (const op of Array.isArray(ops) ? ops : [ops]) {
    queue.push(createOutboxEntry(op));
  }
  saveTaskQueue(user, queue, browserStorage);
  mutationCount += 1;
  markDirty();
}

/**
 * De enige plek hier die de taken-cache schrijft. Zijn de taken nog nooit opgehaald,
 * dan staat dat er al bij vóór de cache er staat, en gaat het pas weg als de
 * opgehaalde taken zijn opgeslagen. Mislukt een schrijfactie, dan telt een
 * onvolledige cache dus nooit als opgehaald (LST-0077).
 */
function saveCache(user: string): void {
  if (!tasksKnown.value) saveTasksPartial(user, true, browserStorage);
  saveTasks(user, tasks.value, browserStorage);
  if (tasksKnown.value) saveTasksPartial(user, false, browserStorage);
}

function persist(): void {
  const user = boundUser;
  if (!user) return;
  // Volle opslag: de wijziging staat al in de wachtrij en gaat dus mee; alleen
  // de lokale kopie loopt achter tot de volgende keer (LST-0071).
  storageWasFull(() => saveCache(user));
}

function findTask(id: string): Task | undefined {
  return (
    tasks.value.find((t) => t.id === id) ??
    Object.values(olderDays.value)
      .flat()
      .find((t) => t.id === id)
  );
}

/** Haalt de taak overal weg (cache en oudere dagen). */
function removeEverywhere(id: string): void {
  tasks.value = tasks.value.filter((t) => t.id !== id);
  const days = olderDays.value;
  if (Object.values(days).some((day) => day.some((t) => t.id === id))) {
    olderDays.value = Object.fromEntries(
      Object.entries(days).map(([day, list]) => [
        day,
        list.filter((t) => t.id !== id),
      ]),
    );
  }
}

/**
 * Zet de nieuwe stand van een bestaande taak op zijn plek: in de cache als
 * hij open is of binnen het venster valt (een uitgevinkte oude taak komt dus
 * in de cache), anders bij zijn dag in `olderDays`.
 */
function place(next: Task): void {
  if (tasks.value.some((t) => t.id === next.id)) {
    if (inTaskWindow(next)) {
      tasks.value = tasks.value.map((t) => (t.id === next.id ? next : t));
    } else {
      removeEverywhere(next.id);
      addToDay(next);
    }
  } else {
    removeEverywhere(next.id);
    if (inTaskWindow(next)) tasks.value = [...tasks.value, next];
    else addToDay(next);
  }
  persist();
}

function addToDay(task: Task): void {
  const day = task.completedOn!;
  olderDays.value = {
    ...olderDays.value,
    [day]: [...(olderDays.value[day] ?? []), task],
  };
}

function validDate(value: string | null | undefined): boolean {
  return value === null || value === undefined || isLocalDate(value);
}

/**
 * Een bestaande takenlijst van deze gebruiker (`todoListState`). Een taak in
 * een onbekende (bv. elders verwijderde) lijst zou de server blijvend
 * weigeren (FK/RLS) en geparkeerd worden; dan bestaat hij alleen hier.
 */
function validListId(value: unknown): value is string {
  return (
    typeof value === "string" && todoLists.value.some((l) => l.id === value)
  );
}

/** Achteraan in lijst `todoListId`: één hoger dan de hoogste positie daar. */
function nextPosition(todoListId: string): number {
  return (
    Math.max(
      -1,
      ...tasks.value
        .filter((t) => t.todoListId === todoListId)
        .map((t) => t.position),
    ) + 1
  );
}

// --- Acties ---

function addTask(input: NewTask): TaskResult {
  if (!boundUser) return { ok: false, error: null };
  if (!validListId(input.todoListId)) {
    return { ok: false, error: TASK_LIST_REQUIRED };
  }
  const name = normalizeTaskName(input.name);
  if (!name.ok) return name;
  const description = normalizeTaskDescription(input.description);
  if (!description.ok) return description;
  if (!validDate(input.plannedDate)) {
    return { ok: false, error: TASK_DATE_INVALID };
  }

  const now = new Date().toISOString();
  // `position` is een Postgres `integer`: een andere waarde zou de server
  // blijvend weigeren (en de create parkeren).
  if (input.position !== undefined && !isInt4(input.position)) {
    return { ok: false, error: TASK_POSITION_INVALID };
  }
  const position = input.position ?? nextPosition(input.todoListId);
  const task: Task = {
    id: createId(),
    todoListId: input.todoListId,
    name: name.value,
    description: description.value,
    plannedDate: input.plannedDate ?? null,
    position,
    completedAt: null,
    completedOn: null,
    createdAt: now,
    updatedAt: now,
  };
  enqueue({ type: "task.create", task });
  tasks.value = [...tasks.value, task];
  persist();
  return { ok: true, id: task.id };
}

/**
 * Werkt naam, beschrijving, datum en/of lijst bij; `updatedAt` wordt nu. Een
 * taak die naar een andere lijst verhuist komt daar achteraan en houdt zijn
 * datum.
 */
function updateTask(id: string, patch: TaskPatch): TaskResult {
  const current = findTask(id);
  if (!boundUser || !current) return { ok: false, error: null };
  const next: Task = { ...current };
  if (patch.todoListId !== undefined) {
    if (!validListId(patch.todoListId)) {
      return { ok: false, error: TASK_LIST_REQUIRED };
    }
    if (patch.todoListId !== current.todoListId) {
      next.todoListId = patch.todoListId;
      next.position = nextPosition(patch.todoListId);
    }
  }
  if (patch.name !== undefined) {
    const name = normalizeTaskName(patch.name);
    if (!name.ok) return name;
    next.name = name.value;
  }
  if (patch.description !== undefined) {
    const description = normalizeTaskDescription(patch.description);
    if (!description.ok) return description;
    next.description = description.value;
  }
  if (patch.plannedDate !== undefined) {
    if (!validDate(patch.plannedDate)) {
      return { ok: false, error: TASK_DATE_INVALID };
    }
    next.plannedDate = patch.plannedDate;
  }
  return commit(next);
}

/**
 * Afvinken zet `completedAt` (ISO) en `completedOn` (de lokale datum van het
 * apparaat); uitvinken wist beide. Al in die stand: niets.
 */
function setTaskCompleted(id: string, completed: boolean): TaskResult {
  const current = findTask(id);
  if (!boundUser || !current) return { ok: false, error: null };
  if ((current.completedAt !== null) === completed) return { ok: true, id };
  const now = new Date();
  return commit({
    ...current,
    completedAt: completed ? now.toISOString() : null,
    completedOn: completed ? localDateString(now) : null,
  });
}

function toggleTask(id: string): TaskResult {
  const current = findTask(id);
  if (!current) return { ok: false, error: null };
  return setTaskCompleted(id, current.completedAt === null);
}

/** Bewaart een gewijzigde taak met `updatedAt` = nu en stuurt `task.update`. */
function commit(next: Task): TaskResult {
  const task = { ...next, updatedAt: new Date().toISOString() };
  const fromTodoListId = findTask(task.id)?.todoListId;
  enqueue({ type: "task.update", task, fromTodoListId });
  place(task);
  return { ok: true, id: task.id };
}

function deleteTask(id: string): void {
  if (!boundUser || !findTask(id)) return;
  enqueue({ type: "task.delete", taskId: id });
  removeEverywhere(id);
  persist();
}

/**
 * Nieuwe volgorde van een groep taken van één lijst (bv. één dag of Niet
 * ingepland): hun `position` wordt hun index. Alleen bij bestaande, unieke ids
 * uit één lijst en een echte wijziging. `updatedAt` blijft: `reorder_tasks`
 * zet alleen `position`.
 */
function reorderTasks(taskIds: string[]): void {
  if (!boundUser || new Set(taskIds).size !== taskIds.length) return;
  const byId = new Map(tasks.value.map((t) => [t.id, t]));
  if (!taskIds.every((id) => byId.has(id))) return;
  const todoListId = byId.get(taskIds[0] ?? "")?.todoListId;
  if (!todoListId) return;
  if (!taskIds.every((id) => byId.get(id)!.todoListId === todoListId)) return;
  if (taskIds.every((id, index) => byId.get(id)!.position === index)) return;

  const position = new Map(taskIds.map((id, index) => [id, index]));
  enqueue({ type: "task.reorder", todoListId, taskIds });
  tasks.value = tasks.value.map((t) =>
    position.has(t.id) ? { ...t, position: position.get(t.id)! } : t,
  );
  persist();
}

/**
 * Verplaatsen naar een ander blok door slepen (LST-0043): `plannedDate` wordt
 * de datum van het doel (een dag of `null` voor Niet ingepland) en
 * `orderIds` is de nieuwe volgorde van dat blok, met de taak erin. Alleen
 * open taken uit de cache: een afgeronde taak staat op zijn afrondingsdag.
 *
 * Stuurt `task.update` (met de nieuwe positie) en daarna één `task.reorder`
 * voor het doelblok, maar alleen als ook andere taken verschuiven. Het
 * bronblok houdt een gat in de posities; sorteren vergelijkt alleen.
 */
function moveTask(
  id: string,
  plannedDate: string | null,
  orderIds: string[],
): TaskResult {
  const current = tasks.value.find((t) => t.id === id);
  if (!boundUser || !current || current.completedAt !== null) {
    return { ok: false, error: null };
  }
  if (!validDate(plannedDate)) return { ok: false, error: TASK_DATE_INVALID };
  if (!orderIds.includes(id) || new Set(orderIds).size !== orderIds.length) {
    return { ok: false, error: null };
  }
  const byId = new Map(tasks.value.map((t) => [t.id, t]));
  if (
    !orderIds.every(
      (other) => byId.get(other)?.todoListId === current.todoListId,
    )
  ) {
    return { ok: false, error: null };
  }

  const position = new Map(orderIds.map((other, index) => [other, index]));
  const othersShift = orderIds.some(
    (other) =>
      other !== id && byId.get(other)!.position !== position.get(other),
  );
  const moved: Task = {
    ...current,
    plannedDate,
    position: position.get(id)!,
    updatedAt: new Date().toISOString(),
  };
  enqueue([
    {
      type: "task.update",
      task: moved,
      fromTodoListId: current.todoListId,
    },
    ...(othersShift
      ? [
          {
            type: "task.reorder" as const,
            todoListId: current.todoListId,
            taskIds: orderIds,
          },
        ]
      : []),
  ]);
  tasks.value = tasks.value.map((t) =>
    t.id === id
      ? moved
      : position.has(t.id)
        ? { ...t, position: position.get(t.id)! }
        : t,
  );
  persist();
  return { ok: true, id };
}

/**
 * Naar een andere dag via de pijlen (LST-0043, epic-besluit 12): de taak
 * krijgt `date` en komt achteraan in zijn lijst, dus achteraan die dag. Eén
 * `task.update`. Dezelfde datum: niets.
 */
function moveTaskToDate(id: string, date: string): TaskResult {
  const current = tasks.value.find((t) => t.id === id);
  if (!boundUser || !current || current.completedAt !== null) {
    return { ok: false, error: null };
  }
  if (!isLocalDate(date)) return { ok: false, error: TASK_DATE_INVALID };
  if (current.plannedDate === date) return { ok: true, id };
  return commit({
    ...current,
    plannedDate: date,
    position: nextPosition(current.todoListId),
  });
}

/** De ids van alle lokale taken van takenlijst `todoListId` (ook oudere dagen). */
function taskIdsOfList(todoListId: string): string[] {
  const ids = [...tasks.value, ...Object.values(olderDays.value).flat()]
    .filter((t) => t.todoListId === todoListId)
    .map((t) => t.id);
  return [...new Set(ids)];
}

/**
 * De taken die alleen `queue` kent: niet in het geheugen, in geen enkele lijst,
 * en niet al verwijderd. Na een herstart is dat een taak die vóór het venster
 * van 90 dagen is afgerond (LST-0111). Alleen met een geweigerde wijziging, zie
 * `wasRefused`.
 */
function refusedQueueOnlyTaskIds(queue: readonly OutboxEntry[]): string[] {
  const skip = deletedTaskIds(queue);
  for (const task of tasks.value) skip.add(task.id);
  for (const task of Object.values(olderDays.value).flat()) skip.add(task.id);
  return queue.flatMap((entry) =>
    (entry.type === "task.create" || entry.type === "task.update") &&
    wasRefused(entry) &&
    !skip.has(entry.task.id)
      ? [entry.task.id]
      : [],
  );
}

/**
 * Haalt alle taken van takenlijst `todoListId` lokaal weg (cache en oudere
 * dagen), zonder operaties. Geeft hun ids. `useTodoLists` werkt eerst de
 * wachtrij bij (met `taskIdsOfList`) en roept dit pas daarna aan (LST-0058).
 */
function removeTasksOfList(todoListId: string): string[] {
  const ids = taskIdsOfList(todoListId);
  if (ids.length === 0) return [];
  mutationCount += 1;
  for (const id of ids) removeEverywhere(id);
  persist();
  return ids;
}

/**
 * De taken van een weggegooide nieuwe takenlijst (LST-0070) gaan lokaal weg.
 * Staat er van een taak nog een eerdere wijziging in de wachtrij, dan krijgt
 * hij die stand terug: de pull laat hem staan zoals hij lokaal is
 * (`pinnedKeys`), dus weg zou weg blijven. Een andere taak die erheen verhuisd
 * was, brengt de pull terug.
 */
function dropTasksOfDiscardedList(todoListId: string): void {
  if (!boundUser) return;
  const ids = new Set(removeTasksOfList(todoListId));
  const queued = new Map<string, Task>();
  for (const entry of loadTaskQueue(boundUser, browserStorage)) {
    if (entry.type !== "task.create" && entry.type !== "task.update") continue;
    if (ids.has(entry.task.id)) queued.set(entry.task.id, entry.task);
  }
  for (const task of queued.values()) place(task);
}

/**
 * Laadt de afgeronde taken van een dag buiten het venster (alleen online) in
 * `olderDays`. Een dag binnen het venster staat al op het apparaat.
 *
 * Is er tijdens het laden iets gewijzigd of verstuurd, dan is niet te zeggen of
 * het antwoord van ervoor of erna is: het telt niet en de dag wordt opnieuw
 * gevraagd, zolang `isShown` (LST-0107). Blijft er iets veranderen, dan blijft
 * de dag zoals hij was, met een fout.
 */
async function loadTasksForDay(
  date: string,
  isShown: () => boolean = () => true,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const user = boundUser;
  if (!user || !isLocalDate(date))
    return { ok: false, error: TASK_DATE_INVALID };
  if (date >= taskWindowStart()) return { ok: true };
  const token = bindToken;
  for (let tries = 0; tries < DAY_LOAD_TRIES; tries += 1) {
    if (
      !supabase ||
      (typeof navigator !== "undefined" && navigator.onLine === false)
    ) {
      return { ok: false, error: NETWORK_ERROR };
    }
    const readQueue = (): OutboxEntry[] =>
      loadTaskQueue(user, browserStorage).filter(isReadable);
    const waitingBefore = readQueue();
    const mutationsBefore = mutationCount;
    const result = await pullTasksForDay(user, supabase, date);
    if (token !== bindToken) return { ok: true }; // gebruiker gewisseld
    if (result.error) return { ok: false, error: result.error };
    const queue = readQueue();
    const waiting = new Set(queue.map((entry) => entry.opId));
    const waitingTasks = new Set(queue.flatMap(taskIdOf));
    // Wacht er nog een latere operatie van dezelfde taak, dan is die leidend:
    // de vorige kan er vlak voor het versturen mee zijn samengevoegd.
    const nothingMissed = waitingBefore.every(
      (entry) =>
        waiting.has(entry.opId) ||
        taskIdOf(entry).some((id) => waitingTasks.has(id)),
    );
    if (mutationsBefore === mutationCount && nothingMissed) {
      showOlderDay(date, result.data, queue);
      return { ok: true };
    }
    if (!isShown()) return { ok: true };
  }
  return { ok: false, error: SYNC_GENERIC_ERROR };
}

/**
 * Wat nog in de taakwachtrij staat is leidend (§7.4) en draagt de hele taak,
 * dus ook na opnieuw starten staat de wachtende stand op zijn dag (LST-0098).
 */
function showOlderDay(
  date: string,
  answer: readonly Task[],
  queue: readonly OutboxEntry[],
): void {
  const onThisDay = (task: Task): boolean => task.completedOn === date;
  const inCache = new Set(tasks.value.map((t) => t.id));
  olderDays.value = {
    ...olderDays.value,
    [date]: replayTasks(answer, queue, onThisDay).filter(
      (t) => onThisDay(t) && !inCache.has(t.id),
    ),
  };
}

/** De taak die een operatie schrijft (een reorder telt niet: alleen volgorde). */
function taskIdOf(entry: OutboxEntry): string[] {
  switch (entry.type) {
    case "task.create":
    case "task.update":
      return [entry.task.id];
    case "task.delete":
      return [entry.taskId];
    default:
      return [];
  }
}

const isInt4 = (value: number): boolean =>
  Number.isInteger(value) && value >= -2_147_483_648 && value <= 2_147_483_647;

/**
 * De pull-stap voor taken (geregistreerd bij `useSync`). Net als bij lijsten
 * (§7.4) alleen als de taakwachtrij niets meer kan versturen, vóór én na het
 * request, en als er intussen lokaal niets veranderde; geparkeerde operaties
 * houden alleen hun eigen sleutels lokaal (`pinnedKeys`, LST-0059). Bestaat de `tasks`-tabel nog niet, dan
 * stil overslaan: geen fout, de pill blijft groen. Na het weggooien van een
 * geparkeerde operatie (`afterDiscard`, LST-0070) komen ook de geopende oudere
 * dagen opnieuw van de server; die vallen buiten de pull. Lukt dat niet, dan
 * probeert de volgende sync het weer.
 */
async function pullFromServer(afterDiscard = false): Promise<PullResult> {
  const user = boundUser;
  if (!user || !supabase) return null;
  if (afterDiscard) olderDaysStale = true;
  const pinnedBefore = pinnedKeys(loadTaskQueue(user, browserStorage));
  if (pinnedBefore === null) return PULL_DROPPED;
  const token = bindToken;
  const mutationsBefore = mutationCount;

  const result = await pullTasksFromServer(user, supabase, localDateString());
  if (token !== bindToken) return PULL_DROPPED; // gebruiker gewisseld
  if (result.missingTable) {
    tasksKnown.value = true; // zonder tabel zijn er nog geen taken
    return null;
  }
  if (result.error) return result.error;
  const pinnedAfter = pinnedKeys(loadTaskQueue(user, browserStorage));
  if (mutationCount !== mutationsBefore || pinnedAfter === null) {
    return PULL_DROPPED; // lokale state blijft leidend; `useSync` haalt later in
  }
  const pinned = new Set([...pinnedBefore, ...pinnedAfter]); // zie useLists
  const merged = mergeTasks(
    result.data,
    tasks.value,
    pinned,
    new Set(todoLists.value.map((list) => list.id)),
  );
  lastPull.value = { before: tasks.value, after: merged };
  tasks.value = merged;
  tasksKnown.value = true;
  saveCache(user);
  if (olderDaysStale) {
    const days = await Promise.all(
      Object.keys(olderDays.value).map((day) => loadTasksForDay(day)),
    );
    if (token !== bindToken) return PULL_DROPPED; // gebruiker gewisseld
    for (const day of days) if (!day.ok) return day.error;
    olderDaysStale = false;
  }
  return null;
}

/** Weggegooide nieuwe taken (`useSync`, LST-0070). */
function dropDiscarded(keys: ReadonlySet<string>): void {
  mutationCount += 1;
  for (const key of keys) {
    if (key.startsWith("task:")) removeEverywhere(key.slice("task:".length));
  }
  persist();
}
registerPuller(pullFromServer, "tasks", dropDiscarded);

export function useTasks() {
  return {
    tasks,
    tasksKnown,
    olderDays,
    lastPull,
    addTask,
    updateTask,
    setTaskCompleted,
    toggleTask,
    deleteTask,
    reorderTasks,
    moveTask,
    moveTaskToDate,
    loadTasksForDay,
    taskIdsOfList,
    refusedQueueOnlyTaskIds,
    removeTasksOfList,
    dropTasksOfDiscardedList,
  };
}
