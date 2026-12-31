# LST-0111: a deleted task list stays on the server behind a refused change of an old task

**Date:** 2026-12-31
**Issue:** LST-0111 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

Change a task that was completed more than 90 days ago, let the server refuse
that change, restart the app and delete the task's list. The list disappears
from the screen, but the delete never reaches the server for as long as the
refusal lasts. Other devices keep showing the list.

## Reproduction Steps

**Failing test (3a):** `src/composables/oldTaskListDelete.spec.ts` (real
composables, sync and storage, fake server)
Run with: `npx vitest run src/composables/oldTaskListDelete.spec.ts`

On the code before the fix 7 of the 19 specs fail:

- A refused rename, with the task's day not opened after the restart, and with
  the day opened again.
- A rename refused once, not parked yet.
- A refused move into the list, with and without `fromTodoListId`.
- Two tabs: the other tab does not know the task (renamed, or unticked).

The 12 that pass before the fix guard what must not change:

- No restart (the task is still in memory); unticked, and unticked and ticked
  again (both back in the cache); a refused delete of the task.
- A move out of the list (the list delete must wait), and a move into the list
  followed by deleting the task.
- Two list deletes, the first waiting for a task that goes with the second, with
  the new order of the other lists kept.
- A change that is refused only after the list was deleted (still open, below).
- Two tabs, nothing refused: a task made in or moved into the list by the other
  tab goes with the list; a new or an old task that the other tab moves out after
  the delete survives.

The same route was walked once through the mounted screens (`TasksSection`, the
detail dialog and `TodoListsOverview`): previous day until the old day, rename,
three refusals, restart, delete the list. The list was gone from the screen and
still on the server.

## Root Cause

`deleteTodoList` (`src/composables/useTodoLists.ts:146`) asks `taskIdsOfList`
(`src/composables/useTasks.ts:446`) which tasks go with the list. That looks only
at the cache and at the older days loaded in this session. After a restart a task
completed before the 90-day window is in neither, only in the queue. Its waiting
`task.update` is therefore not pruned, its id ends up in `waitForTaskIds`, and
`todo_list.delete` waits behind the refused update. Opening the day again does not
help: `loadTasksForDay` leaves out a task that has a waiting change.

## Chosen Approach

`deleteTodoList` also counts tasks that only the queue knows: in memory in no
list, without a waiting `task.delete`, and refused at least once or parked. The
existing prune keeps those whose last waiting change puts them in this list
(approved by the commander, 2026-12-31, in this narrower form).

Not taken:

- Every queue-only task, also when nothing was refused. A task that another tab
  made or changed in the list, and moves out after the delete, would then be
  lost; today it survives. Two specs guard that.
- Only tasks completed before the 90-day window. The old task in the case above
  would still be lost.
- Only leaving these tasks out of `waitForTaskIds`. The list would go, but the
  refused change would stay in the queue.

## Fix

- `wasRefused` (`src/lib/outbox.ts`): `rejections` above 0, or parked. Not
  `lastError`, which a temporary error sets too.
- `refusedQueueOnlyTaskIds` (`src/composables/useTasks.ts`) lists those tasks.
- `deleteTodoList` (`src/composables/useTodoLists.ts`) passes them to
  `pruneQueueForTodoList` with the tasks of the list. The prune is unchanged.

**A queue from before `fromTodoListId`:** the waiting change is dropped without a
`task.delete`. A task that was already in the list goes with it; a task that was
moved into it stays in its old list. Rather one task too many than one lost, the
rule the prune already had.

## Verification

## Notes / Follow-ups

- **Still open:** a change that is refused for the first time after the list was
  deleted. The list delete then waits until the refusal stops, as before.
- **Not changed (LST-0102):** a refused change of a task, the list deleted in
  another tab, and then the task moved out in the first tab: the task is lost,
  before and after this fix.
- An old task with a waiting change is missing from its day after a restart:
  LST-0098. A move to a list that was deleted on another device holds the delete
  of the old list for good: filed separately.
- Shopping lists do not have this bug by reading: `pruneQueueForList` matches on
  the list id in the queue, not on memory.
