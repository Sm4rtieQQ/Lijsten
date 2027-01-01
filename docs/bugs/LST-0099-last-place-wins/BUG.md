# LST-0099 and LST-0131: The last place chosen for a task gets lost

**Date:** 2027-01-01
**Issue:** LST-0099 and LST-0131 (Kendo tinkerberg, Lijsten)
**Status:** Diagnosed

## Problem

An older order of tasks reaches the server after a newer place of one of those tasks, and puts the old place back. The
next pull brings that old place to the device. Only the position is wrong; no task is lost.

- **LST-0099:** offline, a task is made, put in another order and then moved.
- **LST-0131:** an order waits behind a refused new task. Another task in that order is moved, and that move is sent at
  once. When the refused task is accepted or deleted, the order is sent after all.

## Reproduction Steps

**Failing test (3a):** `src/composables/lastPlaceWins.spec.ts` (real sync and storage, fake server)
Run with: `npx --no-install vitest run src/composables/lastPlaceWins.spec.ts --maxWorkers=1`

On the base (`f0c87fb`) all 4 tests fail: LST-0099 with the arrows and with dragging, LST-0131 with the refused task
accepted and deleted.

## Root Cause

A `task.reorder` sets the position of every task it names. A `task.create` and a `task.update` carry a position too, so
the one that is sent last wins.

- **LST-0099:** `compactOutbox` (`src/lib/outbox.ts`) folds a later `task.update` in the same list into the create, and
  leaves the create where it was: before the `task.reorder`. The newer position is then sent first.
- **LST-0131:** `readyEntries` lets the `task.update` of another task overtake a `task.reorder` that waits. That is
  intended (#10), but `flushOutbox` (`src/lib/sync.ts`) then removes the sent update and leaves the order unchanged, so
  nothing remembers that the order is out of date for that task.

List items are not affected: an `item.update` never changes the position.

## Chosen Approach

## Fix

## Verification

## Notes / Follow-ups
