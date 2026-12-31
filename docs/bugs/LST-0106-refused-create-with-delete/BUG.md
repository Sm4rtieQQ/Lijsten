# LST-0106: A refused new task that is already deleted keeps the queue stuck

**Date:** 2026-12-31
**Issue:** LST-0106 and LST-0129 (list items) (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

A new task is deleted while its `task.create` is being sent, and the server refuses the create for good. The create
stays parked, the delete waits behind it, and the pill stays red for a task that is already gone on the device.

## Reproduction Steps

**Failing test (3a):** `src/composables/refusedCreateDelete.spec.ts` (real sync and storage, fake server)
Run with: `npx vitest run src/composables/refusedCreateDelete.spec.ts`

On the base (`5956b1f`):

- **The task itself is deleted:** fails, during attempt 1, 2 and 3, and also when the create was already parked. It
  fails too when an earlier attempt did reach the server: the task then stays there.
- **The task is moved to another list and that list is deleted:** passes. On the code of LST-0093 (`aae8800`) the
  case during attempt 1 still fails. `2f61693` (LST-0109, #136) fixed it: run commit by commit, it is the first one that
  passes. Since then a create that is being sent has a mark, and `pruneQueueForTodoList` replaces a marked create with
  the delete.

## Root Cause

`compactOutbox` (`src/lib/outbox.ts`) drops a create together with its delete only when the create was never tried.
A create that was tried is left as it is and the delete is queued behind it. The delete depends on the task
(`dependsOn`), so it is only sent once the create succeeds. A create that the server keeps refusing never does.

## Chosen Approach

Approved by the commander on 2026-12-31, list items included (LST-0129): a waiting delete replaces a create that was
already tried, and the delete is still sent. It holds whether the create arrived or not.

## Fix

`replaceTriedCreate` in `compactOutbox` (`src/lib/outbox.ts`): with a tried create in the queue, the delete also
replaces every waiting update of that id, whatever its state. Without a create nothing changes (LST-0114).

Three older specs and one data check expected the old behaviour (a tried create and its delete both stay) and changed:

- `outbox.spec.ts`, "raakt gefaalde operaties niet aan en vouwt er niets in": still checks that a failed create and the
  update behind it are left alone; with a delete behind them, only the delete stays.
- `sync.sending.spec.ts`, "telt niet als gefaald, ...": the same for a create with the `SENDING` mark.
- `park.spec.ts`, "operaties op een geparkeerd item wachten erachter": used a delete as the waiting operation. It now
  uses an update and a reorder, which still wait behind a parked create.
- `scripts/verify-data-layer.ts`, "gefaalde create blijft staan; de delete gaat mee": now checks that only the delete is
  sent.

## Verification

## Notes / Follow-ups

- List items have the same bug (`item.create` with `item.delete`). Lists and task lists do not: deleting one removes
  its waiting create from the queue.
- Known limit: a create request that is still on its way and reaches the server after the delete brings the item or
  task back.
- The app cannot make something again with the same id: every new item and task gets a new id (`createId`).
- A single `item.delete` request filters on `id` only; only the bundle also filters on `list_id`. Left as it is on
  purpose (commander, 2026-12-31): the id is unique and the server's access rules apply.
- A run stops at a create that the server refuses and that is not parked yet. With other refused creates in the queue,
  the delete therefore goes in a later run. That is not new.
- `restart.spec.ts` (random test, limit 5 s) timed out once in a full run. Not caused by this fix: in 6 full runs of
  each version, alternating, this branch took 3.2 to 4.3 s, and `5956b1f` took 2.8 to 3.3 s and timed out once at
  7.2 s. Alone, both take about 1 to 3 s. It depends on how busy the machine is; LST-0116 (#139) covers that test.
