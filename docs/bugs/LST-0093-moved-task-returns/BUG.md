# LST-0093: a task moved into a list that is then deleted comes back in its old list

**Date:** 2026-12-31
**Issue:** LST-0093 (Kendo tinkerberg, Lijsten), with the full-storage cases in comments #775 and #778
**Status:** Verified

## Problem

Move task T from task list A to B, then delete B before the move reached the
server. T disappears with B, but the next sync brings it back in A. With a full
storage it also comes back in A after a restart without internet, possibly with
a name that was already changed and sent.

## Reproduction Steps

**Failing test (3a):** `src/composables/movedTaskListDelete.spec.ts` (real sync
and storage, fake server with the foreign key and the cascade of `tasks.sql`).
Run with: `npx vitest run src/composables/movedTaskListDelete.spec.ts`

On the code before the fix 15 of the first 18 specs failed (more were added with
the fix). The three that passed:

- B is deleted while the move is being sent and the move **succeeds**: the
  server has T in B by then, so the cascade takes it.
- A task the server never got: nothing stays in the queue.
- Another tab moved T to C and **sent** that: T stays in C.

## Root Cause

`pruneQueueForTodoList` (`src/lib/outbox.ts:339`) drops every waiting operation
on the tasks that are now in the deleted list, and `deleteTodoList`
(`src/composables/useTodoLists.ts:141`) relies on the server's cascade for the
tasks themselves. The cascade only takes tasks that are in B **on the server**.
If the dropped operation was the move into B, T is still in A there, so nothing
deletes it and the next pull returns it. Nothing in the queue mentions T any
more either, so a stored copy that is behind (full storage) shows T again at the
next start, in the state that copy still had.

## Chosen Approach

When a list is deleted, queue a `task.delete` for each task that a **waiting**
operation moved into it from another list, before the `todo_list.delete`
(approved by the commander, 2026-12-31). Every other task is left to the
cascade, as before.

Alternatives not taken:

- **Wide form:** a `task.delete` for every task in the list with any waiting
  operation. Simpler, but if another device moved T from B to C while a rename
  of T waits here, it would delete T from C. Today T survives there.
- **Keep the move:** leave the move in the queue and let the cascade take T once
  it is in B. Needs B to exist on the server first (B may be new and unsent),
  and a parked or refused move would hold the delete of B, or bring T back.

## Fix

- `task.update` carries `fromTodoListId`, the list the task was in before the
  change (`types/sync.ts`, set in `useTasks.ts`). A merged update keeps the
  origin of the earliest one (`compactOutbox`). Retries and parking keep the
  whole entry; `idMigration.ts` rewrites the field. PR #121 (LST-0070) adds the
  same field with the same name, meaning and merge rule.
- `pruneQueueForTodoList` (`outbox.ts`) decides per task on screen in the list:
  - moved here by a waiting change: drop its updates, add one `task.delete`. A
    create that was not tried stays, because it may be in flight; if it is not,
    `compactOutbox` removes both and no request for T goes out;
  - only another change waiting: drop it, no `task.delete`;
  - its last waiting change puts it in another list (another tab moved it on):
    keep its operations, `todo_list.delete` waits for them.
- A task with a `task.delete` is not in `waitForTaskIds`, so a refused or parked
  delete of T does not hold the delete of B.
- **Queue saved by an older version (no `fromTodoListId`):** the list of an
  earlier waiting operation on T counts as its origin. A lone old update into B
  can be a move or a rename; no `task.delete` then. The same when such an old
  update is merged with a newer move that does know its origin: the origin stays
  unknown. At worst T returns in its old list, as today; no task is lost.
- **Create already merged with its move** (storage full): the stored copy still
  shows T in the old list, and that is the only trace. It then gets the
  `task.delete` too.
- `restart.spec.ts` no longer skips lists with a waiting move; that exclusion
  existed because of this bug.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** b0d09f6 (diff base 31826a1)
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/movedTaskListDelete.spec.ts` -> ran with `npx vitest run src/composables/movedTaskListDelete.spec.ts`. Result: **PASS**.

```
Test Files  1 passed (1)
     Tests  22 passed (22)
```

Control run: the same spec on a copy outside the worktree, with `outbox.ts`,
`idMigration.ts`, `types/sync.ts`, `useTasks.ts` and `useTodoLists.ts` taken
from 31826a1: 15 failed, 7 passed. The spec therefore does demonstrate the
defect, including the #775 and #778 full-storage cases.

Also on HEAD: full suite 96 files / 1193 tests passed, `vue-tsc --noEmit -p
tsconfig.app.json` clean, `eslint src/lib src/composables src/types` clean.

### Regression scan

| File | Change | Note |
|------|--------|------|
| src/lib/outbox.ts | OK | `task.delete` only for tasks a waiting change moved into the list; compaction keeps the earliest origin |
| src/composables/useTodoLists.ts | OK | Deleted tasks left out of `waitForTaskIds` |
| src/composables/useTasks.ts | OK | Origin read before `place()`; comment update |
| src/types/sync.ts, src/lib/idMigration.ts | OK | Optional field, rewritten by the migration |
| src/composables/restart.spec.ts | OK | Exclusion removed, so the random test now covers more |
| src/lib/idMigration.spec.ts, src/lib/outbox.todoLists.spec.ts | OK | Cases added; the queue length 3 -> 4 follows from the extra seeded entry |
| AGENTS.md, CHANGELOG.md | OK | Match the behaviour |

No debug output, removed error handling or weakened types found.

### Required fixes before PR

None. The limits under Notes / Follow-ups (LST-0102 and the LST-0096 full-storage
case) remain open and were not verified here.

## Notes / Follow-ups

- Included in this fix: another tab moved T from B to C and has not sent it;
  this tab still shows T in B and deletes B. T stays in C.
- Known, not fixed here (LST-0102): another tab moved T from A to B and has not
  sent it; this tab still shows T in A and deletes B. The move is sent, then the
  cascade deletes T.
- Known limit from LST-0096, unchanged: if the stored copy still does not fit
  when the operations are sent, the old copy stays and a restart without
  internet can show T until the next pull.
- Extra check, not committed: random sequences of creating, moving, renaming and
  deleting with real sync and storage. 2000 runs with refused and parked sends
  (469 ended with something parked): 0 failures with the fix, 57 with the old
  code. 3000 runs with failing connections, changes made during a send and, in
  2000 of them, a full storage until the send: 0 failures.
- Considered after the branch review: let that merge take the newer origin. Not
  done: PR #121 (LST-0070) reads a missing origin as "unknown" and then also
  drops the waiting list deletes, so the cascade cannot take the task. An origin
  that looks known but is not would lose that protection. Keeping the two
  updates apart was tried too and lost a task in 1 of 2000 random runs.
- Known limit: a `task.create` that is being sent while its task is moved and
  the new list deleted, and that the server then refuses for good, stays parked
  with the `task.delete` behind it. Deleting such a task by hand already does
  the same on the base; before this fix the list delete cleared the queue.
- After the verifier's commit (b0d09f6) only comments, one spec and Markdown
  changed.
