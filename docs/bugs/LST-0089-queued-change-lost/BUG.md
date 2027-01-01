# LST-0089 and LST-0090: A full storage hides waiting changes after a restart

**Date:** 2026-12-30
**Issue:** LST-0089 and LST-0090 (Kendo tinkerberg, Lijsten)
**Status:** Verified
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
rename of a missing list (title only), change nothing. A missing task that was completed before the
90-day window is not added either: it does not belong in the copy.

## Fix

**LST-0089.** New pure file `src/lib/replayQueue.ts` with `replayLists`, `replayTodoLists` and
`replayTasks`. `hydrate` in `useLists` and `bind` in `useTasks` and `useTodoLists` use them on the
loaded copy. Nothing is written and the outbox is not touched. `outbox.ts` has no function that
applies an operation to the state, so there was nothing to reuse.

- Refused (parked) operations and what waits behind them count too.
- A copy that already holds the operations stays the same. A create of a row that is already there
  replaces its content, because merging puts later changes into the create.
- A deleted list takes the tasks that end up in it. A task moved out of it stays.
- An order only moves the rows it names. When a task order is refused, or waits behind a refused
  operation, it skips a row changed after the order was made: that change can already be sent.
- An entry with an unknown type or incomplete content is skipped and stays in the outbox.
- `listsKnown` and `todoListsKnown` do not change. Waiting lists still show on a device without a
  copy: the loading text only appears when there is nothing to show.

**LST-0090.** The two lines in `pullFromServer` of `useTodoLists` are swapped.

**Tests.** `src/lib/replayQueue.spec.ts` covers every operation type on an old and on an up-to-date
copy. `src/composables/restart.spec.ts` restarts the real composables, with 150 fixed random series
of changes, refusals, pulls and a storage that fills up and empties.

## Verification

**Verified:** 2026-12-30 by bug-fix-verifier
**Reviewed against commit:** 836675d (an earlier pass at d9ac5bf gave 9 / 10, PASS)
**Score:** 8 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/restart.spec.ts`, `src/composables/useTodoLists.spec.ts` and
`src/lib/replayQueue.spec.ts` -> `npx vitest run <the three files>`. Result: **PASS** (65/65).

With `useLists.ts`, `useTasks.ts` and `useTodoLists.ts` put back to ca168a1 (run at d9ac5bf):
`restart.spec.ts` and `useTodoLists.spec.ts` gave 7 failed, 27 passed, for the described reasons
(`expected 'Melk' to be 'Havermelk'`, `expected 'Ramen' to be 'Ramen lappen'`, LST-0090
`expected false to be true`). With `replayQueue.ts` put back to d9ac5bf, the new spec for a clock
that runs ahead fails (1 failed, 30 passed). Both restored.

Full suite: 1127/1127 passed. `vue-tsc --noEmit -p tsconfig.app.json` and `eslint src`: no output.

### Requirements checked

- **Up-to-date copy gives the same state:** by reading `replayQueue.ts` against `blockKeys`,
  `dependsOn`, `compactOutbox` and `runFlush`; also covered by the specs. One narrow exception, see
  the second note under the table.
- **Task order:** an order that is parked or waits behind a parked operation skips a row changed
  after it was made; any other order applies to every row it names, whatever `updatedAt` says. If
  such an order is still in the outbox while a newer place was already sent (it was held before and
  the blocking operation is gone), it is sent afterwards, so the replay shows what the server will
  get.
- **No circular import:** `replayQueue` imports `outbox`, which imports only `types/sync` and
  `utils`; neither leads back.
- **All 16 operation types of both outboxes** are handled in `isReadable` and a replay function, and
  each occurs in `replayQueue.spec.ts`.
- **Deleted stays deleted, added shows once:** deletes are collected before the replay; rows are
  put by id. The known exception (operations already gone from the outbox) is LST-0096.
- **Outbox unchanged, starting does not throw:** the replay is pure and writes nothing; unknown or
  incomplete entries are skipped (one theoretical gap, first note under the table). Covered for a
  full storage in `restart.spec.ts`.
- **LST-0090:** the flag is set before the save that can throw.

### Regression scan

| File                                     | Change | Note                                                  |
| ---------------------------------------- | ------ | ----------------------------------------------------- |
| src/lib/replayQueue.ts                   | MINOR  | `heldEntries` can throw on a corrupt `waitForTaskIds` |
| src/composables/useLists.ts, useTasks.ts | OK     | Only the start state goes through the replay          |
| src/composables/useTodoLists.ts          | OK     | Replay at bind; two lines swapped in the pull         |
| src/types/app.ts                         | OK     | `isListItem` exported                                 |
| specs, AGENTS.md, CHANGELOG.md           | OK     | No tests removed or weakened                          |

- **Corrupt `waitForTaskIds` (MINOR):** `isReadable` does not check this field and `dependsOn` calls
  `.map` on it, so a value that is not an array makes `replayTasks` throw a `TypeError` at start
  (confirmed with a temporary spec). No app version writes such a value, and `pinnedKeys` and the
  flush already fail on it. Optional: require it to be absent or a list of ids in `isReadable`.
- **Order behind a merged create (no action):** after `compactOutbox` folds a later move into the
  create of a task, an order made before that move now comes after the create. The replay then shows
  the place from the order instead of the one in the copy. The server receives the same two
  operations in that sequence, so it ends at the place shown. This comes from the merging, not from
  this branch.

### Required fixes before PR

None. The `waitForTaskIds` check is optional.

## Notes / Follow-ups

- **After the verification at 836675d:** the optional check on `waitForTaskIds` is in `isReadable`
  now, with a case in `replayQueue.spec.ts`.
- **LST-0096 (filed, not fixed here).** The replay only knows what is still in the outbox. A change
  that has left it while the copy could not be saved is not shown after an offline restart. That
  goes for a sent change, and for a row that was made and deleted before a sync: `compactOutbox`
  removes both operations, so the deleted row can come back until the next pull. It also goes for a
  waiting item or task in a new list that was already sent: the list is in neither the copy nor the
  outbox, so its rows stay out of sight until the next pull. In all these cases an edit made before
  that pull is built on the old row and can overwrite the sent change. The random test leaves these cases out.
- **A waiting order of the lists is dropped when one of those lists is deleted**
  (`touchesList` in `outbox.ts`). The new order then never reaches the server, with or without a
  restart. Reported to the commander; the random test leaves it out.
- **A task moved into a task list that is deleted before the sync** comes back in its old list at
  the next pull, because `pruneQueueForTodoList` drops the move. Already noted as a follow-up in
  LST-0092. After a restart with an old copy it shows there straight away.
- **A waiting change of a task completed more than 90 days ago** is not visible on its day after a
  restart, until it is sent (`loadTasksForDay` leaves such a task out). This is older than this
  branch and needs no full storage. Reported to the commander.
