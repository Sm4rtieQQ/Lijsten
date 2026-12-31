# LST-0097: deleting a list drops a waiting new order of the other lists

**Date:** 2026-12-31
**Issue:** LST-0097 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

Drag the lists into another order while offline and then delete one of them.
Once online, the other lists jump back to their old order. The new order never
reaches the server, so the next pull puts the old one back.

## Reproduction Steps

**Failing test (3a):** `src/composables/deleteKeepsOrder.spec.ts` (real
composables, sync and storage, fake server)
Run with: `npx vitest run src/composables/deleteKeepsOrder.spec.ts`

On the code before the fix 8 of the 13 specs fail, all of them list deletes:
offline, without `reorder_lists` on the server, already tried, two lists
deleted, a list that was never sent, an order that is being sent and fails or is
refused, and a parked order. The five that pass before the fix:

- The order is being sent and **succeeds**: the server has it already.
- Only one list is left: the order went anyway. Kept as a guard for the fix.
- Deleting a task list, an item or a task with a waiting order: the order stays
  in the queue. These do not have this bug.

The fake server ignored `order by`, so a pull returned rows in the order they
were added. It now sorts, otherwise the pull in these specs proves nothing.

## Root Cause

`deleteList` (`src/composables/useLists.ts:271`) queues the delete on top of
`pruneQueueForList` (`src/lib/outbox.ts:330`), which removes every entry that
`touchesList` (`src/lib/outbox.ts:305`) links to the deleted list. For a
`list.reorder` that is every order that names the list. An order normally names
all lists, so deleting any list throws away the order of all the others.

## Chosen Approach

Keep the waiting order and take only the deleted id out of it; drop the order
when one list or none is left (approved by the commander, 2026-12-31, including
the parked order below).

Not taken: leaving the order untouched, as `todo_list.reorder` does. The SQL and
the per-row fallback skip ids that do not exist, so it works too, but the queue
keeps naming a deleted list and an order of one list stays behind.

## Fix

- `pruneQueueForList` (`src/lib/outbox.ts`) rewrites a `list.reorder` that names
  the deleted list instead of dropping it. The entry keeps its `opId`, attempts
  and parked state. No new operation type, replay rule or SQL.
- `restart.spec.ts` no longer skips deleting a list with a waiting order.
- The fake server sorts on `order by`.

**A parked order stays parked.** Deleting a list used to remove a parked order
too, which could clear the red pill `Fout bij synchroniseren`. The order now
stays, and the pill stays red, until the server accepts it or fewer than two
lists are left. That is the existing rule (a refused change is never dropped
silently) and how task lists work. The delete does not wait for the order.

## Verification

## Notes / Follow-ups

- If the order is being sent while the list is deleted, and that send fails, the
  run writes back the entry it sent (`takeOutSent`, `src/lib/sync.ts`), so the
  deleted id returns in the waiting order. The list does not: the server and
  `replayQueue.ts` skip ids that do not exist (spec, also after a restart). One
  leftover: if that order is parked and the lists are then deleted down to one,
  the order still names two ids and stays until the server accepts it or the last
  list is deleted.
