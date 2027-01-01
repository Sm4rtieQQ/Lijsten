# LST-0114: A new or moved task in a list that another device deleted stays stuck

**Date:** 2027-01-01
**Issue:** LST-0114 and LST-0146 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

One device puts a new or moved task (or a new shopping item) in a list that another device has deleted. The server
refuses it for good.

- **LST-0114:** every later change of that task, its delete, and the delete of its old list wait behind the refused
  change for ever. The pill stays red.
- **LST-0146:** the list disappears from the screen and the task with it, while the task still waits in the queue. The
  user cannot see it, move it or save it.

## Reproduction Steps

**Failing test (3a):** `src/composables/deletedListNewTask.spec.ts` (two devices, real sync and storage, fake server
with the access rules and the cascades of the database)
Run with: `npx vitest run src/composables/deletedListNewTask.spec.ts`

On the base (`a4d8d61`) 27 of its 33 tests fail: in 24 the queue never becomes empty, in 2 the list does not come
back, and in one the app does not pull after parking. The 6 that pass guard what must not change.

## Root Cause

- The server refuses a new or moved task, or a new shopping item, whose list does not exist. The code is `42501`: the
  access rules (`with check`) require the list, and Postgres checks them before the foreign key (`23503`).
  `supabase-sql.yml` now checks this on a real Postgres. Sending it again never helps, so after 3 refusals it is
  parked.
- `compactOutbox` (`src/lib/outbox.ts`) never replaced an operation that was tried before. A later change that would
  solve the problem (move the task to a list that exists, or delete it) therefore waited behind the refused one.
- The pull keeps the parked task, but not its list: that list is gone on the server, so it leaves the screen.

## Chosen Approach

Approved by the user on 2027-01-01:

1. A later change or delete of the same task replaces a refused change.
2. The deleted list comes back, with only the new or moved task or item in it. What was in the list before stays
   deleted.

No change of the database, its rules or the screen.

## Fix

- `compactOutbox`: a later `task.update` or `task.delete` replaces a refused `task.update`. The first `fromTodoListId`
  stays and the waiting delete of the old list stays behind it. A later `task.update` also replaces a `task.create`
  that was refused because its list may be missing (`42501` or `23503`): it becomes a new create with the latest state.
- `refusedOnly` (new optional field on a waiting `task.create`): every attempt was refused, so the task is certainly
  not on the server. Only then is the create replaced. Otherwise it may have arrived earlier, and the server would
  ignore the new create with the later change in it.
- `reviveLists` (`src/lib/outbox.ts`), used by the pulls of `useTodoLists` and `useLists`: when the server does not
  have the list of a refused task or item and this device still does, a create of that list goes to the front of the
  queue, the refusals of those operations are cleared, and a reorder puts the list back in its place. The code alone
  proves nothing (an unconfirmed email address also gives `42501`), so the server's own lists decide. The queue is saved
  last, so with full storage the pulled lists still come in (LST-0090).
- `useSync`: only a pull can bring the list back, and an app that is open and up to date does not pull by itself. So
  when a flush parks such an operation, it marks the pull as due once; the existing quiet catch-up does the rest.
- `reviveLists` looks at where a refused task or item goes in the compacted queue, because it can change while the pull
  is running. Renamed or checked off: its list still comes back. Deleted or moved on: the old list does not, but the new
  one does when that was deleted elsewhere too. A list whose own create is already waiting gets no second one.
- `prepare` (`src/lib/sync.ts`): a refused create or move that is sent again also gets the `SENDING` mark. Such a retry
  can succeed, because the list can be back by then. If the app closes before the answer, the change may be on the
  server, and then it must not be replaced: the server ignores a second create, so the later change would be lost.
  For the same reason an operation is only replaced when its last attempt ended in a refusal. Only the first
  retry of a move after `reviveLists` gets no mark: its refusals are cleared, so it is not replaced anyway.
- `finish` (`src/lib/sync.ts`): the mark is an empty error text, so a parked operation that still has it now gives the
  general error instead of an empty one.

Older specs that expected the old behaviour and changed:

- `outbox.triedCreate.spec.ts`, "zonder create blijft een geparkeerde update staan": for a task only the delete stays;
  for an item nothing changes.
- `outbox.movedTask.spec.ts`, "een geparkeerde verhuizing: de delete en de wijziging wachten": the change replaces the
  parked move; the delete still waits.
- `movedBackTaskListDelete.spec.ts`, "B intussen elders verwijderd": the way back now arrives.

## Verification

**Verified:** 2027-01-01 by bug-fix-verifier
**Reviewed against commit:** a7bf38d
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/deletedListNewTask.spec.ts` → ran with
`npx --no-install vitest run src/composables/deletedListNewTask.spec.ts --maxWorkers=1`.
Result: **PASS**. On a `git archive` copy of the base `a4d8d61` 27 of the 33 tests fail.

Other checks on HEAD:

- The related specs: 30 files, 1132 tests passed. The full suite was not run locally.
- Type check, and lint on `src/lib`, `src/composables` and `src/types`: clean.
- Five deliberate breaks of the new code were each caught by at least one test.

### Regression scan

| File                                                             | Change | Note                                                                                       |
| ---------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------ |
| `src/lib/outbox.ts`                                              | OK     | Lists come back by where a refused task or item goes now; changes during the pull checked. |
| `src/composables/useSync.ts`                                     | OK     | The pull after parking does not loop, keeps unsent changes and leaves the sync time alone. |
| `src/lib/sync.ts`, `src/lib/idMigration.ts`, `src/types/sync.ts` | OK     | No unexplained change in behaviour.                                                        |
| `src/composables/useLists.ts`, `src/composables/useTodoLists.ts` | OK     | No problem found.                                                                          |
| `.github/workflows/supabase-sql.yml`                             | OK     | Read only, no Postgres here; the CI job has to confirm it.                                 |
| Specs, `AGENTS.md`, `CHANGELOG.md`                               | OK     | No test weakened; the stated numbers are right.                                            |

### Required fixes before PR

None. Check that the `supabase-sql` CI job is green on the PR.

## Notes / Follow-ups

Known limits, not solved here:

- The list comes back after 3 refusals, about a minute with the timers of the app. Until then the pill can be red.
- Tasks and items that were in the list before do not come back. A change of one of them does not bring the list back:
  the server does not refuse it, it touches nothing.
- When the other device deletes the list again, or its delete arrives later, the list and the new task are gone. If
  the old list of a moved task is deleted too, the task is gone everywhere.
- When the task is moved on or deleted after the list was already on its way back, the list stays, empty.
- A new task that had an attempt with an unknown result (timeout, app closed) or a refusal before this update is not
  replaced by a later change. It waits until its list is back; if this device deleted that list too, until `Weggooien`.
- A new task with such an unknown result that was moved on: its first list comes back too, empty, because the create has
  to succeed before the move can go.
- A task that got stuck before this update, whose list this device no longer knows, keeps waiting until `Weggooien`:
  the title of the list is unknown.
- A move that is refused, arrives on a retry while the app closes, and is then moved back, after which that other list
  is deleted offline: the task can show up again in the other list. Nothing is lost.
- A refused change of a shopping item is not replaced by a later change or delete (`item.update`).
