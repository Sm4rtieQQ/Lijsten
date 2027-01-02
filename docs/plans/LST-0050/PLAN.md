# LST-0050 — To-do lists data model: `todo_lists`, `tasks.todo_list_id` and the data layer

Light plan (handoff flow "plan first"). Sources: the issue's Scope and "Done when", epic decisions 14–16, `docs/research/05-todo-placement.md` §6, AGENTS.md §4, §7, §8.13, §8.17, §8.18, and the commander's decisions in the handoff. The UI for to-do lists is LST-0051; this issue only adds the data side, plus a minimal bridge so LST-0041's Taken section keeps working.

## 1. Schema (`supabase/tasks.sql`, changed in place)

`schema.sql`, `reorder.sql` and `verification.sql` stay unchanged.

### `todo_lists` (new, before `tasks`)

| Column       | Type / rule                                                       |
| ------------ | ----------------------------------------------------------------- |
| `id`         | `uuid primary key default gen_random_uuid()`                      |
| `owner_id`   | `uuid not null references auth.users(id) on delete cascade`       |
| `title`      | `text not null check (char_length(title) between 1 and 60)`       |
| `position`   | `integer not null default 0`                                      |
| `created_at` | `timestamptz not null default now()`                              |
| `updated_at` | `timestamptz not null default now()` (set by the device, dec. 13) |

`title` 1–60 mirrors `lists` (commander, 2026-12-07; the issue's `name` 1–160 was a guess): LST-0051 reuses the list card, add row and rename, so the same column and limit keep them identical. `updated_at` stays (device-set). The client validates the title (`normalizeTodoListTitle`: trimmed, 1–60 code points) so the server never parks a create; the 24-character `maxlength` is LST-0051's UI.

- Index `todo_lists_owner_id_idx (owner_id)`.
- RLS enabled, with four per-operation policies like `lists`: `todo_lists_select_own`, `_insert_own`, `_update_own` and `_delete_own`, each `owner_id = auth.uid() and public.is_email_confirmed()`. Each policy has a `drop policy if exists` first.
- `reorder_todo_lists(p_todo_list_ids uuid[])`: a copy of `reorder_lists` (`security invoker`, `set search_path = public`, filters on `owner_id = auth.uid()`). `revoke all … from public, anon` and `grant execute … to authenticated`.

### `tasks`

- The `create table if not exists` gains `todo_list_id uuid not null references public.todo_lists(id) on delete cascade`.
- **An existing dev/test DB with the old `tasks` table** (created without the column). Handled idempotently, and no data is ever deleted:
  1. `alter table public.tasks add column if not exists todo_list_id uuid references public.todo_lists(id) on delete cascade;`. This does nothing on a fresh DB or on a second run.
  2. A `do $$ … $$` block. If any row has `todo_list_id is null`, it raises an exception with a Dutch message: those are pre-LST-0050 test tasks without a list, so empty `tasks` first. Otherwise it runs `alter column todo_list_id set not null`, which is safe to repeat.

  I chose to raise instead of deleting old rows automatically, because a user-run script must never drop data. Nothing is live, so in practice only a dev DB with test tasks hits the exception, and its fix is one documented statement.

- Index `tasks_todo_list_id_idx (todo_list_id)`, for the cascade and for per-list queries.
- RLS: `tasks_insert_own` and `tasks_update_own` (`with check`) also require `exists (select 1 from public.todo_lists l where l.id = tasks.todo_list_id and l.owner_id = auth.uid())`. Select and delete stay as they are: the row's own `owner_id` already scopes them.
- `reorder_tasks(p_task_ids uuid[])` is unchanged. It still filters on the owner, and one call orders one group of one list.
- **Positions are per list.** A new task gets `max(position in that list) + 1`. A reorder renumbers one group (one day, or Niet ingepland) of one list as 0..n-1, so positions are only compared within a group of one list. This is the same as now, just scoped to the list. (Not per list plus day: a day has no stored group, it's derived.)

### `supabase-sql.yml` (needs a step change)

- The counts change: `policies` 12→16, `functions` 4→5 (adding `reorder_todo_lists`). The new checks are: `todo_lists` has 4 policies and RLS on, and `anon` can't execute `reorder_todo_lists`.
- The `tasks` check block creates a todo list first, then inserts tasks with `todo_list_id`. Negative checks are added for:
  - a task without `todo_list_id`, rejected (`not_null_violation`);
  - a `todo_lists.title` of 61 characters or empty, rejected;
  - deleting a list removes its tasks (cascade).
- A new RLS check: as `authenticated` with `request.jwt.claims` set to user A, inserting a task into user B's list is rejected (RLS `42501`), and inserting into A's own list succeeds. This all runs in one rollback transaction.
- An upgrade check: before pass 1, the old LST-0039 `tasks` table (without the column) is created with one row, to prove the raise and then the clean path. I'll keep this only if it stays small; otherwise I'll verify it locally with podman and describe how in the PR.
- actionlint plus shellcheck via podman, on a scratch copy.

## 2. Queue key choice

**To-do list ops go in the existing task queue, `lijstjes:task-queue:<userId>`**, next to the task ops, with the existing task sync meta. To-do lists get their own cache key, `lijstjes:todo-lists:<userId>`.

Why the shared queue:

- **FIFO gives the dependency for free.** `todo_list.create` is always sent before the `task.create` of a task in that list, and `todo_list.delete` comes after a task op that moved a task out of that list. With two queues, `useSync` would need ordering rules across queues.
- **One deploy-gap path.** A missing `todo_lists` returns `PGRST205`/`42P01` on the task queue, and the existing `missingTable` handling applies: no marks, amber pill, list sync untouched. A missing `tasks` is handled the same way already.
- **The old-client rule still holds.** The concern behind LST-0039's separate key was a build that drops unknown ops as sent. Every build that reads `task-queue` is LST-0039 or later, and those builds never drop an unknown op: they mark it `UNKNOWN_OPERATION_CODE` and park it. Released builds (≤ 1.5.1; Pages deploys from `main` only) never read `task-queue`. So no client can lose a `todo_list.*` op.

**Leftovers from LST-0039–0041 dev builds (nothing was released):**

- `Task` gains a required `todoListId`, so an old cached task fails `isTask` and the whole old task cache loads as empty.
- An old queued `task.create` without a list gets rejected (`23502`) and is parked, never lost. Signing out clears it.

I won't add migration code for this.

## 3. Op names and data layer

### Types (`src/types/app.ts`, `src/types/sync.ts`)

- `TodoList { id; title; createdAt; updatedAt }`. The order is the array order, as with `List`, and `isTodoList` validates it.
- `Task` gains `todoListId: string`, which `isTask` requires.
- New ops in `TaskOutboxEntry`:
  - `todo_list.create { todoList: TodoList }`
  - `todo_list.update { todoList: TodoList }` (title plus `updatedAt`)
  - `todo_list.delete { todoListId }`
  - `todo_list.reorder { todoListIds }`
- `task.reorder` gains `todoListId`. A group always belongs to one list, so blocking and pruning work per list.

### Engine (`lib/outbox.ts`, `lib/sync.ts`)

- **`applyToClient`:**
  - `todo_list.create`: upsert with `IGNORE_EXISTING`, `owner_id` from the session, and the device's times. `primaryKeyOf` returns `todo_lists_pkey`, so a duplicate counts as done.
  - `todo_list.update`: title plus `updated_at`, on `id` and `owner_id`.
  - `todo_list.delete`: on `id` and `owner_id`.
  - `todo_list.reorder`: `reorder_todo_lists` through `reorderViaRpc(…, "tasks.sql", …)`, with the same per-row fallback.
- **Task rows:** `task.create` and `task.update` write `todo_list_id`, so a move between lists is just a `task.update`.
- **`compactOutbox`, like lists:**
  - create followed by update becomes one create;
  - several updates keep only the last;
  - a fresh create followed by a delete drops both;
  - a delete drops a fresh update before it;
  - several `todo_list.reorder` keep only the last.
  - `task.reorder` only replaces an earlier reorder **of the same list** that it fully covers.
- **Batching:** no change. To-do list ops are never batched, like lists.
- **`blockKeys`/`dependsOn`:**
  - to-do list ops block `todo:<id>`, and the reorder blocks `order:todo_lists`;
  - `task.create` and `task.update` also depend on `todo:<task.todoListId>`;
  - `task.reorder` blocks `order:tasks:<todoListId>` and depends on `todo:<todoListId>`.
- **`pruneQueueForTodoList(queue, listId, taskIds)`** is called when deleting a list. It removes that list's own ops, task ops on the given task ids (the tasks that are **currently** in that list locally), and `task.reorder` for that list. A task that moved out of the list keeps its ops. FIFO sends its move before the list delete, but only while the move isn't parked: a parked op lets the run continue past it. So `todo_list.delete` carries `waitForTaskIds` (tasks with a pending create/update at delete time) and depends on their `task:<id>` keys, which holds it back behind a parked move (branch review).
- **Pull:** `pullTodoListsFromServer(userId, client)` selects `id,title,position,created_at,updated_at` with `eq("owner_id")`, ordered by `position` ascending and then `created_at` descending, like lists, and sorts the same way on the client (like `selectTasks`). A missing table counts as `missingTable` and is skipped quietly. `TASK_COLUMNS` and `toDomainTask` gain `todo_list_id`.

### Storage

`todoListsKey`, `loadTodoLists`/`saveTodoLists`, and `clearUserData` clears the key.

### Composables

- **`useTodoLists` (new, singleton, binds through `onSyncUserChange` like `useTasks`):**
  - `todoLists`;
  - `createTodoList(title)`: validated, added at the top, returns `TaskResult`-like;
  - `renameTodoList(id, title)`;
  - `deleteTodoList(id)`: prunes the queue, removes its tasks locally through `useTasks`, then enqueues `todo_list.delete`;
  - `reorderTodoLists(ids)`.
  - Its pull is registered for the `tasks` queue kind.
- **`useSync.registerPuller`:** a queue kind can now have several pullers, run in registration order. `registerPuller(null, kind)` still clears that kind, so the existing specs keep working. Each puller keeps its own "only with an empty task queue, before and after" guard. Order: tasks, then to-do lists, because `useTodoLists` imports `useTasks`. This is safe either way, since the server cascades.
- **`useTasks`:**
  - `NewTask.todoListId` is required. A list this device doesn't know (empty, missing, or deleted elsewhere) is rejected with no op, and gives a Dutch message `TASK_LIST_REQUIRED`. The known lists live in a small shared module, `todoListState.ts`, so `useTasks` can read them without a circular import (branch review).
  - The default position is `max(position in that list) + 1`.
  - `TaskPatch.todoListId` moves a task: it goes to the end of the target list (`max + 1` there) and enqueues a `task.update`.
  - `reorderTasks(taskIds)` requires every id to be in one list, and puts that `todoListId` on the op.
  - A new internal export, `removeTasksOfList(listId)`, removes tasks from the cache and `olderDays` and returns the removed ids. `useTodoLists` uses it.

## 4. Selectors

`taskSelectors.ts` gets a `todoListId` parameter, as the handoff suggests:

- `tasksForDay(tasks, todoListId, date, today?)`;
- `unassignedTasks(tasks, todoListId, today)`.

Both filter on `task.todoListId === todoListId` first, and the rest of each rule is unchanged. Niet ingepland and the rollover are therefore per list: a task in list A never shows in list B. §8.17 is updated.

## 5. What LST-0041's UI needs to keep working (the temporary bridge, marked `LST-0051`)

- `useTaskDay(todoListId: () => string)`. Its `dayTasks` and `unassigned` pass the id to the selectors, and `addToShownDay`/`addUnassigned` pass it to `addTask`.
- `TasksSection` gets a required `todoListId` prop and passes it on. Nothing else changes: `handleBack`, armed delete and the older-day loading stay as they are.
- `HomeView` (Taken section):
  - With at least one to-do list, it renders `<TasksSection :todo-list-id="todoLists[0].id">`.
  - With none, it shows a plain state: `Nog geen takenlijst.` plus a `UiButton` `Takenlijst maken` that calls `createTodoList("Taken")` and so shows that list's day view.
  - The create button only shows once the lists are known on this device (a cache, or a successful pull); before that it reads `Takenlijsten ophalen…`. Otherwise a fresh device before its first sync would create a second `Taken` (branch review).
  - Both carry a `// Tijdelijk (LST-0051): …` comment. LST-0051 replaces this with the overview and show page.
- The specs for `TasksSection`, `useTaskDay`, `HomeView` and `TaskRow` are updated to the new signatures. No other visible change; the Maestro flows don't touch Taken.

## 6. Specs (TDD, per layer)

- **`outbox.spec`/`outbox.tasks.spec`:**
  - compaction of the to-do list ops;
  - per-list `task.reorder` compaction;
  - `blockKeys`/`dependsOn`;
  - `pruneQueueForTodoList`, including a task moved out of the list keeping its ops.
- **`sync.tasks.spec`:**
  - create, update, delete and reorder of to-do lists go to `todo_lists` with owner filters, plus the RPC and its fallback;
  - a duplicate `todo_lists_pkey` counts as done;
  - `task.create`/`task.update` carry `todo_list_id`;
  - a missing `todo_lists` gives `missingTable`, no marks, and the list queue untouched;
  - `pullTodoListsFromServer`: filter, order, mapping, missing table.
- **`storage.tasks.spec`:** the to-do list cache per user, `clearUserData`, and an old task without `todoListId` being rejected.
- **`useTodoLists.spec` (new):**
  - create, rename, delete and reorder;
  - delete removes the list's tasks and drops their queued ops;
  - validation;
  - pull guards.
- **`useTasks.spec`:**
  - `addTask` without a list is rejected with no op;
  - the position is per list;
  - `updateTask({ todoListId })` moves the task to the end of the target list;
  - `reorderTasks` across lists is refused.
- **`taskSelectors.spec`:** Unassigned and the rollover per list (A never in B).
- **`useSync.tasks.spec`:** several pullers per kind.
- **`verify-data-layer.ts`:**
  - the to-do list cache key is isolated per user;
  - `todo_list.create` goes to `todo_lists` with A's `owner_id`;
  - without `todo_lists`, lists still sync.
- Gates: npm ci, lint, typecheck, test, format:check, build, verify:data, then branch review (all three lanes).

## 7. Docs

AGENTS.md (Dutch):

- §4: the `tasks.sql` line, `useTodoLists.ts`, and `TasksSection` with its temporary prop;
- §7.1: the keys, including `lijstjes:todo-lists:<userId>`;
- §7.3: the to-do list ops in the task queue and why, compaction, pruning on delete, `task.reorder` per list, and the deploy gap now covering `todo_lists`;
- §8.17: selectors per list;
- §8.18: the bridge.

## Decisions (commander, 2026-12-07)

1. Column: `title` 1–60 like `lists` (not the issue's `name` 1–160), plus `updated_at`. The PR body notes the deviation.
2. Old dev rows without a list: raise, never delete.
3. Shared task queue plus its own cache key. The old-client argument goes in AGENTS.md §7 and in a spec.
4. The bridge's list is called `Taken`.
5. A task moved to another list goes to the end of that list and keeps its date.
