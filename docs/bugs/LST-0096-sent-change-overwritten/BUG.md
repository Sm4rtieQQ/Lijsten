# LST-0096: Full storage: a change that was already sent is overwritten after a restart

**Date:** 2026-12-30
**Issue:** LST-0096 (Kendo tinkerberg, Lijsten), with three more cases in comment #772
**Status:** Verified
**Source:** Found by reading while working on LST-0089; reproduced here

## Problem

With a full storage a change fits in the outbox while the local copy of the lists or tasks cannot be
saved. LST-0089 covers the time the change waits in the outbox. Once it is sent it leaves the
outbox, and then nothing on the device holds it. After a restart the app shows the old copy, and:

- the next change to the same item or task sends the whole old row, over the values that were sent;
- a row that was made and deleted before a sync is back;
- a waiting item in a new list that was already sent is not visible.

Without internet this lasts until the next pull. With internet it can still happen when the person
edits before the first pull arrives.

Expected: after a restart the copy holds what was sent, and a new change builds on it.

## Reproduction Steps

**Failing tests (3a):** `src/composables/sentChange.spec.ts`, seven cases, with the real sync and
storage and a fake server. `Storage.prototype.setItem` throws a `QuotaExceededError` for the copies.

```
npx vitest run src/composables/sentChange.spec.ts
```

On the base (`fix/lst-0089-queued-change-lost`, d7b894e) all seven fail.

## Root Cause

Line numbers are those of the base (d7b894e).

An operation leaves the outbox in two places: `settle` after sending (`sync.ts:171-177`, now `takeOutSent`) and
`compactOutbox` before sending (`sync.ts:131-132`, a row that was made and deleted). Neither checks
that the local copy holds the change. The copy was saved right after the outbox, but that write may
fail without a message (`useLists.ts:98`, `useTasks.ts:139`, `useTodoLists.ts:94`). From then on
neither the outbox nor the copy holds the change, so the replay at start (`useLists.ts:144`,
`useTasks.ts:101`, `useTodoLists.ts:59`) has nothing to put over the old copy. All seven cases
come from this one moment.

## Chosen Approach

Approved by the commander on 2026-12-30: put the operations that leave the outbox into the stored
copy at that moment, with the replay functions of LST-0089. Conditions: no extra write when the copy
is already right or ahead; only what was sent, or merged away by `compactOutbox`, is a reason to
write; no copy after the
storage was cleared or where none exists; a failing write leaves the old copy and the shorter outbox.

## Fix

New file `src/lib/sentCopy.ts` (`keepInCopy`), called from `flushOutbox` in `sync.ts`: right after
the merged outbox is saved, and at the end of a run after `saveMeta`. It writes only when a restart
would show something else without the operations that leave. The full result
holds the waiting operations too, like the copy after any normal change. If it does not fit, every
copy of that outbox gets only the operations that leave. After merging, only those are written, so
the waiting operations do not take the room that the outbox needs during sending.

Saving the sync meta is now best effort in `flushOutbox`, as it already was in `markSynced`. It came
between the shorter outbox and the copy and could throw: one change is sent, the connection drops,
and the error marks of the failed operations take the room. The sent change was then in neither
place and the run rejected. Found by all three reviewers; the spec in `sentCopy.spec.ts` fails
without it.

The 90-day window moved to `src/lib/taskWindow.ts`, shared with `useTasks.ts`.

**Tests.** `sentChange.spec.ts` (real sync, no free character), `sentCopy.spec.ts` (the conditions),
and the random test in `restart.spec.ts`, which now sends for real and no longer leaves out rows that
were made and deleted.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** b7bb49a
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/sentChange.spec.ts`, run with `npx vitest run src/composables/sentChange.spec.ts`. Result on HEAD: **PASS**.

```
 Test Files  1 passed (1)
      Tests  7 passed (7)
```

The same spec on a `git archive` copy with the source of the base d7b894e fails all seven cases, each on an assertion about the reported defect (old value sent over the sent one, deleted row back, waiting row not visible): `Tests  7 failed (7)`.

The sync meta spec in `src/lib/sentCopy.spec.ts` (`past alleen de sync-meta niet, dan komt het verstuurde toch in de kopie`), run with b0c5980's `src/lib/sync.ts`, fails on the content of the copy: `Tests  1 failed | 13 passed (14)`. It passes on HEAD.

Full suite on HEAD: 94 files, 1148 tests passed. `vue-tsc -b` and `eslint src` are clean.

### Regression scan

| File                                                         | Change | Note                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/lib/sync.ts                                              | OK     | `takeOutSent` keeps the old `settle` result. `keepInCopy` runs after the shorter outbox is saved and, at the end, after the meta. The cleared-storage return still comes first. Saving the meta now swallows only a full storage (`storageWasFull`), as described in Fix; the run still returns its error. |
| src/lib/sentCopy.ts                                          | OK     | Writes only when a restart would differ, makes no copy where none exists, and catches only a full storage.                                                                                                                                                                                                 |
| src/lib/taskWindow.ts, src/composables/useTasks.ts           | OK     | Window logic moved unchanged; `TASK_WINDOW_DAYS` is still exported from `sync.ts`.                                                                                                                                                                                                                         |
| src/composables/restart.spec.ts                              | OK     | Stronger: really sends, and the exclusion of made-and-deleted rows is gone. No test was removed or weakened.                                                                                                                                                                                               |
| src/lib/sentCopy.spec.ts, src/composables/sentChange.spec.ts | OK     | New specs; no debug instrumentation in the diff under `src`.                                                                                                                                                                                                                                               |
| AGENTS.md, CHANGELOG.md                                      | OK     | Describe the behaviour of the code.                                                                                                                                                                                                                                                                        |

### Required fixes before PR

None.

## Notes / Follow-ups

- **Merge step with PR #121 (LST-0070).** There a parked operation that succeeds leaves the outbox in
  the middle of a run: `succeeded()` calls `settle()`. That function is `takeOutSent()` here, so the
  merge has no conflict at that place but the typecheck fails with `Cannot find name 'settle'`.
  Whoever merges second replaces that `settle();` with:

  ```ts
  const { leaving, after } = takeOutSent();
  keepInCopy(userId, kind, { before: leaving, leaving, after }, backend);
  ```

  Only the leaving operations go in, so waiting text does not take the room that the rest of the run
  needs. Only renaming the call is not enough: with a full storage, an app that is closed before the
  run ends then loses the change from both places. Checked in a trial merge: the whole test suite
  passes with this step, and a spec for that moment fails without it.

- **A copy that does not fit even after sending** stays as it was, and sending goes on (a condition
  of the approved approach). The old problem then remains until the next pull.
- **A device that never saved a copy** stays without one: a partial copy would count as everything
  there is. After an offline restart, sent changes are out of sight there until the next pull.
- **Deleting a task list can leave a stale copy (LST-0093).** `pruneQueueForTodoList` drops the
  waiting operations of its tasks. If such a task was in the copy under another list, it shows there
  again after an offline restart, until the next pull. One rare case can also lose a
  sent value: the task was renamed and sent, a later move to the deleted list was still waiting, and
  the storage is full. The copy then has the old name. Found in review by reading, not reproduced.
- **A dropped `list.reorder` (LST-0097)** can leave the old order of the lists until the next pull.
  `deleteList` leaves no other stale copy: its `list.delete` stays in the outbox. Adding an operation
  never removes one.
- **An older order of tasks can win over a later move (LST-0099, older than this branch).** Merging
  puts a later move of a new task into its create, which comes before an order made in between. The
  server then ends at the place from the order, not at the last place the person chose. With 3000
  seeds the random test finds only this (seed 281): the place in the copy is the one the server
  gets, and differs from the screen. The 150 seeds in the spec do not hit it.
- **Deliberate breakages, each caught by a spec:** no call after sending, no call after merging,
  always writing, no fallback, making a copy where none exists, counting a sent operation that was
  already taken out of the outbox, and writing waiting operations after merging.
