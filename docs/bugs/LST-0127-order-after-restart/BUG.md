# LST-0127: With a full storage, new lists can show in another order after a restart without a connection

**Date:** 2026-12-31
**Issue:** LST-0127 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

The storage is almost full and the local copy is behind. Someone makes three new lists: 41, 42 and 43. The server
refuses 42 and accepts the other two. After a restart without a connection the lists show as 42, 43, 41 instead of
43, 42, 41, until the next fetch. Task lists do the same. Nothing is lost; only the order is wrong.

## Reproduction Steps

**Failing test (3a):** `src/composables/orderAfterRestart.spec.ts`
Run with: `npx --no-install vitest run src/composables/orderAfterRestart.spec.ts`

On the base, 6 of the 10 tests fail: for lists and for task lists, a refused first list, a refused middle list, and
two refused out of five. A refused last list is already right, because it belongs on top.

## Root Cause

A sent change leaves the queue and goes into the local copy. If the copy does not fit together with everything that
still waits, only the sent rows are saved (`saveLeaving` in `src/lib/sentCopy.ts`): 43, 41. The refused 42 is then only
in the queue. At the start the queue is replayed over the copy, and `replayLists` and `replayTodoLists`
(`src/lib/replayQueue.ts`) always put a list that is not in the copy at the front. That is right only while no newer
list has left the queue before it.

**List items** are not affected: `putItem` puts them back by `position`. **Tasks** are not affected on screen: the
array order differs, but every view sorts by `position` (`src/lib/taskSelectors.ts`).

## Chosen Approach

Place a list that is missing from the copy by its creation time. Approved by the commander on 2026-12-31.

## Fix

`putNew` in `src/lib/replayQueue.ts` replaces "always at the front" for lists and task lists. The missing list goes on
top, but below the unbroken run of lists at the top that were made later. Those were sent before it, so they were above
it on screen.

- Only the missing list gets a place; the others keep their order. A waiting reorder is replayed after it and decides.
- Times are compared as moments, because the server writes `+00:00` and the device `Z`. An unreadable time is never
  "later", so the list goes on top, as before.
- With equal times, the later one in the queue goes on top.
- A complete copy gives the same result as before: nothing is missing, so nothing is placed.
- Nothing extra is stored. Queues from older versions already hold the creation time.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 04482ff
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/orderAfterRestart.spec.ts` ran with
`npx --no-install vitest run src/composables/orderAfterRestart.spec.ts`. Result: **PASS** (10 of 10).

Without the fix (scratch copy of HEAD with `src/lib/replayQueue.ts` from the diff base), this spec and
`src/lib/replayQueue.spec.ts` give `Tests 12 failed | 43 passed (55)`. Six of the failures are in the new spec (lists
and task lists: first, middle, two of five) and six are the unit tests for the place of a missing list.

Also run: `npm run test` (104 files, 1506 tests passed), `vue-tsc -b` in the scratch copy (no errors) and
`npm run format:check` (clean).

### Regression scan

| File                                        | Change | Note                                                                            |
| ------------------------------------------- | ------ | ------------------------------------------------------------------------------- |
| `src/lib/replayQueue.ts:119`                | OK     | `putNew` only places a missing row; existing rows keep their order              |
| `src/lib/sentCopy.ts`                       | OK     | Unchanged; it uses the same replay functions for its copies                     |
| `src/lib/outbox.ts:566`                     | OK     | Unchanged; a list reorder waits behind a parked create, so it is replayed after |
| `src/composables/orderAfterRestart.spec.ts` | OK     | New; drives the real composables with a refusing server                         |
| `src/lib/replayQueue.spec.ts`               | OK     | Tests added only                                                                |
| `AGENTS.md`, `CHANGELOG.md`                 | OK     | Match the fix                                                                   |

No debug logging, new exception handling, weakened types or removed tests in the diff.

### Required fixes before PR

None.

## Notes / Follow-ups

**Known limits.** The place depends on the clock. Both cases need a restart while the copy is behind; nothing is lost.

- The device clock runs behind the server, and the copy has a list with a server time later than the time of the new
  list. The new list goes below it. For task lists the device that made them sets the time, so there the same happens
  when the clock of another device runs ahead.
- The device clock is set back between making two lists that both still wait. The second one goes below the first.
