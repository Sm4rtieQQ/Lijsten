# LST-0096: Full storage: a change that was already sent is overwritten after a restart

**Date:** 2026-12-30
**Issue:** LST-0096 (Kendo tinkerberg, Lijsten), with three more cases in comment #772
**Status:** Fixing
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

**Failing tests (3a):** `src/composables/sentChange.spec.ts`, now seven cases (first five), with the real sync and
storage and a fake server. `Storage.prototype.setItem` throws a `QuotaExceededError` for the copies.

```
npx vitest run src/composables/sentChange.spec.ts
```

On the base (`fix/lst-0089-queued-change-lost`, d7b894e) all five fail.

## Root Cause

Line numbers are those of the base (d7b894e).

An operation leaves the outbox in two places: `settle` after sending (`sync.ts:171-177`, now `takeOutSent`) and
`compactOutbox` before sending (`sync.ts:131-132`, a row that was made and deleted). Neither checks
that the local copy holds the change. The copy was saved right after the outbox, but that write may
fail without a message (`useLists.ts:98`, `useTasks.ts:139`, `useTodoLists.ts:94`). From then on
neither the outbox nor the copy holds the change, so the replay at start (`useLists.ts:144`,
`useTasks.ts:101`, `useTodoLists.ts:59`) has nothing to put over the old copy. All five cases come
from this one moment.

## Chosen Approach

Approved by the commander on 2026-12-30: put the operations that leave the outbox into the stored
copy at that moment, with the replay functions of LST-0089. Conditions: no extra write when the copy
is already right or ahead; only what was sent, or merged away by `compactOutbox`; no copy after the
storage was cleared or where none exists; a failing write leaves the old copy and the shorter outbox.

## Fix

New file `src/lib/sentCopy.ts` (`keepInCopy`), called from `flushOutbox` in `sync.ts`: right after
the merged outbox is saved, and at the end of a run after `saveMeta`. It writes only when a restart
would show something else without the operations that leave. If the full result does not fit, every
copy of that outbox gets only the operations that leave. After merging, only those are written, so
the waiting operations do not take the room that the outbox needs during sending.

The 90-day window moved to `src/lib/taskWindow.ts`, shared with `useTasks.ts`.

**Tests.** `sentChange.spec.ts` (real sync, no free character), `sentCopy.spec.ts` (the conditions),
and the random test in `restart.spec.ts`, which now sends for real and no longer leaves out rows that
were made and deleted.

## Verification

Not verified yet.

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

- **A device that never saved a copy** stays without one: a partial copy would count as everything
  there is. After an offline restart, sent changes are out of sight there until the next pull.
- **Deleting a task list can leave a stale copy (LST-0093).** `pruneQueueForTodoList` drops the
  waiting operations of its tasks. If such a task was in the copy under another list, it shows there
  again after an offline restart, until the next pull. Nothing that was sent is overwritten.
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
