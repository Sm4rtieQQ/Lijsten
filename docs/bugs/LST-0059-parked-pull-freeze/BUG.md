# LST-0059: One parked operation freezes incoming sync

**Date:** 2026-12-18
**Issue:** LST-0059 (Kendo tinkerberg, Lijsten)
**Status:** Verified
**Source:** full-repo review before release 1.6.0, finding S4 (§2.3), open question 3 (§6), proposed issue 5 (§7).

## Problem

When the server rejects an operation for good, it is parked (#10) and stays in its queue. Every pull checked for an empty queue, before and after the request, so a single parked operation stopped all incoming changes for that queue until it succeeded or the user signed out. Changes from other devices never showed up. The task queue is shared by tasks and task lists (LST-0050), so one parked task also froze the task-list pull.

## Reproduction Steps

**Failing tests (3a):**

- `src/composables/useLists.spec.ts`, describe `useLists — pull rond geparkeerde operaties (LST-0059)`
- `src/composables/useTasks.spec.ts`, the two `(LST-0059)` tests in `useTasks — pull`
- `src/composables/useTodoLists.spec.ts`, the two `(LST-0059)` tests in `useTodoLists — pull`
- `src/composables/useSync.park.spec.ts`, `alleen geparkeerde operaties over: de pull loopt wel …`

Run with: `npx vitest run src/composables/useLists.spec.ts src/composables/useTasks.spec.ts src/composables/useTodoLists.spec.ts src/composables/useSync.park.spec.ts`

With the four composables from the branch base (`8dac5b1`, same pull code as `origin/development`), 7 of these fail: the pull never runs. Two pass on both by design: the counter-cases where something is still sendable (no pull) and a change held behind a parked one.

## Root Cause

Two gates both required an empty queue. `doFlush` only allowed a queue's pull when `queue.length === 0` after the flush (`src/composables/useSync.ts`, the `FlushOutcome` it returns), and each puller bailed out before and after the request when its queue was non-empty (`useLists.ts` `pullFromServer`, `useTasks.ts` `pullFromServer`, `useTodoLists.ts` `pullFromServer`). A parked operation never leaves the queue on its own, so neither gate ever opened.

## Chosen Approach

Merge around parked keys, no new UI (decision d2 by the user, 2026-12-18). Discarding a parked change is LST-0070.

## Fix

- `pinnedKeys(queue)` (`src/lib/outbox.ts`): `null` while any entry can still be sent (the pull waits as before); otherwise the `blockKeys` of the parked entries and of everything held behind them (`readyEntries`). An empty queue gives an empty set.
- `src/lib/pullMerge.ts`: `mergeLists`, `mergeTasks`, `mergeTodoLists`. Per id the server row wins, unless its key is pinned: then the local row stays, and stays absent if it is absent locally (a parked delete does not come back, a parked create stays). A pinned `order:…` key keeps the local order or positions of that group. Tasks of a locally deleted task list with a pinned `todo:` key do not come back (their own ops were pruned by the delete). An id on one side only goes after its predecessor there.
- `useSync.doFlush` and the three pullers use `pinnedKeys` instead of `length === 0`, before and after the request, and save the merged result. The merge pins the union of the before and after sets: another tab may send a parked operation during the request, while the response still predates it. The mutation-count check is unchanged. With no pinned keys the merge returns the server data as before.
- AGENTS.md §7.3 and §7.4 describe the new rule (the "voorlopige productkeuze" is replaced).

The pill stays red and `lastSyncedAt` stays put while something is parked (unchanged).

## Verification

**Verified:** 2026-12-18 by bug-fix-verifier
**Reviewed against commit:** 8daefdf
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing tests (3a):** the four spec files named above (plus `src/lib/pullMerge.spec.ts`) ran with `npx vitest run src/composables/useLists.spec.ts src/composables/useTasks.spec.ts src/composables/useTodoLists.spec.ts src/composables/useSync.park.spec.ts src/lib/pullMerge.spec.ts`. Result: **PASS**.

    Test Files  5 passed (5)
         Tests  149 passed (149)

### Regression scan

| File                                                      | Change | Note                                                                                                                            |
| --------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------- |
| src/lib/outbox.ts:490                                     | OK     | `pinnedKeys` is new and additive; null while anything is sendable keeps the old wait-for-flush behaviour.                       |
| src/composables/useSync.ts:450                            | OK     | Gate changed from `length === 0` to `pinnedKeys !== null`, as documented.                                                       |
| src/composables/useLists.ts, useTasks.ts, useTodoLists.ts | OK     | Pre- and post-request gates and the mutation-count check kept; result merged via pullMerge. No swallowed errors, no debug tags. |
| src/lib/pullMerge.ts                                      | OK     | New file, covered by pullMerge.spec.ts.                                                                                         |
| useTasks.ts / useTodoLists.ts doc comments                | MINOR  | One comment line runs past the formatting width; cosmetic only.                                                                 |

### Required fixes before PR

None.

## Notes / Follow-ups

- A container deleted on another device takes local pinned children with it in the lists view (items live inside their list). A pinned task whose task list was deleted elsewhere stays in the task cache with an unknown `todoListId`; it stays parked until LST-0070 lets the user discard it. Both follow decision d2 literally (server changes to non-pinned keys merge).
