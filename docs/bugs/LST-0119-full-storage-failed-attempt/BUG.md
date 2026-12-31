# LST-0119, LST-0122: With a full storage a failed attempt is not counted, and a sent change can be undone

**Date:** 2026-12-31
**Issue:** LST-0119 and LST-0122 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

The storage is completely full and sending a change fails. The run then ends in an error instead of recording the
failed attempt. The attempt is never counted, so the app tries again every 2 seconds without backing off, and a change
the server refuses is never parked. If the local copy is behind as well, a change that was already sent stays in the
queue and is sent again on every retry, over anything newer on the server.

**LST-0122**, found while testing this one: the storage is almost full and the local copy is behind. A change is sent,
something after it in the queue fails. After a restart without a connection the old value is on screen, and the next
change to the same item sends that old value over the sent one.

## Reproduction Steps

**Failing test (3a):** `src/lib/sync.sending.spec.ts::volle opslag: een mislukte poging telt altijd (LST-0119)`
Run with: `npx vitest run src/lib/sync.sending.spec.ts -t LST-0119`

**Failing test (3a), LST-0122 and the retry in the app:** `src/composables/fullStorage.spec.ts`
Run with: `npx vitest run src/composables/fullStorage.spec.ts`

## Root Cause

A failed operation gets a longer state (`attempts`, `rejections`, `lastError`, `lastCode`; `markFailed` in
`src/lib/sync.ts`). `finish` saves the queue with that state in one write (`takeOutSent`), and that write is not
guarded. If it does not fit, `StorageFullError` leaves `flushOutbox`: neither the attempts nor the removal of what was
sent is stored. A bundle after a sent create fits only while the space of that create covers the longer states; a
failure with nothing sent before it never fits. `doFlush` (`src/composables/useSync.ts`) catches the error, skips the
task queue and plans the retry from the stored queue, where `attempts` is still 0.

**LST-0122:** `finish` saved the longer states and the sync time first and updated the copy last (`keepInCopy` in
`src/lib/sentCopy.ts`). If those took the space the sent change had freed, the copy kept the old value, while the
queue no longer held the change.

## Chosen Approach

If the full state of the failed operations does not fit, or leaves no room for the copy, store a short state that is
never longer than what is already stored. Update the copy before the sync time. Approved by the commander.

## Fix

- `src/lib/sync.ts`: `shortState` raises `attempts` (not from 9 to 10, where the backoff is already at its maximum),
  only ever lowers `rejections`, keeps text and code as stored, and never writes `null` over the marker.
- `src/lib/sync.ts`: `takeOutSent` saves the full state and the copy. Only if one of them is refused because the
  storage is full does it save the short state, built from the same read of the queue. Any other error still comes out.
- `src/lib/sync.ts`: `finish` saves the sync time after the copy. If parking did not fit, the refusal counts as the
  error that stopped the run, so a retry with backoff follows and no pull overwrites the local change.
- `src/lib/sentCopy.ts`: `keepInCopy` tells whether everything that leaves is in every copy.

## Verification

## Notes / Follow-ups

- **Known limit:** while the full state does not fit, refusals are not counted. A change the server keeps refusing is
  not parked and holds up what is behind it until there is room (AGENTS.md 7.5).
- **Known limit:** if the storage refuses the copy even after the short state, the sent change is out of the queue and
  the copy keeps the old value until the next pull. After a restart without a connection the old value is on screen,
  and changing that item again can still send it back. The space the sent change frees is always enough for the copy, so
  this needs something else to take that space or refuse the write.
- With enough room, the old and the new code stored the same bytes in 24 combinations of error, failing operation and
  earlier refusals (one-off comparison, not kept as a spec).
