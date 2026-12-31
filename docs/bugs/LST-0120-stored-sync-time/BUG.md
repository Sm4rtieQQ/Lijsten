# LST-0120: The storage gets a new sync time while the screen keeps the old one

**Date:** 2026-12-31
**Issue:** LST-0120 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

A plain send (not a full sync, no fetch still open) sends the lists, but the tasks do not go out. The screen keeps the old sync time, the storage gets a new one. After a restart the app shows the new time. Decided by the user (d22, 2026-12-31): the time is that of the last sync that fully worked, on the screen and in the storage.

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.dropped.spec.ts`, the describe `gewoon versturen, half gelukt: het oude tijdstip blijft (LST-0120)`.
Run with: `npx vitest run src/composables/useSync.dropped.spec.ts`

Seven of its thirteen specs fail without the fix. The same happens when the tasks do not go out for another reason: a parked task, no `tasks` table on the server, or a storage error halfway. Never synced before: a time appears in the storage that never was one. The other six already pass and guard what must stay: only the lists fail, both fail, the retry that succeeds, and a clean send of lists, tasks or both. The seventh that fails is a storage that refuses the new time: the send went fine, but the app reported an error and tried again.

## Root Cause

`finish` in `flushOutbox` (`src/lib/sync.ts:258`) writes a new time to `lijstjes:sync:<userId>` as soon as the lists are sent. It knows one queue only, while that time stands for both. `useSync` (`doFlush`, `src/composables/useSync.ts:502`) puts the old time back only during a full sync or with an open fetch, not on a plain send. `recordSync` then does nothing, because the send was not clean.

## Chosen Approach

One place writes the time: `useSync`, after a clean sync (approved by the commander, 2026-12-31). Not chosen: always put the old time back after the lists are sent. That is one changed line, but the time is then still written and undone, and another tab can read it in between.

## Fix

- `src/lib/sync.ts`, `finish`: for the lists it keeps the stored time and still stores `lastError` as before. The tasks keep writing their own `lijstjes:task-sync:<userId>`, which nothing on the screen reads.
- `src/composables/useSync.ts`: `keepSyncedAt` and its three calls are gone, because there is nothing to put back. `recordSync` writes a new time only after a clean send without an open fetch, through `markSynced`.
- `scripts/verify-data-layer.ts`: one check expected `flushOutbox` to set the time of the lists. It now checks that the error is cleared and the time is left alone.

**Callers of `flushOutbox`:** in the app only `doFlush` in `useSync.ts`, once for the lists and once for the tasks. Every send goes through it:

| Way in                                                         | Who writes the time                                                                                                        |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Timer, retry, `online`, app to the background (`flushNow`)     | `recordSync` at the end of `doFlush`, or at the end of the catch-up fetch                                                  |
| Full sync (`syncWithServer`: start-up, pill, swipe, returning) | `recordSync` at the end of `doSync`, after the fetches                                                                     |
| Before signing out (`flushBeforeSignOut`)                      | `recordSync` in `doFlush`; signing out then clears it. Cancelled because something failed or is parked: the old time stays |

The other callers are the specs and `scripts/verify-data-layer.ts`.

**Readers of the stored time** (`loadSyncMeta`):

- `bindSyncUser`, at start-up and when the account changes: shows the stored time, now always that of the last full success.
- The `storage` listener, for other tabs: follows a new time, and no longer sees one that is undone right after.
- `finish` in `flushOutbox`: reads it to keep it.

**A cleared storage** (signed out elsewhere): `finish` writes nothing when the queue key is gone, and `doFlush` stops there. `keepSyncedAt` needed its own check for this; without it nothing can put a time back.

## Notes / Follow-ups

- The first note of LST-0104 (another tab can read the new time just before it is put back) no longer applies.
- If the storage refuses the new time, the changes are still sent and the screen shows the new time; the storage keeps the old one. Before, for a plain send, the refused write in `flushOutbox` turned the good send into an error with a retry.
- Found here, older, not fixed here: after a plain send that leaves something in the queue, the pill stays on the spinner. The commander files it.
- Older and unchanged: a change made during a plain send does not hold back the new time. What was ready at the start was sent; the change goes with the next send.
- A too new time that an older version already stored stays until the next sync that fully works.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** b02cc94
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useSync.dropped.spec.ts` → ran with `npx vitest run src/composables/useSync.dropped.spec.ts`. Result: **PASS** on HEAD.

```
 Test Files  1 passed (1)
      Tests  87 passed (87)
```

Counter-check: the same specs with `src/lib/sync.ts` and `src/composables/useSync.ts` taken from `origin/fix/lst-0104-sync-time-without-data` (scratch copy) give `Tests  7 failed | 80 passed (87)`. All seven failures are in the LST-0120 describe.

Related specs on HEAD (`npx vitest run useSync src/lib/sync SyncIndicator`): 12 files, 244 tests passed. `scripts/verify-data-layer.ts` was not run; its changed assertion was checked by reading only.

### Regression scan

| File                                                            | Change | Note                                                                                                                                                                                                             |
| --------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/lib/sync.ts:259                                             | OK     | Lists keep the stored time and still store `lastError`; the task queue is unchanged.                                                                                                                             |
| src/composables/useSync.ts                                      | OK     | `keepSyncedAt` and its calls removed. `recordSync` writes only after a clean send without an open fetch; the full sync and catch-up paths still reach it.                                                        |
| scripts/verify-data-layer.ts:439                                | OK     | Assertion follows the new behaviour (`flushOutbox` sets no list time); it is changed, not dropped.                                                                                                               |
| src/composables/useSync.dropped.spec.ts                         | OK     | Specs added only.                                                                                                                                                                                                |
| AGENTS.md, CHANGELOG.md                                         | OK     | Match the code.                                                                                                                                                                                                  |
| docs/bugs/LST-0120-stored-sync-time/BUG.md (Reproduction Steps) | MINOR  | The count is off: seven of the thirteen specs fail without the fix, not six. The "storage refuses the new time" spec is one of the seven (old code tries to write twice), so six specs guard existing behaviour. |

### Required fixes before PR

None that block. The count in Reproduction Steps is corrected since (seven fail, six pass).
