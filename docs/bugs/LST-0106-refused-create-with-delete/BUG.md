# LST-0106: A refused new task that is already deleted keeps the queue stuck

**Date:** 2026-12-31
**Issue:** LST-0106 and LST-0129 (list items) (Kendo tinkerberg, Lijsten)
**Status:** Verified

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

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 7989107
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/refusedCreateDelete.spec.ts` → ran with
`npx --no-install vitest run src/composables/refusedCreateDelete.spec.ts src/lib/outbox.triedCreate.spec.ts`.
Result: **PASS** (2 files, 62 tests).

The same spec on a `git archive` copy of the base `5956b1f` fails 21 of its 26 tests, among them every case for a
deleted refused task (LST-0106) and list item (LST-0129). The 5 that pass there are consistent with the list-delete
cases that were already fixed by LST-0109.

Other checks on HEAD:

- Full `vitest run`: 1481 of 1482 passed. The one failure was the known 5 s timeout in `restart.spec.ts` (5.3 s);
  run again on its own, all 7 tests passed.
- `verify:data` (133 checks), `typecheck`, `lint` and `format:check`: clean.

### Regression scan

| File                                                                                | Change | Note                                                                                                                                                                               |
| ----------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/outbox.ts`                                                                 | OK     | `replaceTriedCreate` acts only with a create of the same id in the queue, matches on `item:`/`task:` keys only, and the delete is always pushed. Without a create nothing changes. |
| `src/lib/outbox.spec.ts`                                                            | OK     | Expectation follows the new behaviour; create with update alone is still asserted to stay.                                                                                         |
| `src/lib/sync.sending.spec.ts`                                                      | OK     | The same, for a create with the `SENDING` mark.                                                                                                                                    |
| `src/lib/park.spec.ts`                                                              | OK     | Still checks that operations wait behind a parked create, now with an update and a reorder.                                                                                        |
| `scripts/verify-data-layer.ts`                                                      | OK     | Now expects only the delete to be sent.                                                                                                                                            |
| `src/composables/refusedCreateDelete.spec.ts`, `src/lib/outbox.triedCreate.spec.ts` | OK     | New tests.                                                                                                                                                                         |
| `AGENTS.md`, `CHANGELOG.md`                                                         | OK     | Match the code, including the known limit.                                                                                                                                         |

### Required fixes before PR

None.

## Notes / Follow-ups

- List items have the same bug (`item.create` with `item.delete`). Lists and task lists do not: deleting one removes
  its waiting create from the queue.
- Known limit: a create request that is still on its way and reaches the server after the delete brings the item or
  task back. This also holds for a create that only timed out. Before the fix the create was sent again before the
  delete, so the gap was smaller: the old request had to arrive after both.
- Known limit: a `task.reorder` that waited for the create is now sent as well. If another task in it was moved in the
  meantime, and that move was already sent, the reorder puts back its old position. Seen in a test with the fake
  server. The base does the same when a parked create succeeds later; deleting the task is a new way to get there.
- The app cannot make something again with the same id: every new item and task gets a new id (`createId`).
- A single `item.delete` request filters on `id` only; only the bundle also filters on `list_id`. Left as it is on
  purpose (commander, 2026-12-31): the id is unique and the server's access rules apply.
- A run stops at a create that the server refuses and that is not parked yet. With other refused creates in the queue,
  the delete therefore goes in a later run. That is not new.
- `restart.spec.ts` (random test, limit 5 s) timed out once in a full run. Not caused by this fix: in 6 full runs of
  each version, alternating, this branch took 3.2 to 4.3 s, and `5956b1f` took 2.8 to 3.3 s and timed out once at
  7.2 s. Alone, both take about 1 to 3 s. It depends on how busy the machine is; LST-0116 (#139) covers that test.
