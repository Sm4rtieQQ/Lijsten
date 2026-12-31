# LST-0098: A waiting change of a task completed over 90 days ago is hidden after a restart

**Date:** 2026-12-31
**Issue:** LST-0098, also fixes LST-0107 (Kendo tinkerberg, Lijsten)
**Status:** Fixing
**Source:** Found by reading while working on LST-0089

## Problem

Days from before the 90-day window are loaded online each time they are opened. When a completed
task on such a day has a change that is not sent yet, and the app restarts, the task is missing on
its day until the change is sent. The change itself is safe in the outbox. Expected: the changed
task is on its day.

**LST-0107**, found while fixing this one: a change that is made and sent within one load of such a
day is in neither read of the outbox, so the day shows the old version until it is opened again.

## Reproduction Steps

**Failing test (3a):** `src/composables/useTasks.olderDays.spec.ts`, "toont de gewijzigde taak op
zijn dag" (real sync and storage against the fake server).

```
npx vitest run src/composables/useTasks.olderDays.spec.ts
```

Before the fix: `expected [ 'Dweilen' ] to deeply equal [ 'Dweilen', 'Ramen lappen' ]`.

## Root Cause

Line numbers are those of the base, `fix/lst-0089-queued-change-lost` (d7b894e).

`loadTasksForDay` (`useTasks.ts:487-498`) leaves every task with a waiting operation out of the
server's answer and takes its local version from `olderDays`. That is only in memory: `bind`
(`useTasks.ts:97`) empties it, and the replay at start skips these tasks on purpose because they do
not belong in the copy. After a restart there is no local version, so the task is dropped. The
outbox holds the whole row but is only used to know which tasks to leave out.

LST-0107 has the same place: an answer that was on its way while something changed or was sent can be
from before or after that change, and nothing in it says which. Operations that already left the
outbox can therefore not be laid over it safely.

## Chosen Approach

Lay the waiting operations over the server's answer with `replayTasks`, and ask for the day again
when something was changed or sent during the load (both approved by the commander, 2026-12-31).

The first version replayed the operations sent during the load over the answer instead. The branch
review found that this put a deleted task or an older name back when the answer was already newer, so
it was replaced.

## Fix

`loadTasksForDay` (`src/composables/useTasks.ts`) replays the outbox over the answer (`replayTasks`,
LST-0089) and keeps the tasks that are completed on that day and are not in the copy. `taskIdOf` is
gone. Nothing extra is stored.

An answer only counts when no local change was made (`mutationCount`) and no operation left the
outbox during the request. Otherwise the day is asked for again:

- at most three requests; then the day stays as it was on the screen, local changes included, with
  the existing text for a failed sync;
- not when the user switched or another day is shown (`useTaskDay` passes that check); nothing of
  the old answer is applied;
- an operation that keeps waiting, offline or parked, is not a change and costs no extra request.

## Verification

Pending.

## Notes / Follow-ups

None.
