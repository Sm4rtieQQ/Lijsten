# LST-0099 and LST-0131: The last place chosen for a task gets lost

**Date:** 2027-01-01
**Issue:** LST-0099 and LST-0131 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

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

## Notes / Follow-ups
