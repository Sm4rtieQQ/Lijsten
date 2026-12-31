# LST-0098: A waiting change of a task completed over 90 days ago is hidden after a restart

**Date:** 2026-12-31
**Issue:** LST-0098, also fixes LST-0107 (Kendo tinkerberg, Lijsten)
**Status:** Verified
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
LST-0089) and keeps the tasks that are completed on that day and are not in the copy. Nothing extra
is stored.

An answer only counts when no local change was made (`mutationCount`) and no operation left the
outbox during the request, unless another operation of the same task still waits and goes over the
answer. Otherwise the day is asked for again:

- at most three requests; then the day stays as it was on the screen, local changes included, with
  the existing text for a failed sync;
- not when the user switched, another day is shown or the screen is closed (`useTaskDay` passes that
  check); nothing of the old answer is applied;
- an operation that keeps waiting, offline or parked, is not a change and costs no extra request, also
  when waiting operations of a task are merged just before sending: while a later operation of
  the same task still waits, that one is leading. Merged reorders and task list changes, and a task
  made and deleted before it was sent, can cost an extra request. An unreadable operation in the queue is skipped, as
  the replay already does.

`useTaskDay` now judges a result by visit instead of by date. Leaving a day and coming back while the
first load still runs would otherwise end the new loading state early. This also removes an older
defect: a failed first load left its message on the day although the second load succeeded.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 3253752
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useTasks.olderDays.spec.ts` -> ran with `npx vitest run src/composables/useTasks.olderDays.spec.ts`. Result: **PASS** (36/36, LST-0098 and LST-0107). `useTaskDay.spec.ts`: 20/20. Full suite, run on its own: 93 files, 1166 tests passed. `vue-tsc -b`, `eslint .` and Prettier on the changed files are clean.

The failure without the fix was measured at f11f867, with the base versions of `useTasks.ts` and `useTaskDay.ts` put in place temporarily: 15 of the 33 tests at that commit failed, including the named repro:

```
toont de gewijzigde taak op zijn dag, en bewaart hem niet in de kopie
AssertionError: expected [ 'Dweilen' ] to deeply equal [ 'Dweilen', 'Ramen lappen' ]
```

### Regression scan

| File                                               | Change | Note                                                                                                                                                                                                      |
| -------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useTasks.ts` `loadTasksForDay` / `showOlderDay`   | OK     | Replays the outbox over the answer; at most three requests; a user switch still drops the answer. A task operation that left counts as covered only while another operation of the same task still waits. |
| `useTasks.ts` `loadTasksForDay`                    | MINOR  | Merged `task.reorder` and `todo_list.*` operations, and a never-sent create and delete pair, can cost one extra request. No wrong data. Found by reading, not tested.                                     |
| `useTasks.ts` `loadTasksForDay`                    | MINOR  | A change made and sent within one load by another browser tab is not seen (see Notes). Found by reading, not tested.                                                                                      |
| `useTaskDay.ts`                                    | OK     | A result is judged per visit instead of per date, also when the screen is closed.                                                                                                                         |
| `replayQueue.ts` `isReadable`                      | OK     | Only exported; the logic is unchanged.                                                                                                                                                                    |
| `useTaskDay.spec.ts`, `useTasks.olderDays.spec.ts` | OK     | Tests added. The one assertion removed from the "go to today" test is covered by the new visit test.                                                                                                      |
| `AGENTS.md`, `CHANGELOG.md`                        | OK     | Describe the fix. No debug instrumentation in `src`.                                                                                                                                                      |

### Required fixes before PR

None.

## Notes / Follow-ups

- Known limit: a change that another browser tab both makes and sends within one load of the day is
  not seen by this tab, so the old version can show until the day is opened again.
