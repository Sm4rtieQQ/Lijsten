import {
  createOutboxEntry,
  deletedTaskIds,
  pinnedKeys,
  pruneQueueForTodoList,
  reviveLists,
} from "../lib/outbox";
import { mergeTodoLists } from "../lib/pullMerge";
import { replayTodoLists } from "../lib/replayQueue";
import {
  browserStorage,
  loadTaskQueue,
  loadTasks,
  loadTodoLists,
  saveTaskQueue,
  saveTodoLists,
  storageWasFull,
} from "../lib/storage";
import { supabase } from "../lib/supabase";
import { pullTodoListsFromServer } from "../lib/sync";
import { normalizeListTitle } from "../lib/taskValidation";
import { createId, reorderedBy } from "../lib/utils";
import type { TodoList } from "../types/app";
import {
  PULL_DROPPED,
  type OutboxEntry,
  type PullResult,
  type TaskOpPayload,
} from "../types/sync";
import { todoLists, todoListsKnown } from "./todoListState";
import { useTasks, type TaskResult } from "./useTasks";
import {
  getSyncUser,
  markDirty,
  onSyncUserChange,
  registerPuller,
} from "./useSync";

/**
 * Takenlijsten (LST-0050): state + acties, singleton zoals `useTasks`. Het
 * overzicht en de pagina van een takenlijst staan in `TodoListsOverview` en
 * `TodoListDetailView` (LST-0051).
 *
 * - Cache per `userId` in `lijstjes:todo-lists:<userId>`; de operaties staan
 *   in de **taakwachtrij** (`lijstjes:task-queue:<userId>`), zodat een lijst
 *   altijd vóór de taken erin verstuurd wordt (FIFO, AGENTS.md §7.3).
 * - Zoals de lijsten: nieuw bovenaan, de volgorde is de volgorde in de array
 *   (`todo_list.reorder` zet `position`). Het apparaat zet `createdAt` en
 *   `updatedAt` (besluit 13).
 * - Verwijderen haalt ook de taken van de lijst lokaal weg en schrapt hun
 *   wachtende operaties; de server verwijdert ze mee (cascade). Een taak die
 *   er met een wachtende wijziging heen verhuisde krijgt een eigen
 *   `task.delete` (LST-0093).
 */
let boundUser: string | null = null;
/** Verhoogd bij elk wisselen van gebruiker: een lopende pull van de vorige telt niet. */
let bindToken = 0;
/** Telt elke lokale mutatie (zie `useLists`): een pull gaat er nooit overheen. */
let mutationCount = 0;

const tasks = useTasks();

function bind(userId: string | null): void {
  boundUser = userId;
  bindToken += 1;
  const cached = userId ? loadTodoLists(userId, browserStorage) : null;
  // De kopie kan achterlopen op de wachtrij (volle opslag, LST-0089).
  todoLists.value = userId
    ? replayTodoLists(cached ?? [], loadTaskQueue(userId, browserStorage))
    : [];
  todoListsKnown.value = cached !== null;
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

function persist(): void {
  const user = boundUser;
  if (!user) return;
  // Volle opslag: de wijziging staat al in de wachtrij en gaat dus mee; alleen
  // de lokale kopie loopt achter tot de volgende keer (LST-0071).
  storageWasFull(() => saveTodoLists(user, todoLists.value, browserStorage));
  todoListsKnown.value = true;
}

// --- Acties ---

/** Nieuwe takenlijst bovenaan; de titel wordt gevalideerd (1–24 tekens). */
function createTodoList(title: string): TaskResult {
  if (!boundUser) return { ok: false, error: null };
  const clean = normalizeListTitle(title, "todo");
  if (!clean.ok) return clean;
  const now = new Date().toISOString();
  const todoList: TodoList = {
    id: createId(),
    title: clean.value,
    createdAt: now,
    updatedAt: now,
  };
  enqueue({ type: "todo_list.create", todoList });
  todoLists.value = [todoList, ...todoLists.value];
  persist();
  return { ok: true, id: todoList.id };
}

/** Hernoemt een takenlijst; `updatedAt` wordt nu. Dezelfde titel: niets. */
function renameTodoList(id: string, title: string): TaskResult {
  const current = todoLists.value.find((l) => l.id === id);
  if (!boundUser || !current) return { ok: false, error: null };
  const clean = normalizeListTitle(title, "todo", current.title);
  if (!clean.ok) return clean;
  if (clean.value === current.title) return { ok: true, id };
  const todoList: TodoList = {
    ...current,
    title: clean.value,
    updatedAt: new Date().toISOString(),
  };
  enqueue({ type: "todo_list.update", todoList });
  todoLists.value = todoLists.value.map((l) => (l.id === id ? todoList : l));
  persist();
  return { ok: true, id };
}

/**
 * Verwijdert een takenlijst met al zijn taken: lokaal weg, hun wachtende
 * operaties geschrapt, een `task.delete` voor elke taak die er met een
 * wachtende wijziging heen verhuisde (`pruneQueueForTodoList`), en één
 * `todo_list.delete` (de server verwijdert de andere taken mee).
 */
function deleteTodoList(id: string): void {
  const user = boundUser;
  if (!user || !todoLists.value.some((l) => l.id === id)) return;
  // Eerst de wachtrij (geschoond plus de delete, in één keer), dan de
  // caches (LST-0058).
  const waiting = loadTaskQueue(user, browserStorage);
  const queue = pruneQueueForTodoList(
    waiting,
    id,
    // Ook geweigerde taken die alleen de wachtrij kent, van alle lijsten: de
    // prune houdt degene over die in deze lijst uitkomen (LST-0111).
    [...tasks.taskIdsOfList(id), ...tasks.refusedQueueOnlyTaskIds(waiting)],
    (loadTasks(user, browserStorage) ?? []).flatMap((task) =>
      task.todoListId === id ? [] : [task.id],
    ),
  );
  // Een wachtende verhuizing uit deze lijst moet eerst aankomen; is hij
  // geparkeerd, dan wacht de delete (anders neemt de cascade de taak mee).
  // Op een taak die toch weggaat, wacht hij niet.
  const deleted = deletedTaskIds(queue);
  const waitForTaskIds = [
    ...new Set(
      queue.flatMap((entry) =>
        (entry.type === "task.create" || entry.type === "task.update") &&
        !deleted.has(entry.task.id)
          ? [entry.task.id]
          : [],
      ),
    ),
  ];
  enqueue(
    {
      type: "todo_list.delete",
      todoListId: id,
      ...(waitForTaskIds.length > 0 ? { waitForTaskIds } : {}),
    },
    queue,
  );
  // Eerst het geheugen: faalt daarna een cache-write, dan klopt wat de
  // gebruiker ziet met de wachtrij.
  todoLists.value = todoLists.value.filter((l) => l.id !== id);
  tasks.removeTasksOfList(id);
  persist();
}

/** Nieuwe volgorde van alle takenlijsten (alleen een echte herschikking). */
function reorderTodoLists(ids: string[]): void {
  if (!boundUser) return;
  const reordered = reorderedBy(todoLists.value, ids);
  if (!reordered) return;
  enqueue({ type: "todo_list.reorder", todoListIds: ids });
  todoLists.value = reordered;
  persist();
}

/**
 * De pull-stap voor takenlijsten (bij `useSync`, in de taakwachtrij ná die
 * van `useTasks`). Net als bij lijsten (§7.4) alleen als de taakwachtrij
 * niets meer kan versturen, vóór én na het request, en als er intussen lokaal
 * niets veranderde; geparkeerde operaties houden alleen hun eigen sleutels
 * lokaal (`pinnedKeys`, LST-0059). Bestaat de `todo_lists`-tabel nog niet, dan stil overslaan.
 */
async function pullFromServer(): Promise<PullResult> {
  const user = boundUser;
  if (!user || !supabase) return null;
  const pinnedBefore = pinnedKeys(loadTaskQueue(user, browserStorage));
  if (pinnedBefore === null) return PULL_DROPPED;
  const token = bindToken;
  const mutationsBefore = mutationCount;

  const result = await pullTodoListsFromServer(user, supabase);
  if (token !== bindToken) return PULL_DROPPED; // gebruiker gewisseld
  if (result.missingTable) {
    todoListsKnown.value = true; // zonder tabel zijn er nog geen lijsten
    return null;
  }
  if (result.error) return result.error;
  const pinnedAfter = pinnedKeys(loadTaskQueue(user, browserStorage));
  if (mutationCount !== mutationsBefore || pinnedAfter === null) {
    return PULL_DROPPED; // lokale state blijft leidend; `useSync` haalt later in
  }
  const pinned = new Set([...pinnedBefore, ...pinnedAfter]); // zie useLists
  const revived = reviveLists(
    loadTaskQueue(user, browserStorage),
    result.data,
    todoLists.value,
    (todoList) => ({ type: "todo_list.create", todoList }),
  );
  for (const id of revived.ids) pinned.add(`todo:${id}`);
  const merged = mergeTodoLists(result.data, todoLists.value, pinned);
  todoLists.value = merged;
  // Vóór het opslaan: dat gooit bij een volle opslag, en de lijsten zijn dan
  // wel binnen (LST-0090).
  todoListsKnown.value = true;
  saveTodoLists(user, merged, browserStorage);
  if (revived.ids.size > 0) {
    // De volgorde zet hem terug op zijn plek. Als laatste, om dezelfde reden.
    const todoListIds = merged.map((list) => list.id);
    enqueue({ type: "todo_list.reorder", todoListIds }, revived.queue);
  }
  return null;
}

/** Weggegooide nieuwe takenlijsten, met hun taken (`useSync`, LST-0070). */
function dropDiscarded(keys: ReadonlySet<string>): void {
  const gone = todoLists.value.filter((l) => keys.has(`todo:${l.id}`));
  if (gone.length === 0) return;
  mutationCount += 1;
  todoLists.value = todoLists.value.filter((l) => !gone.includes(l));
  for (const list of gone) tasks.dropTasksOfDiscardedList(list.id);
  persist();
}
registerPuller(pullFromServer, "tasks", dropDiscarded);

export function useTodoLists() {
  return {
    todoLists,
    /** Zijn de lijsten bekend (cache of gelukte pull)? Zie `todoListState`. */
    todoListsKnown,
    createTodoList,
    renameTodoList,
    deleteTodoList,
    reorderTodoLists,
  };
}
