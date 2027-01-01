# LST-0104 and LST-0105: A new sync time while nothing came in

**Date:** 2026-12-31
**Issue:** LST-0104 and LST-0105 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

- **LST-0104:** a full sync sends everything, but getting the data fails. The pill turns red, yet the sync time next to it is new. Decided by the user (d22, 2026-12-31): the time of the last sync that fully worked stays, on the screen and in the storage.
- **LST-0105:** a full sync cannot send, so it skips getting the data. The automatic retry then sends and sets a new time, but nobody gets the data until the next full sync.

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.dropped.spec.ts`, the describes `ophalen mislukt: het oude tijdstip blijft (LST-0104)` and `versturen mislukt in een volledige sync (LST-0105)`.
Run with: `npx vitest run src/composables/useSync.dropped.spec.ts`

Both reproduce, LST-0105 as well (until now only read in the code). The specs use the real `useSync`, `useLists`, `useTasks` and `useTodoLists` against the fake server.

## Root Cause

`useSync` only knows a pull is still needed when its answer was thrown away (`owedPulls`, LST-0080). Two other ways to end a full sync without the data are not remembered:

- **The pull fails (LST-0104).** `runPulls` (`useSync.ts:581`) puts it in `failedPulls` but not in `owedPulls`, so `recordSync` (`useSync.ts:533`) sees a clean send and sets a new time. A later send does the same.
- **The send fails or the device is offline (LST-0105).** `doSync` (`useSync.ts:751`) skips the pull of that queue and only remembers it when a new change overtook the send. The retry or the `online` event then finds nothing open and sets a new time.

Also, `flushOutbox` writes a new time to the storage by itself, and a full sync puts the old one back only at the end. If the app closes while the data is being fetched, the new time stays.

## Chosen Approach

Count every pull that did not bring the data in as open, and let the quiet catch-up pull of LST-0080 get it (approved by the commander, 2026-12-31, also that the pill then turns green by itself). Not chosen: keep the pill red until the next full sync, which needs extra code.

Conditions on the approval, each with a spec: green only when every kind that failed has come in; a failed catch-up stays red with the old time and makes no attempt of its own; the stored time never runs ahead because of this sync; after closing and opening the app the old time shows until the full sync is done; no time appears when there never was one; a missing tasks table behaves as before.

## Fix

All in `src/composables/useSync.ts`:

- `runPulls` keeps a failed pull in `owedPulls`, like a thrown-away one. The line in `doCatchUp` that did this for the catch-up only is gone.
- `doFlush` reports the queues it could not send (`unsent`: an error, offline, or an unexpected error). `doSync` marks their pull as open. A storage cleared elsewhere, another account and a missing tasks table are not in it.
- Right after the lists are sent, `doFlush` puts the old time back in the storage when a pull still has to follow, and also when the user signed out or switched during the send.
- `doSync` no longer forgets an earlier failed pull. If the next full sync cannot fetch that data either, the pill stays red until it is in. A pull that waits for a missing tasks table is the exception, as before; `doSync` also plans no extra send for it.
- A connection that drops during the quiet catch-up pull is still not a pull error, as in LST-0080.

## Notes / Follow-ups

- Between the write in `flushOutbox` and the write that puts the old time back there is no request or timer, only the end of an awaited call. Another tab that reads exactly then would show the new time until this sync ends.
- After a full sync where only the sending failed, the pill is green with the old time during the short catch-up pull that follows the retry, as in LST-0080.
- Each tab keeps its own open pulls. A second tab that sends successfully writes its own new time, which the first tab then shows.
- With a missing tasks table, a cancelled sign-out can still be followed by one extra send. `flushBeforeSignOut` already did this for a thrown-away pull; it now also happens for a failed or skipped one. It does not repeat.
- The open pull is kept in memory. After a restart the app does a full sync anyway.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** cf8be82
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useSync.dropped.spec.ts` with `npx vitest run src/composables/useSync.dropped.spec.ts`. Result: **PASS**, 74 of 74.

The same specs in a throwaway copy, with an older `useSync.ts`:

- base branch: 29 fail, 45 pass. The failures cover both LST-0104 and LST-0105, so both bugs reproduce without the fix and are gone with it.
- a5e1805 (the previous commit): 2 fail, 72 pass. Both are about an extra send when the tasks table is missing: after a second sync, and after a sync that was skipped offline.

Full suite: 88 files, 1126 tests pass. `vue-tsc -b`, `eslint src/composables` and the Prettier check on the touched files are clean.

### Regression scan

| File                                    | Change | Note                                                                  |
| --------------------------------------- | ------ | --------------------------------------------------------------------- |
| src/composables/useSync.ts              | OK     | A full sync plans a catch-up only when an open pull can come in       |
| src/composables/useSync.dropped.spec.ts | OK     | One new spec; one existing spec checks more; none removed or weakened |

### Required fixes before PR

None.
