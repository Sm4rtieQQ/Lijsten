# LST-0118: A task moved back offline can return after its list is deleted

**Date:** 2026-12-31
**Issue:** LST-0118 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

A task moves from list A to list B. The change reaches the server, but the app closes before the answer comes in. After a restart without a connection the task moves back to A, a send fails, and list A is deleted. On the device the task is gone, but on the server it is still in B. No `task.delete` is sent, so the next fetch brings the task back.

## Reproduction Steps

**Failing test (3a):** `src/composables/movedBackTaskListDelete.spec.ts`: "ABA, 1 keer mislukt, A weg" and "ABCA, 1 keer mislukt, A weg", both under "dicht vóór het antwoord".
Run with: `npx --no-install vitest run src/composables/movedBackTaskListDelete.spec.ts`

The spec runs the real sync and storage against the fake server (foreign key and cascade included). It crosses four endings of the first move (app open or closed, arrived or not) with five paths, each deleted list, and zero or one failed send: 120 cases, 2 fail on the base branch. With the app open the bug does not happen: the lost answer counts as a failed attempt.

## Root Cause

`prepare` (`src/lib/sync.ts`) writes the marker `SENDING` ("may have arrived", LST-0109) before a request, but only for creates. A `task.update` that was being sent when the app closed therefore looks never sent after a restart. The next flush merges it with the move back (`compactOutbox`, `src/lib/outbox.ts`), which keeps the first origin: the result goes from A to A. `pruneQueueForTodoList` then sees no move into A and adds no `task.delete`. The cascade on the server only takes the tasks that are in A there.

A full storage gives the same result, and so does a queue entry without `fromTodoListId`.

## Chosen Approach

`prepare` also marks a `task.update` that changes list, or whose origin is unknown. Approved by the commander on 2026-12-31.

## Fix

`needsMarker` in `src/lib/sync.ts` decides which operations get `SENDING` before their request: creates, as before, and a `task.update` whose `fromTodoListId` differs from its list. A marked move is never merged, so the move back keeps "from B" and the prune adds the `task.delete`.

How the code tells the two apart:

- **May have arrived:** the entry has the marker or a failed attempt. It stays as it is and is sent again.
- **Surely not arrived:** no marker and no attempt. It is merged as before, and no extra `task.delete` is sent.
- **After a restart:** the marker is in the stored queue before the request leaves.
- **Full storage:** the marker is shorter than the value it replaces, so it always fits. Taking it off may not fit; then it stays, which is the safe side.

A marked move followed by deleting the task itself is dropped in `compactOutbox`: the delete goes by id, so it works wherever the row is. Without this, a move the server refuses would hold the delete back. A move with a failed attempt is left as it was.

An update that keeps its list gets no marker, so it costs no extra queue write.

The mirror case, list B deleted after the task went back to A, is "ABA, 0 keer mislukt, B weg" and "ABA, 1 keer mislukt, B weg" under each ending: the task stays in A.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 8feee9d
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/movedBackTaskListDelete.spec.ts` ran with `npx --no-install vitest run src/composables/movedBackTaskListDelete.spec.ts`. Result on HEAD: **PASS** (131 of 131), including "ABA, 1 keer mislukt, A weg" and "ABCA, 1 keer mislukt, A weg" under "dicht vóór het antwoord".

Counter-check on a scratch copy with only `src/lib/sync.ts` from `origin/fix/lst-0119-full-storage-failed-deletes`: 6 failed, 125 passed. The two named cases fail there, as do 4 cases in the second describe block. The test therefore exercises the fix.

Full suite on HEAD: 101 files, 1416 tests passed. `vue-tsc --noEmit -p tsconfig.app.json` reported nothing.

### Regression scan

| File                                       | Change | Note                                                                                                                                                                                                       |
| ------------------------------------------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/lib/sync.ts (`needsMarker`, `prepare`) | OK     | Creates are marked as before; only a `task.update` with a different or unknown origin is added. No error handling changed. `pruneQueueForTodoList` still removes a marked move and adds the `task.delete`. |
| src/lib/outbox.ts                          | OK     | Comment only.                                                                                                                                                                                              |
| src/types/sync.ts                          | OK     | Comment only.                                                                                                                                                                                              |
| src/lib/sync.sending.spec.ts               | OK     | Two tests added, none removed or weakened.                                                                                                                                                                 |
| AGENTS.md, CHANGELOG.md                    | OK     | Match the code.                                                                                                                                                                                            |

The two limits under Notes / Follow-ups (move that did not arrive with list B deleted elsewhere; queue written by an older version) are stated and were not counted against the fix.

### Required fixes before PR

None.

## Notes / Follow-ups

- **Known limit:** the app closes during a move, and list B is gone on the server when the move is sent again. Either another device deleted it, or this device did, with a full storage and the app closed a second time during that send. The server refuses the move until it is parked, and any later change to that task (the move back, a move to a third list, a new name) waits behind it. A probe on the base branch gave the same queue, server rows and screen after a failed send with the app open. With the app closed this is new: before this fix the two moves were merged and the queue emptied by itself. The task stays on the screen. Specs: "B intussen elders verwijderd". The blocked queue itself is LST-0114. After a failed send with the app open, a delete of the task waits behind the refused move too, as it does on the base branch.
- **Older version:** if it closed during the send, its queue has no marker, so the bug can still happen that one time.
