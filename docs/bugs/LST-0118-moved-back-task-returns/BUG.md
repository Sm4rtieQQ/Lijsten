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

An update that keeps its list gets no marker, so it costs no extra queue write.

The mirror case, list B deleted after the task went back to A, is "ABA, 0 keer mislukt, B weg" and "ABA, 1 keer mislukt, B weg" under each ending: the task stays in A.

## Verification

## Notes / Follow-ups

- **Known limit:** the app closes during a move that did not arrive, and list B is deleted on another device. The server refuses the move until it is parked, and the move back waits behind it. A probe on the base branch gave the same queue, server rows and screen after a failed send with the app open. With the app closed this is new: before this fix the two moves were merged and the queue emptied by itself. The task stays on the screen. Specs: "B intussen elders verwijderd". The blocked queue itself is LST-0114.
- **Older version:** if it closed during the send, its queue has no marker, so the bug can still happen that one time.
