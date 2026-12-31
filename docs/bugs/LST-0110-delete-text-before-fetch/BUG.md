# LST-0110: Deleting a task list before the first fetch names too few open tasks

**Date:** 2026-12-31
**Issue:** [LST-0110](https://tinkerberg.kendo.dev) (Kendo, project LST)
**Status:** Verified

## Problem

On a device where the task lists have come in but the tasks have never been fetched, the delete window of a task list counts only the tasks this device knows: `Verwijdert ook 1 open taak.`, or no line at all when it knows none. The server then deletes every task of that list, so the window promises less than what happens.

Expected (d30, decided by the user on 2026-12-31): until the tasks have come in once, the window says `Verwijdert ook alle taken in deze lijst.`, without a number. Deleting stays possible, and after the first fetch nothing changes.

## Reproduction Steps

**Failing test (3a):** `src/components/TodoListsOverview.spec.ts::verwijderen vóór de eerste keer ophalen noemt geen aantal, ook niet met eigen taken (LST-0110)`
Run with: `npx vitest run src/components/TodoListsOverview.spec.ts src/components/ConfirmDeleteDialog.spec.ts -t "LST-0110"`

Before the fix 5 of the new specs fail: the line is missing when no tasks are known, or names the one task of this device. The other 2 guard what must stay the same: the number after an offline start with fetched tasks, and the window of a shopping list.

## Root Cause

`TodoListsOverview.vue:187-191` passes `openTasksOf(id)` to the dialog: the number of open tasks in `tasks`, with `?? 0` for a list without any. That number ignores `tasksKnown`, which the card right above it does use (`cardOpenTasks`, LST-0077). `ConfirmDeleteDialog.vue` takes only a number, so it cannot tell "unknown" from "none" and hides the line at 0.

## Chosen Approach

Approved by the commander on 2026-12-31: `openTasks` of the dialog may be `null` ("not fetched yet"), and the overview passes the same value to the card and the dialog.

## Fix

- `ConfirmDeleteDialog.vue`: `openTasks` is `number | null`. With `null` the line of a task list is `Verwijdert ook alle taken in deze lijst.`: the same element and the same `aria-describedby`. The window of a shopping list never has the line.
- `TodoListsOverview.vue`: `openTasksOf` returns `null` until `tasksKnown` and replaces `cardOpenTasks`, so the card and the dialog cannot disagree.
- AGENTS.md §8.3 and §8.18, and the changelog, describe the text.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 161a97b
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/components/TodoListsOverview.spec.ts` (with `ConfirmDeleteDialog.spec.ts`) → ran with `npx vitest run src/components/TodoListsOverview.spec.ts src/components/ConfirmDeleteDialog.spec.ts -t "LST-0110"`. Result: **PASS**.

```
 Test Files  2 passed (2)
      Tests  6 passed | 15 skipped (21)
```

Both spec files without the filter: 21 / 21 passed.

Red check: in a scratch copy with the two `.vue` files taken from `origin/fix/lst-0077-tasks-not-fetched-yet`, the same command gave `3 failed | 3 passed`, as BUG.md states. The failures include the named repro (the delete line is missing when no tasks are known).

### Regression scan

| File                                                   | Change | Note                                                                                                     |
| ------------------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------- |
| src/components/ConfirmDeleteDialog.vue:19,41-49        | OK     | `null` gives the d30 text; 0, 1 and N behave as before; a shopping list never has the line               |
| src/components/TodoListsOverview.vue:38-40,105,128,190 | OK     | `openTasksOf` replaces `cardOpenTasks`; card, ghost card and dialog get the same value; no other callers |
| src/components/*.spec.ts                               | OK     | only additions, plus a wider parameter type in the `open` helper                                         |
| AGENTS.md §8.3, §8.18; CHANGELOG.md                    | OK     | match the behaviour                                                                                      |

### Required fixes before PR

None.

## Notes / Follow-ups

- After the verdict only specs and this file changed. The branch review found that the offline spec could not fail, so it now starts offline from the stored cache, once fetched and once never fetched. Red check repeated with the components of the base branch: 5 failed, 2 passed. With the fix: 7 passed.
- After the first fetch the window still names the number this device knows (d30: nothing changes then). If another device added tasks that have not come in here yet, for example offline, that number is too low as well. Older behaviour, reported to the commander.
