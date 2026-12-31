# LST-0098: A waiting change of a task completed over 90 days ago is hidden after a restart

**Date:** 2026-12-31
**Issue:** LST-0098 (Kendo tinkerberg, Lijsten)
**Status:** Verified
**Source:** Found by reading while working on LST-0089

## Problem

Days from before the 90-day window are loaded online each time they are opened. When a completed
task on such a day has a change that is not sent yet, and the app restarts, the task is missing on
its day until the change is sent. The change itself is safe in the outbox. Expected: the changed
task is on its day.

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

## Chosen Approach

Lay the waiting operations over the server's answer with `replayTasks` (approved by the commander,
2026-12-31).

## Fix

`loadTasksForDay` (`src/composables/useTasks.ts`) now replays the outbox over the answer
(`replayTasks`, LST-0089) and keeps the tasks that are completed on that day and are not in the
copy. The outbox is read before and after the request: an operation that left it during the load
was sent, and the answer can be older than that, so it is applied first; what still waits is applied
after it. `taskIdOf` is gone. Nothing extra is stored.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 379d230
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useTasks.olderDays.spec.ts` -> ran with `npx vitest run src/composables/useTasks.olderDays.spec.ts`. Result: **PASS** (13/13).

With the base version of `src/composables/useTasks.ts` put in place temporarily: 6 failed, 7 passed, including the named repro:

```
toont de gewijzigde taak op zijn dag, en bewaart hem niet in de kopie
AssertionError: expected [ 'Dweilen' ] to deeply equal [ 'Dweilen', 'Ramen lappen' ]
```

The HEAD version was restored afterwards. Full suite at HEAD: 93 files, 1140 tests passed. `vue-tsc -b` and `eslint .` are clean; Prettier is clean on the changed TS and Markdown files.

### Regression scan

| File                                          | Change | Note                                                                                                                                                                                                                                 |
| --------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| src/composables/useTasks.ts `loadTasksForDay` | OK     | Replays sent-during-load plus still-queued operations, then filters on this day and not in the cache. Ids that left the queue through compaction or list-delete pruning are covered by the newer create or delete that follows them. |
| src/composables/useTasks.ts `taskIdOf`        | OK     | Removed; no other references.                                                                                                                                                                                                        |
| src/composables/useTasks.olderDays.spec.ts    | OK     | New tests; none deleted or weakened.                                                                                                                                                                                                 |
| AGENTS.md, CHANGELOG.md                       | OK     | Describe the fix.                                                                                                                                                                                                                    |

### Required fixes before PR

None. The limit under Notes / Follow-ups (a change both made and sent within one load) is not introduced by this fix: the base code also showed the server's version in that case.

## Notes / Follow-ups

- Known limit, not fixed here: a change that is both made and sent within one load of the day is in
  neither read of the outbox, so the old version shows until the day is opened again. Found by
  reading; the commander files it as a separate bug.
