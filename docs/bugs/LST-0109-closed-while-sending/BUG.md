# LST-0109: Closing the app while it is sending loses a later change or brings back a deleted item

**Date:** 2026-12-31
**Issue:** LST-0109 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

A new item, list, task or task list has reached the server, but the app is closed before the send run ends. If the
person then changes that thing before the next run, the change never reaches the server. If they delete it (an item or
a task), it stays on the server and comes back with the next pull.

## Reproduction Steps

**Failing test (3a):** `src/composables/closedWhileSending.spec.ts`
Run with: `npx vitest run src/composables/closedWhileSending.spec.ts`

The spec runs 9 cases under 4 endings: closed after the answer (the stored data at the moment the second request
starts), closed before the answer, closed while the request never arrived, and the app stays open but the answer is
lost. For the closed endings it restarts the app with that stored data without internet
(`navigator.onLine === false`). Three more specs cover the pill, a user switch and a queue of an older version.

With the old `src/lib/sync.ts` 14 specs fail: 7 of the 9 cases, under both endings where the app closed and the create
had arrived. Those cases are a change to an item, list, task and task list; a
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
create changes nothing on the server, so what is merged into it never arrives. Everything else does its work when it is
sent a second time.

## Fix

- `src/types/sync.ts`: `SENDING` sets the mark, `NOT_SENT` clears it. `mayHaveArrived` is true for a failed or marked
  operation; `hasFailed` leaves the mark out, so the pill does not change.
- `src/lib/outbox.ts`: `compactOutbox` and `pruneQueueForTodoList` use `mayHaveArrived`.
- `src/lib/sync.ts`: `prepare` runs before every request. It stops the run when the stored queue is cleared, and
  otherwise writes the queue only if something changed. It starts from the queue as stored now. If that queue does not
  fit, the previous one stays and sending goes on. When the local copy is behind (`isInCopy` in `src/lib/sentCopy.ts`),
  what was sent stays in the queue until the end of the run, the creates with their mark: updating the copy earlier would use the space
  `finish` needs to save what failed (found in the branch review). `notArrived` clears the mark this run set when the server refused the whole
  request (missing table, or a bundle with a duplicate).

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** e286d41
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/closedWhileSending.spec.ts`, run with
`npx vitest run src/composables/closedWhileSending.spec.ts`. Result: **PASS** (39 of 39).

With the base version of `src/lib/sync.ts`, in a `git archive` copy outside the worktree, 14 tests
fail (25 pass): the same 7 of the 9 cases, under both endings.

Full suite, run on its own at a load average of about 35: 99 files and 1265 tests passed, including
the random test in `restart.spec.ts`. `vue-tsc -b` and `eslint src` are clean.

### Regression scan

| File                              | Change | Note                                                                                    |
| --------------------------------- | ------ | --------------------------------------------------------------------------------------- |
| `src/lib/sync.ts`                 | OK     | The mark is set before each request and cleared on a refused request.                   |
| `src/lib/sentCopy.ts`             | OK     | `isInCopy` only reads. With a copy that is behind, sent operations stay until `finish`. |
| `src/lib/outbox.ts`               | OK     | Merging and pruning now also leave marked creates alone.                                |
| `src/types/sync.ts`               | OK     | `hasFailed` leaves the mark out, so it does not show as an error.                       |
| `src/lib/testing/fakeSupabase.ts` | OK     | Test helper only.                                                                       |
| Specs                             | OK     | Compared with the base branch only added checks; none removed or weakened.              |
| `AGENTS.md`, `CHANGELOG.md`       | OK     | Match the change, including the copy that is left alone and the stop after clearing.    |

### Required fixes before PR

None. The known limits are listed under Notes / Follow-ups.

## Notes / Follow-ups

- **Behaviour change:** after the stored queue was cleared during a run, the old code kept sending the rest from memory.
  No rule or spec asked for that. The run now stops before the next request.
- **Known limit:** a queue left behind by an older version that was closed while sending has no mark. The old bug can
  still happen that one time.
- **Known limit:** a create that arrived, was deleted on another device and is then sent again comes back. This now only
  concerns the request that was in flight, or every create of the run when the local copy is behind (full storage).
- **Known limit:** a create that never arrived, in a list that was deleted on another device, is sent and refused. It
  then counts and parks like any other refused create, also when the item was deleted here in the meantime. Before, the
  create and its delete dropped out together.
- **Known limit:** with full storage and a failed write there is no mark, so closing at that moment has the old risk.
