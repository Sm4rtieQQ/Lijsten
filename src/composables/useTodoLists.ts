import { createOutboxEntry, pruneQueueForTodoList } from "../lib/outbox";
import {
  browserStorage,
  loadTaskQueue,
  loadTodoLists,
  saveTaskQueue,
  saveTodoLists,
} from "../lib/storage";
import { supabase } from "../lib/supabase";
import { pullTodoListsFromServer } from "../lib/sync";
import { normalizeTodoListTitle } from "../lib/taskValidation";
import { createId, reorderedBy } from "../lib/utils";
import type { TodoList } from "../types/app";
import type { TaskOpPayload } from "../types/sync";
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
 *   wachtende operaties; de server verwijdert ze mee (cascade).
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
  todoLists.value = cached ?? [];
  todoListsKnown.value = cached !== null;
}
onSyncUserChange(bind);
// Laadt deze module pas na het binden (lazy import), dan meteen meedoen.
if (getSyncUser()) bind(getSyncUser());

function enqueue(op: TaskOpPayload): void {
  const user = boundUser;
  if (!user) return;
  mutationCount += 1;
  const queue = loadTaskQueue(user, browserStorage);
  queue.push(createOutboxEntry(op));
  saveTaskQueue(user, queue, browserStorage);
  markDirty();
}

function persist(): void {
  if (!boundUser) return;
  saveTodoLists(boundUser, todoLists.value, browserStorage);
  todoListsKnown.value = true;
}

const DEFAULT_TODO_LIST_TITLE = "Nieuwe takenlijst";

// --- Acties ---

/**
 * Nieuwe takenlijst bovenaan; de titel wordt gevalideerd (1–60 tekens). Een
 * lege of witte naam wordt "Nieuwe takenlijst", zoals "Nieuw lijstje" (LST-0055).
 */
function createTodoList(title: string): TaskResult {
  if (!boundUser) return { ok: false, error: null };
  const clean = normalizeTodoListTitle(title.trim() || DEFAULT_TODO_LIST_TITLE);
  if (!clean.ok) return clean;
  const now = new Date().toISOString();
  const todoList: TodoList = {
    id: createId(),
    title: clean.value,
    createdAt: now,
    updatedAt: now,
  };
  todoLists.value = [todoList, ...todoLists.value];
  persist();
  enqueue({ type: "todo_list.create", todoList });
  return { ok: true, id: todoList.id };
}

/** Hernoemt een takenlijst; `updatedAt` wordt nu. Dezelfde titel: niets. */
function renameTodoList(id: string, title: string): TaskResult {
  const current = todoLists.value.find((l) => l.id === id);
  if (!boundUser || !current) return { ok: false, error: null };
  const clean = normalizeTodoListTitle(title);
  if (!clean.ok) return clean;
  if (clean.value === current.title) return { ok: true, id };
  const todoList: TodoList = {
    ...current,
    title: clean.value,
    updatedAt: new Date().toISOString(),
  };
  todoLists.value = todoLists.value.map((l) => (l.id === id ? todoList : l));
  persist();
  enqueue({ type: "todo_list.update", todoList });
  return { ok: true, id };
}

/**
 * Verwijdert een takenlijst met al zijn taken: lokaal weg, hun wachtende
 * operaties geschrapt (`pruneQueueForTodoList`), en één `todo_list.delete`
 * (de server verwijdert de taken mee).
 */
function deleteTodoList(id: string): void {
  const user = boundUser;
  if (!user || !todoLists.value.some((l) => l.id === id)) return;
  const taskIds = tasks.removeTasksOfList(id);
  const queue = pruneQueueForTodoList(
    loadTaskQueue(user, browserStorage),
    id,
    taskIds,
  );
  saveTaskQueue(user, queue, browserStorage);
  todoLists.value = todoLists.value.filter((l) => l.id !== id);
  persist();
  // Een wachtende verhuizing uit deze lijst moet eerst aankomen; is hij
  // geparkeerd, dan wacht de delete (anders neemt de cascade de taak mee).
  const waitForTaskIds = [
    ...new Set(
      queue.flatMap((entry) =>
        entry.type === "task.create" || entry.type === "task.update"
          ? [entry.task.id]
          : [],
      ),
    ),
  ];
  enqueue({
    type: "todo_list.delete",
    todoListId: id,
    ...(waitForTaskIds.length > 0 ? { waitForTaskIds } : {}),
  });
}

/** Nieuwe volgorde van alle takenlijsten (alleen een echte herschikking). */
function reorderTodoLists(ids: string[]): void {
  if (!boundUser) return;
  const reordered = reorderedBy(todoLists.value, ids);
  if (!reordered) return;
  todoLists.value = reordered;
  persist();
  enqueue({ type: "todo_list.reorder", todoListIds: ids });
}

/**
 * De pull-stap voor takenlijsten (bij `useSync`, in de taakwachtrij ná die
 * van `useTasks`). Net als bij lijsten (§7.4) alleen bij een lege
 * taakwachtrij, vóór én na het request, en als er intussen lokaal niets
 * veranderde. Bestaat de `todo_lists`-tabel nog niet, dan stil overslaan.
 */
async function pullFromServer(): Promise<string | null> {
  const user = boundUser;
  if (!user || !supabase) return null;
  if (loadTaskQueue(user, browserStorage).length > 0) return null;
  const token = bindToken;
  const mutationsBefore = mutationCount;

  const result = await pullTodoListsFromServer(user, supabase);
  if (token !== bindToken) return null; // gebruiker gewisseld
  if (result.missingTable) {
    todoListsKnown.value = true; // zonder tabel zijn er nog geen lijsten
    return null;
  }
  if (result.error) return result.error;
  if (
    mutationCount !== mutationsBefore ||
    loadTaskQueue(user, browserStorage).length > 0
  ) {
    return null; // lokale state blijft leidend; de volgende sync haalt in
  }
  todoLists.value = result.data;
  saveTodoLists(user, result.data, browserStorage);
  todoListsKnown.value = true;
  return null;
}
registerPuller(pullFromServer, "tasks");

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
