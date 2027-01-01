# LST-0143: A lost response to a new task puts its old place back

**Date:** 2027-01-01
**Issue:** LST-0143 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

A new task is moved after an order change that still waits. The server receives the new task, but its response is lost.
If the order change is sent before the retry, the task goes back to its old place, on the server and then on the
device. Only the position is wrong; no task is lost.

## Reproduction Steps

**Failing test (3a):** `src/composables/lastPlaceWins.spec.ts` (real sync and storage, fake server)
Run with: `npx --no-install vitest run src/composables/lastPlaceWins.spec.ts --maxWorkers=1`

1. The server refuses new task A, so A is parked.
2. Make task D and put D and A in another order. That order waits for A.
3. Move D to another day.
4. Sync. D arrives, but its response is lost.
5. A is accepted after all, or A is deleted. Sync again.

On the base (`c13986b`) both ways of step 5 fail: D has position 0 on the server instead of the chosen 4.

## Root Cause

`compactOutbox` (`src/lib/outbox.ts`) moves the create of D behind the order that names D (LST-0099), but the order keeps
D's old place. Only `withoutSent` takes that place out, and only after the create counts as sent. With a lost response
it counts as failed. Once A no longer blocks the order, the order is sent first and sets the old place. The retried
create then changes nothing, because the server ignores a create of a task that exists (`IGNORE_EXISTING`).

## Chosen Approach

Approved by the commander: take the old place out of the order at the moment the create moves behind it, not after the
create is sent.

## Fix

`compactOutbox`, case `task.update` (`src/lib/outbox.ts`): when the create moves to the place of the update, every
`task.reorder` before it gets `SENT_PLACE` instead of that task's id. This happens before anything is sent, so the
response does not matter. It also covers a move to another task list (LST-0056), which uses the same path.

**No other waiting change is dropped or overwritten.** Only the id of the moved task is blanked, and only in orders that
are older than the move. The other tasks keep their index. The create itself carries the newest place, and it only
leaves the queue without being sent when the task is deleted.

**Side effect:** an older order no longer waits for the moved task itself. If the server refuses that task, the other
tasks still get their places, and the task brings its own place once it is accepted.

## Verification

**Verified:** 2027-01-01 by bug-fix-verifier
**Reviewed against commit:** 60ccafa
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/lastPlaceWins.spec.ts`, run through the shared test lock with
`npx --no-install vitest run src/composables/lastPlaceWins.spec.ts src/lib/outbox.spec.ts --maxWorkers=1`.
Result: **PASS** (2 files, 31 tests).

A second run with `outbox.movedTask.spec.ts`, `outbox.tasks.spec.ts` and `outbox.triedCreate.spec.ts` (all in
`src/lib`) also passed (3 files, 74 tests).

The failing side was not re-run here. The author ran the spec with `outbox.ts` from `c13986b` and saw 4 failed,
7 passed.

### Regression scan

| File                                           | Change | Note                                                                                                                      |
| ---------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/outbox.ts`                            | OK     | Blanks only the moved task's id, only in orders before the new place of the create, and only while the create is untried. |
| `src/composables/lastPlaceWins.spec.ts`        | OK     | Tests added, none removed or weakened. They cover both ends of step 5, a move to another list and a repeated retry.       |
| `AGENTS.md`, `CHANGELOG.md`, LST-0099 `BUG.md` | OK     | Text matches the change; the known limit is marked as solved.                                                             |

### Required fixes before PR

None.

## Notes / Follow-ups

- The tests use the fake server. Nothing was tested against a real Supabase project.
- Known limit, found by reading and not tested: an older build may have stored a queue in which the create already stands
  behind the order, with the old place still in it. That queue is not repaired. It needs such a stored queue, a parked
  task and a lost response at once. Only the order is wrong, no task is lost.
