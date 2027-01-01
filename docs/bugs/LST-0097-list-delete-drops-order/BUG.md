# LST-0097: deleting a list drops a waiting new order of the other lists

**Date:** 2026-12-31
**Issue:** LST-0097 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

Drag the lists into another order while offline and then delete one of them.
Once online, the other lists jump back to their old order. The new order never
reaches the server, so the next pull puts the old one back.

## Reproduction Steps

**Failing test (3a):** `src/composables/deleteKeepsOrder.spec.ts` (real
composables, sync and storage, fake server)
Run with: `npx vitest run src/composables/deleteKeepsOrder.spec.ts`

On the code before the fix 9 of the 14 specs fail, all of them list deletes:
offline, without `reorder_lists` on the server, already tried, two lists
deleted, a list that was never sent, an order that is being sent and fails or is
refused, and a parked order (waiting, or being sent). The five that pass before the fix:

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
- A failed send writes back only its outcome (attempts, rejections, error, parked
  state), no longer the whole entry it sent (`takeOutSent`, `src/lib/sync.ts`).
  Otherwise a list deleted while the order is being sent returns in the waiting
  order. The list itself did not come back, but a parked order could then outlive
  the deletion of all lists but one. Found by the branch review.
- `restart.spec.ts` no longer skips deleting a list with a waiting order.
- The fake server sorts on `order by`.

**A parked order stays parked.** Deleting a list used to remove a parked order
too, which could clear the red pill `Fout bij synchroniseren`. The order now
stays, and the pill stays red, until the server accepts it or fewer than two
lists are left. That is the existing rule (a refused change is never dropped
silently) and how task lists work. The delete does not wait for the order.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 4d3aee8
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/deleteKeepsOrder.spec.ts`, run with `npx vitest run src/composables/deleteKeepsOrder.spec.ts`. Result: **PASS**.

```
 Test Files  1 passed (1)
      Tests  14 passed (14)
```

Controls, both in a scratch copy:

- `src/lib/outbox.ts` and `src/lib/sync.ts` from the diff base: `9 failed | 5 passed (14)`, as described above.
- Only `src/lib/sync.ts` from the diff base: `3 failed | 11 passed (14)` (in flight and fails, in flight and refused, parked order in flight). The specs cover the change in `sync.ts`.

Full suite on HEAD (`npx vitest run`): 97 files, 1211 tests passed. `vue-tsc -p tsconfig.app.json --noEmit` is clean.

### Regression scan

| File                                     | Change | Note                                                                                                                                                                                                                                         |
| ---------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/lib/outbox.ts                        | OK     | Only `list.reorder` is rewritten; every other entry that touches the list is still dropped. `opId`, attempts and parked state are kept.                                                                                                      |
| src/lib/sync.ts (`flushOutbox`)          | OK     | `updated` holds only attempts, rejections, error, code and parked time, merged onto the stored entry. An entry removed during the run stays removed. `block(entry)` yields the same keys as before, because a failure changes no type or id. |
| src/composables/deleteKeepsOrder.spec.ts | OK     | Covers the cited path, including a parked order that is in flight during the delete.                                                                                                                                                         |
| src/lib/outbox.spec.ts, restart.spec.ts  | OK     | Tests added; a skip removed.                                                                                                                                                                                                                 |
| src/lib/testing/fakeSupabase.ts          | OK     | Honours `order by`; the full suite stays green.                                                                                                                                                                                              |
| AGENTS.md, CHANGELOG.md                  | OK     | Match the behaviour in the code.                                                                                                                                                                                                             |

### Required fixes before PR

None.

## Notes / Follow-ups

None.
