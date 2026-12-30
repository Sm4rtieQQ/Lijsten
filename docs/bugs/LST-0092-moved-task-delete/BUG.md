# LST-0092: A moved task is deleted with its old task list

**Date:** 2026-12-30
**Issue:** LST-0092 (Kendo tinkerberg, Lijsten)
**Status:** Verified
**Source:** found while building LST-0070, which does not change this code.

## Problem

Offline or inside the 30 s sync debounce: move a task from task list A to B, delete A, then change the task again (rename, date or tick). At the next sync the delete of A goes out before the move. On the server the task is still in A, so it is deleted with the list (`on delete cascade`, `supabase/tasks.sql`). The later `task.update` then matches no row and counts as sent, so the task is lost without an error.

## Reproduction Steps

**Failing test (3a):** `src/lib/outbox.movedTask.spec.ts`
Run with: `npx vitest run src/lib/outbox.movedTask.spec.ts`

On the base (`c61e9ee`), 9 of the 15 specs fail. The other 6 guard behaviour that was already right. The flush specs are the end-to-end proof: they use `fakeSupabase` with an `errorFor` that adds the foreign key and the cascade. No real server was used.

## Root Cause

`compactOutbox` (`src/lib/outbox.ts`, `case "task.update"`) drops the earlier fresh `task.update` and puts the merged one at the later place. The queue `task.update T@B`, `todo_list.delete A`, `task.update T@B` becomes `todo_list.delete A`, `task.update T@B`. `waitForTaskIds` on the delete does not help: `readyEntries` only holds the delete behind a move that is blocked, not behind one that stands later in the queue.

## Chosen Approach

The commander approved option C (2026-12-30):

- **A (rejected):** leave the earlier update in place, so both go out. If B was created offline and is deleted after the task moved on to C, `pruneQueueForTodoList` has already removed B's create. The first update then gets `23503` every time and is parked, and the delete of A and the move to C wait behind it.
- **B (rejected):** one merged update before the delete. That is unsafe when C is created after the delete.
- **C (chosen):** keep merging into the later update, and move the passed `todo_list.delete` to right after it.

## Fix

- `src/lib/outbox.ts`, `case "task.update"`: after merging, every `todo_list.delete` between the dropped update and the new one that names the task in `waitForTaskIds` moves behind the new update. The deletes keep their order and their content (`opId`, attempts, error), also when already tried or parked. Moving later is safe: nothing queued after the delete refers to the deleted list, and `flushOutbox` compacts before it sends anything and settles by `opId`.
- `src/lib/outbox.movedTask.spec.ts`: 15 specs. The four steps; A to B to C; B also deleted; a tried or parked move; a tried or parked delete; two deletes; one delete that names two tasks; the task itself deleted; an unsent `task.create` (LST-0056); compacting twice.
- `AGENTS.md` §7.3 and `CHANGELOG.md` (1.6.0): one line each.

## Verification

**Verified:** 2026-12-30 by bug-fix-verifier
**Reviewed against commit:** e4b46c1
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/lib/outbox.movedTask.spec.ts` → ran with `npx vitest run src/lib/outbox.movedTask.spec.ts`. Result: **PASS**.

```
 Test Files  1 passed (1)
      Tests  15 passed (15)
```

The same specs against `origin/development`'s `src/lib/outbox.ts` (in a scratchpad copy of HEAD, worktree untouched): 9 failed, 6 passed, as Reproduction Steps says. Full suite on HEAD: 1050 passed. `vue-tsc -p tsconfig.app.json`, eslint and prettier (on the two source files) are clean. The server side is `fakeSupabase` with a simulated foreign key and cascade; no real server was used.

### Regression scan

| File                                     | Change | Note                                                                                                                                                                                                                                                                                   |
| ---------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/lib/outbox.ts (`case "task.update"`) | OK     | Only a `todo_list.delete` naming the task in `waitForTaskIds`, between the dropped and the new update, moves. `useTodoLists.deleteTodoList` fills that field from the pending task creates/updates. Moved deletes are not indexed in `last` or `taskReorders`, so no index goes stale. |
| src/lib/outbox.movedTask.spec.ts         | OK     | New, 15 specs; no existing test changed.                                                                                                                                                                                                                                               |
| AGENTS.md, CHANGELOG.md                  | OK     | One line each, matching the code.                                                                                                                                                                                                                                                      |

### Required fixes before PR

None.

## Notes / Follow-ups

- Other merges, checked by reading: `task.reorder` never moves a task to another list. `task.delete` drops the update, but the task has to go anyway. A never-sent `task.create` can pass the delete, but the server has no row to cascade. Items never change list, so items and regular lists do not have this hole.
- Found by the branch review, already there before this fix and not changed here:
  - `pruneQueueForTodoList` also drops an unsent move **into** the deleted list. Move a task from A to B and delete B before the sync: the server keeps the task in A, so it should come back at the next pull. The dropped move was confirmed with a local probe; the return at the pull is from reading the code.
  - A `task.update` that matches no row on the server counts as sent (`src/lib/sync.ts`), so such a change disappears without an error.
  - A queue that the old code already compacted and saved in the wrong order is not repaired. Tasks are not released yet, so only development and test devices can have one.
