# LST-0110: Deleting a task list before the first fetch names too few open tasks

**Date:** 2026-12-31
**Issue:** [LST-0110](https://tinkerberg.kendo.dev) (Kendo, project LST)
**Status:** Fixing

## Problem

On a device where the task lists have come in but the tasks have never been fetched, the delete window of a task list counts only the tasks this device knows: `Verwijdert ook 1 open taak.`, or no line at all when it knows none. The server then deletes every task of that list, so the window promises less than what happens.

Expected (d30, decided by the user on 2026-12-31): until the tasks have come in once, the window says `Verwijdert ook alle taken in deze lijst.`, without a number. Deleting stays possible, and after the first fetch nothing changes.

## Reproduction Steps

**Failing test (3a):** `src/components/TodoListsOverview.spec.ts::verwijderen vóór de eerste keer ophalen noemt geen aantal, ook niet met eigen taken (LST-0110)`
Run with: `npx vitest run src/components/TodoListsOverview.spec.ts src/components/ConfirmDeleteDialog.spec.ts -t "LST-0110"`

Before the fix 3 of the new specs fail: the line is missing when no tasks are known. The others guard what must stay the same (offline with known tasks, the window of a shopping list) and the change to a number while the window is open.

## Root Cause

`TodoListsOverview.vue:187-191` passes `openTasksOf(id)` to the dialog: the number of open tasks in `tasks`, with `?? 0` for a list without any. That number ignores `tasksKnown`, which the card right above it does use (`cardOpenTasks`, LST-0077). `ConfirmDeleteDialog.vue` takes only a number, so it cannot tell "unknown" from "none" and hides the line at 0.

## Chosen Approach

Approved by the commander on 2026-12-31: `openTasks` of the dialog may be `null` ("not fetched yet"), and the overview passes the same value to the card and the dialog.

## Fix

- `ConfirmDeleteDialog.vue`: `openTasks` is `number | null`. With `null` the line of a task list is `Verwijdert ook alle taken in deze lijst.`: the same element and the same `aria-describedby`. The window of a shopping list never has the line.
- `TodoListsOverview.vue`: `openTasksOf` returns `null` until `tasksKnown` and replaces `cardOpenTasks`, so the card and the dialog cannot disagree.
- AGENTS.md §8.3 and §8.18, and the changelog, describe the text.

## Verification

## Notes / Follow-ups
