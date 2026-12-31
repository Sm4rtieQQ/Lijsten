# LST-0109: Closing the app while it is sending loses a later change or brings back a deleted item

**Date:** 2026-12-31
**Issue:** LST-0109 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

A new item, list, task or task list has reached the server, but the app is closed before the send run ends. If the
person then changes that thing before the next run, the change never reaches the server. If they delete it (an item or
a task), it stays on the server and comes back with the next pull.

## Reproduction Steps

**Failing test (3a):** `src/composables/closedWhileSending.spec.ts`
Run with: `npx vitest run src/composables/closedWhileSending.spec.ts`

The spec takes the stored data at the moment the second request starts, and restarts the app with it without internet
(`navigator.onLine === false`). Before the fix 7 of the 9 cases fail: a change to an item, list, task and task list; a
delete of an item and a task; and a task moved to another list that is then deleted. Deleting a list or a task list
already works: the prune step removes the waiting create, and the delete is still sent.

The restart has to be really offline. With a connection, or with one that fails, the first sync after the restart sends
the create again or marks it as tried, and the bug does not show.

## Root Cause

`flushOutbox` (`src/lib/sync.ts`) keeps what it sent in memory (`done`) and only takes it out of the stored queue in
`finish()`. Until then a create that already arrived is stored as if it was never tried. After a restart
`compactOutbox` (`src/lib/outbox.ts`) trusts that: it folds a later change into the create, which the server ignores
because the row exists (`ON CONFLICT DO NOTHING`), and it drops a create and its delete together because "the server
never saw it".

## Chosen Approach

Approved by the commander on 2026-12-31: one queue write right before a request takes out what was sent and marks the
creates of that request as "may have arrived" (an empty `lastError`, option A). Only creates need the mark: a repeated
create changes nothing on the server, everything else can be sent again or merged.

## Fix

- `src/types/sync.ts`: `SENDING` sets the mark, `NOT_SENT` clears it. `mayHaveArrived` is true for a failed or marked
  operation; `hasFailed` leaves the mark out, so the pill does not change.
- `src/lib/outbox.ts`: `compactOutbox` and `pruneQueueForTodoList` use `mayHaveArrived`.
- `src/lib/sync.ts`: `prepare` runs before every request. It stops the run when the stored queue is cleared, and
  otherwise writes the queue only if something changed. It starts from the queue as stored now. With full storage the
  previous queue stays and sending goes on. `notArrived` clears the mark this run set when the server refused the whole
  request (missing table, or a bundle with a duplicate).

## Verification

## Notes / Follow-ups

- **Behaviour change:** after the stored queue was cleared during a run, the old code kept sending the rest from memory.
  No rule or spec asked for that. The run now stops before the next request.
- **Known limit:** a queue left behind by an older version that was closed while sending has no mark. The old bug can
  still happen that one time.
- **Known limit:** a create that arrived, was deleted on another device and is then sent again comes back. This now only
  concerns the request that was in flight.
- **Known limit:** with full storage and a failed write there is no mark, so closing at that moment has the old risk.
