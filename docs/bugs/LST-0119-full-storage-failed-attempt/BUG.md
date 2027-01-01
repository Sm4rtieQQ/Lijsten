# LST-0119, LST-0122: With a full storage a failed attempt is not counted, and a sent change can be undone

**Date:** 2026-12-31
**Issue:** LST-0119 and LST-0122 (Kendo tinkerberg, Lijsten)
**Status:** Verified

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
- `src/lib/sync.ts`: `prepare` also falls back to the short state just before a request, so a create always gets its
  marker. Without it, a create sent after a parking that did not fit went out unmarked, and closing the app at that
  moment could lose the next change to it.
- `src/lib/sentCopy.ts`: `keepInCopy` tells whether everything that leaves is in every copy.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** e789499
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/lib/sync.sending.spec.ts` and `src/composables/fullStorage.spec.ts`, run with
`npx vitest run src/lib/sync.sending.spec.ts src/composables/fullStorage.spec.ts`. Result: **PASS**, 31 of 31 tests.
Neither LST-0119 nor LST-0122 reproduces.

With `src/lib/sync.ts` and `src/lib/sentCopy.ts` from `origin/fix/lst-0109-closed-while-sending`, run on c372d14 (29
tests then): 15 failed, 14 passed. The failures show both defects:

- waits `[2, 2, 2, 2, 2]` instead of `[4, 8, 16, 32, 60]`, and `StorageFullError` out of `flushOutbox` (LST-0119);
- the old value sent over the new one at free space 0-80 (refusal) and from 80 up (network error) (LST-0122).

In a scratchpad copy of e789499 with `src/lib/sync.ts` from c372d14, `sync.sending.spec.ts` gives 1 failed, 25 passed.
The failure is `past parkeren niet, dan krijgt de volgende create toch haar merkteken`: the create has `lastError`
`null` during its request, so the new fallback in `prepare` is what stores the marker.

Full suite on e789499: 1283 passed, as reported by the developer; not run again by the verifier.

### Regression scan

| File                                            | Change | Note                                                          |
| ----------------------------------------------- | ------ | ------------------------------------------------------------- |
| `src/lib/sync.ts` (`prepare`)                   | OK     | Fallback keeps every queued entry; see below.                 |
| `src/lib/sync.ts` (`shortState`, `takeOutSent`) | OK     | Never longer than stored; other errors still come out.        |
| `src/lib/sync.ts` (`finish`)                    | OK     | Sync time after the copy; an unstored park gives `ok: false`. |
| `src/lib/sentCopy.ts` (`keepInCopy`)            | OK     | Returns a boolean; every copy is still tried.                 |
| `AGENTS.md`, `CHANGELOG.md`, specs              | OK     | No existing test removed or weakened; no debug logs.          |

The fallback in `prepare` cannot lose a queued change: it maps the same read of the queue and leaves out only what was
sent, and only when that is already in the copy (`takenOut` moves only after a successful save). It cannot drop a stored
marker: `NOT_SENT` returns the stored entry, and a failed attempt keeps the stored `lastError` or sets it to `""`. A
parking that only exists in memory stays in `updated`, and `finish` applies it again.

The earlier MINOR (the short state keeps the old `lastCode`, so a refused bundle is sent again as a whole) is now
documented as a known limit below and in AGENTS.md 7.5.

### Required fixes before PR

None.

## Notes / Follow-ups

- **Known limit:** while the full state does not fit, refusals are not counted and the error code is not stored. A
  change the server keeps refusing is not parked, and its bundle is sent again as a whole instead of row by row. What is
  behind it and the other rows of that bundle wait until there is room (AGENTS.md 7.5).
- After a refusal the marker of a create may stay in the short state: writing `null` back does not fit. That is the safe
  side; it costs at most an extra request.
- **Known limit:** if the storage refuses the copy even after the short state, the sent change is out of the queue and
  the copy keeps the old value until the next pull. After a restart without a connection the old value is on screen,
  and changing that item again can still send it back. The space the sent change frees is always enough for the copy, so
  this needs something else to take that space or refuse the write.
- With enough room, the old and the new code stored the same bytes in 24 combinations of error, failing operation and
  earlier refusals (one-off comparison, not kept as a spec).
