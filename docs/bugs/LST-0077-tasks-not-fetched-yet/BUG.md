# LST-0077: "Geen open taken" is shown before the tasks have ever been fetched

**Date:** 2026-12-31
**Issue:** [LST-0077](https://tinkerberg.kendo.dev) (Kendo, project LST)
**Status:** Fixing

## Problem

On a device that knows the task lists but has never fetched the tasks, the card and the page of a task list say `Geen open taken`, and the day view and the calendar panel say `Niets gepland.` and `Alles is ingepland.`. The app does not know that yet: the tasks may well be on the server. Task lists already have a "not fetched yet" state (`Takenlijsten ophalen…`); tasks have none.

## Reproduction Steps

**Failing test (3a):** `src/components/TodoListsOverview.spec.ts::taken nog nooit opgehaald: de kaart zegt niet dat er geen open taken zijn (LST-0077)`
Run with: `npx vitest run src/components/TodoListsOverview.spec.ts -t "LST-0077"`

Before the fix: `expected 'WerkGeen open taken→' not to contain 'Geen open taken'`.

In the app: the task lists come in but the task pull fails, or is skipped because something changed locally during it or is still waiting in the queue. The texts then stay wrong until a later pull succeeds, also after a restart without a connection.

## Root Cause

`bind()` in `src/composables/useTasks.ts:107` turns "nothing stored" (`loadTasks` returns `null`) into `[]`, and nothing records whether a pull ever succeeded. Every text counts that empty array, so "unknown" and "none" look the same.

Copying `todoListsKnown` is not enough: `persist()` (`useTasks.ts:136`) also writes the cache for a task added before the first fetch. After a restart that cache exists, although the server's tasks were never fetched, so "a cache exists" does not prove "fetched".

## Chosen Approach

Approved by the commander on 2026-12-31, on the user's decision d21 (show `Taken ophalen…`, with the wording and look of `Takenlijsten ophalen…`, until the tasks have come in once):

1. `useTasks` keeps `tasksKnown`: have the tasks of this user ever been fetched?
2. An extra key, `lijstjes:tasks-partial:<userId>`, marks a cache that was written before the first fetch. It is the inverse marker on purpose: installs that already have a cache need no migration and count as known.
3. One function writes the task cache, so the marker rule holds for every writer.
4. The card, the page, the day view and the calendar panel show `Taken ophalen…` until `tasksKnown`.

Counts (d29, decided by the Admiral on 2026-12-31 from d21; the user can still change it): option A, leave the numbers out until the tasks are in. Headings without `(0)`, `Niet ingepland` without a number, screen reader labels without "geen taken", day cells blank, also when tasks were added locally in that time. Those tasks do show in the lists.

## Fix

- `src/lib/storage.ts`: the `tasks-partial` key with `loadTasksPartial` / `saveTasksPartial`; `clearUserData` removes it.
- `src/composables/useTasks.ts`: `tasksKnown`, and `saveCache` as the only writer of the task cache. Not yet known: marker first, then the cache. Known: cache first, then the marker goes. A failed write (storage full) therefore never leaves a partial cache that counts as fetched. A successful pull, or a server without the `tasks` table, sets `tasksKnown`; an error, a user switch, a waiting queue or a discarded answer does not.
- `src/lib/openTasks.ts`: `openTasksText(null)` gives `Taken ophalen…`, used by the card and the page.
- `TasksSection.vue`, `TaskCalendar.vue`: `Taken ophalen…` in place of the empty texts; headings, the wide `Niet ingepland` cell and `Toon alle` without a number.
- `useTaskCalendar.ts`, `taskFormat.ts`, `UiDayCell.vue`: day cells and labels without a count, tick or "geen taken".

## Verification

## Notes / Follow-ups

- An offline first start, or a first fetch that keeps failing, stays on `Taken ophalen…`, like the task lists do today.
- A cache that an older version wrote before the first fetch has no marker and counts as known until the next successful pull.
- `src/lib/idMigration.ts` also rewrites the task cache, but only replaces ids in a cache that exists and leaves the marker alone.
- The delete dialog still names the local number of open tasks (`Verwijdert ook 1 open taak.`), also before the first fetch. Not covered by d29; reported to the commander.
- `todoListsKnown` has the same trap (a list made before the first fetch counts as fetched after a restart). The commander files it as its own bug.
