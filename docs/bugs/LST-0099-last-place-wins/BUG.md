# LST-0099 and LST-0131: The last place chosen for a task gets lost

**Date:** 2027-01-01
**Issue:** LST-0099 and LST-0131 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

An older order of tasks reaches the server after a newer place of one of those tasks, and puts the old place back. The
next pull brings that old place to the device. Only the position is wrong; no task is lost.

- **LST-0099:** offline, a task is made, put in another order and then moved.
- **LST-0131:** an order waits behind a refused new task. Another task in that order is moved, and that move is sent at
  once. When the refused task is accepted or deleted, the order is sent after all.

## Reproduction Steps

**Failing test (3a):** `src/composables/lastPlaceWins.spec.ts` (real sync and storage, fake server)
Run with: `npx --no-install vitest run src/composables/lastPlaceWins.spec.ts --maxWorkers=1`

On the base (`f0c87fb`) the 4 reproduction tests fail: LST-0099 with the arrows and with dragging, LST-0131 with the
refused task accepted and deleted. The other tests in the file were added with the fix.

## Root Cause

A `task.reorder` sets the position of every task it names. A `task.create` and a `task.update` carry a position too, so
the one that is sent last wins.

- **LST-0099:** `compactOutbox` (`src/lib/outbox.ts`) folds a later `task.update` in the same list into the create, and
  leaves the create where it was: before the `task.reorder`. The newer position is then sent first.
- **LST-0131:** `readyEntries` lets the `task.update` of another task overtake a `task.reorder` that waits. That is
  intended (#10), but `flushOutbox` (`src/lib/sync.ts`) then removes the sent update and leaves the order unchanged, so
  nothing remembers that the order is out of date for that task.

Lists and list items do not have this bug (read, not tested). They only get another place through a reorder. An
`item.update` does send a position, but that is the index from the last reorder. A new item goes on top and an older
reorder does not name it. Updates and creates of lists send no position.

## Chosen Approach

Approved by the commander, two commits: move the create behind a reorder that names its task (LST-0099), and blank the
place of a sent task in the older orders that still wait (LST-0131).

## Fix

- **LST-0099** (`compactOutbox`): the merged create moves to the place of the update when a `task.reorder` in between
  names the task. This is the path that a move to another list already used (LST-0056).
- **LST-0131** (`withoutSent`, called by `currentQueue` in `src/lib/sync.ts`): when a `task.create` or `task.update` has
  been sent, every older waiting `task.reorder` gets `SENT_PLACE` instead of that task's id. The other tasks keep their
  index, and the server skips the unknown id. A newer reorder is not touched. The sent operation and the old place leave
  the queue in one storage write, also when the storage is full.
- `SENT_PLACE` does not count in `dependsOn`, nor when a newer reorder replaces an older one.

**The moved create passes nothing it may not pass.** A later update in the same list means that the task and its list
still exist on the device, so no delete of either lies in between. Every untried change of the task is already folded
into the create, and a tried one cannot exist behind a create that was never tried, because it waits for that create.

## Verification

**Verified:** 2027-01-01 by bug-fix-verifier
**Reviewed against commit:** 3d1a237
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/lastPlaceWins.spec.ts` → ran with
`npx --no-install vitest run <files> --maxWorkers=1`.

- HEAD: **PASS**. One run with this spec, `outbox.tasks`, `outbox` and `sync`: 4 files, 69 tests. A second run with
  this spec and 11 related sync, outbox, storage and replay specs: 12 files, 264 tests.
- `src/lib/outbox.ts` and `src/lib/sync.ts` from `f0c87fb` (temporary swap, restored): **FAIL**, 7 of 7 tests. These
  include the 4 reproduction tests of LST-0099 (arrows, dragging) and LST-0131 (accepted, deleted). The other 3 were
  added with the fix.

Neither bug reproduces. Typecheck, lint and build were not run.

### Regression scan

| File                                | Change | Note                                                                                                                                                                                                                                                               |
| ----------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| src/lib/outbox.ts (`compactOutbox`) | OK     | The merged create only moves further back, and only when a reorder in between names the task. No operation is dropped by the move.                                                                                                                                 |
| src/lib/outbox.ts (`withoutSent`)   | OK     | Removes only the sent `opId`s. Changes only older `task.reorder` entries, and only the ids of tasks that were just sent. Newer reorders stay as they are.                                                                                                          |
| src/lib/outbox.ts (`SENT_PLACE`)    | OK     | Keeps the index of the other tasks; `reorder_tasks` and its per-row fallback match no row for this id. It no longer makes a reorder wait, which is right because that reorder no longer writes the task.                                                           |
| src/lib/sync.ts (`currentQueue`)    | OK     | The sent operation and the blanked place are saved in one write, also on the full-storage paths. The list of pending operations in memory keeps the old ids, but a reorder that is skipped stays skipped for the rest of that run, so it cannot be sent with them. |

No error handling was removed, no test was weakened and no debug logging was left behind.

### Required fixes before PR

None.

## Notes / Follow-ups

Known limits, found by reading in the branch review and not tested. Only the order is wrong, no task is lost.

- A moved create arrives on the server, but its response is lost. If the older order is released before the retry, it
  puts the old place back, and the server ignores the retried create. This already happened before the fix. Solved in
  LST-0143.
- An order is made while the storage is full, and the app restarts. If another device with a clock that runs ahead
  changed one of those tasks, the app shows that task in its old place. Changing the task then sends that place, and the
  waiting order no longer corrects it. Device and server show the same place.
