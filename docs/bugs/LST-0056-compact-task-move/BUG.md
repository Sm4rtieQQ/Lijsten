# LST-0056: Compaction can send a task before its new task list exists

**Date:** 2026-12-08
**Issue:** LST-0056 (Kendo tinkerberg, Lijsten)
**Status:** Fixing
**Source:** full-repo review before release 1.6.0, findings S1 and T9.

## Problem

Offline or inside the 30 s sync debounce: create a task T in task list L1, create a task list L2, and move T to L2 in the detail dialog. The queue is then `todo_list.create L1`, `task.create T@L1`, `todo_list.create L2`, `task.update T@L2`. `compactOutbox` folds the update into the unsent create, at the create's place, so the queue becomes `todo_list.create L1`, `task.create T@L2`, `todo_list.create L2`. The insert breaks the foreign key `tasks.todo_list_id → todo_lists` (`supabase/tasks.sql:65`, `23503`, a permanent error class). The sync pill turns red, and after three tries T is parked until the next full sync. No data is lost, but the user sees a sync error.

A variant fails the same way: the same steps, then delete L1 before the flush. The never-sent `todo_list.create L1` and `todo_list.delete L1` cancel out. A create that kept `T@L1` would then point at a list the server never gets.

## Reproduction Steps

**Failing tests:** `src/lib/outbox.tasks.spec.ts`, describe `compactOutbox — taak naar een andere takenlijst (LST-0056)`.
Run with: `npx vitest run src/lib/outbox.tasks.spec.ts`

On the base (`2a03174`), 5 of the 6 new specs fail. The same-list fold spec passes on both. The flush specs use `fakeSupabase({ rejectNonUuidIds: true })` with an `errorFor` that enforces the `todo_list_id` foreign key like Postgres (`23503`). `fakeSupabase` itself has no FK check, and it was left untouched (LST-0062 owns it).

## Root Cause

`compactOutbox` (`src/lib/outbox.ts`, `case "task.update"`) folded every fresh `task.update` into its fresh `task.create` at the create's queue position. That keeps FIFO only while the update adds no new dependency. A move to another task list adds one: the new list, which may be created after the task.

## Chosen Approach

The commander approved option B (2026-12-08):

- **A (rejected):** fold only when `todoListId` is unchanged, and leave the update in place otherwise. That costs one extra request and still fails the delete-L1 variant.
- **B (chosen):** when `todoListId` changes, move the merged `task.create` to the update's place. It then comes after everything it depends on now, still as one request, and the delete-L1 variant works too. The only operations the create can jump over are `task.reorder` entries that name T. `reorder_tasks` skips ids that don't exist yet, and the create carries T's final position, so the final order is right.

Same-list updates still fold in place, as before.

**Items:** there is no equivalent for list items. No code path changes an item's `listId`. `updateItem` only toggles and renames, and there is no move between lists. So `item.update` folding cannot reorder an item ahead of its list.

## Fix

- `src/lib/outbox.ts`: in `case "task.update"`, fold in place when `target.task.todoListId === entry.task.todoListId`. Otherwise null the old slot and `remember` the merged create at the end of `out`. The doc comment now describes the exception.
- `src/lib/outbox.tasks.spec.ts`: six specs. Compaction order. The same-list fold still in place. A flush in a valid order. A flush after L1 is deleted (nothing parked). A `task.reorder` naming T between the create and the move (final positions right). A move back to L1.

## Verification

- `npx vitest run src/lib/outbox.tasks.spec.ts`: 22/22 pass on the fix; 5 new specs fail on the base.
- Full gates: lint, typecheck, test, format:check, build, verify:data.
