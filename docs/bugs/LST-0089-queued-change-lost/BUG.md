# LST-0089 and LST-0090: A full storage hides waiting changes after a restart

**Date:** 2026-12-30
**Issue:** LST-0089 and LST-0090 (Kendo tinkerberg, Lijsten)
**Status:** Fixing
**Source:** Found by reading while working on LST-0071

## Problem

**LST-0089 (data loss).** With the storage nearly full, a change can still fit in the outbox while
the local copy of the lists or tasks no longer fits. The change is on screen and will be sent, but
after a restart the app shows the old copy. The next change to the same item or task is made from
that old copy and sends the whole row, so it overwrites the waiting change. Expected: after a
restart the waiting changes are on screen and a new change builds on them.

**LST-0090.** On a device without a copy of the task lists, a pull that cannot be stored leaves the
overview on `Takenlijsten ophalen…` for good when the server has no task lists. Expected:
`Nog geen takenlijsten` with the button to make one.

## Reproduction Steps

**Failing tests (3a):** `src/composables/restart.spec.ts` (LST-0089, one for lists and one for
tasks) and `src/composables/useTodoLists.spec.ts`, "volle opslag: ook als de kopie niet past zijn de
takenlijsten bekend (LST-0090)". Both make `Storage.prototype.setItem` throw a `QuotaExceededError`.

```
npx vitest run src/composables/restart.spec.ts src/composables/useTodoLists.spec.ts
```

## Root Cause

Line numbers are those of the base, `fix/lst-0071-storage-full` (ca168a1).

**LST-0089.** A mutation writes the outbox first and the local copy after it. The second write may
fail without a message (`useLists.ts:97`, `useTasks.ts:131`, `useTodoLists.ts:90`), so the copy can
be behind the outbox. At start `hydrate` (`useLists.ts:139`) and `bind` (`useTasks.ts:98`,
`useTodoLists.ts:55`) load only the copy and never look at the outbox. `item.update` and
`task.update` carry the whole row, built from what is in memory, so the next change sends the old
values of every other field.

**LST-0090.** `useTodoLists.ts:212` saves the pulled lists before `todoListsKnown` becomes true on
the next line. The save throws when storage is full, so the flag stays false. `useLists` already
sets its flag before the save.

## Chosen Approach

Approved by the commander on 2026-12-30: at start, replay the waiting operations over the local
copy, in memory only (LST-0089), and set `todoListsKnown` before the save (LST-0090).

**Choice A:** an update of an item, task or task list that is missing from the copy shows it, since
the operation carries the whole row. A waiting delete always wins. An item whose list is gone, and a
rename of a missing list (title only), change nothing.

## Fix

**LST-0089.** New pure file `src/lib/replayQueue.ts` with `replayLists`, `replayTodoLists` and
`replayTasks`. `hydrate` in `useLists` and `bind` in `useTasks` and `useTodoLists` use them on the
loaded copy. Nothing is written and the outbox is not touched. `outbox.ts` has no function that
applies an operation to the state, so there was nothing to reuse.

- Refused (parked) operations and what waits behind them count too.
- A copy that already holds the operations stays the same. A create of a row that is already there
  replaces its content, because merging puts later changes into the create.
- A deleted list takes the tasks that end up in it. A task moved out of it stays.
- An order only moves the rows it names. For tasks it skips a row changed after the order was made:
  behind a refused order such a change can already be sent.
- An entry with an unknown type or incomplete content is skipped and stays in the outbox.
- `listsKnown` and `todoListsKnown` do not change. Waiting lists still show on a device without a
  copy: the loading text only appears when there is nothing to show.

**LST-0090.** The two lines in `pullFromServer` of `useTodoLists` are swapped.

**Tests.** `src/lib/replayQueue.spec.ts` covers every operation type on an old and on an up-to-date
copy. `src/composables/restart.spec.ts` restarts the real composables, with 150 fixed random series
of changes, refusals, pulls and a storage that fills up and empties.

## Verification

## Notes / Follow-ups

- **LST-0096 (filed, not fixed here).** The replay only knows what is still in the outbox. A change
  that has left it while the copy could not be saved is not shown after an offline restart. That
  goes for a sent change, and for a row that was made and deleted before a sync: `compactOutbox`
  removes both operations, so the deleted row can come back until the next pull. The random test
  leaves both out.
- **A waiting order of the lists is dropped when one of those lists is deleted**
  (`touchesList` in `outbox.ts`). The new order then never reaches the server, with or without a
  restart. Reported to the commander; the random test leaves it out.
- **A task moved into a task list that is deleted before the sync** comes back in its old list at
  the next pull, because `pruneQueueForTodoList` drops the move. Already noted as a follow-up in
  LST-0092. After a restart with an old copy it shows there straight away.
