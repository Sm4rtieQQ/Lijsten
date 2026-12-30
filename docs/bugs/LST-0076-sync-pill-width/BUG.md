# LST-0076: Sync pill with an error or a waiting change is too wide at 360 px

**Date:** 2026-12-30
**Issue:** LST-0076 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

When a sync fails or changes are waiting, the sync pill shows words plus the time of the last sync. At 360 px that is wider than its row. On the task list and list pages the pill runs past the row, the back button wraps and the page gets too wide; on the start page the pill lies over the section button. LST-0068 fixed this for the synced state only.

## Reproduction Steps

**Failing test (3a):** `src/components/SyncIndicator.spec.ts` ("laatste sync today / earlier / never" for `error` and `pending`, and "over middernacht").
Run with: `npx vitest run src/components/SyncIndicator.spec.ts`

The specs pin what the pill shows; jsdom cannot measure a width. The widths were measured in headless Chromium on the real app at 360 px (script outside the repo, sync state set by hand), 288 combinations of page, state, time and open/collapsed.

## Root Cause

In `src/components/SyncIndicator.vue` the label and the time are both `flex-none whitespace-nowrap`, so the pill is always as wide as its text. Only `synced` with a date dropped a part (`hidesLabel`); `error` and `pending` always showed both. The back buttons had no `whitespace-nowrap`, so they wrapped before the row overflowed.

## Chosen Approach

Option A, "Keep the words" (user decision d9, 2026-12-30): `error` never shows a time, `pending` shows it only when the last sync was today.

## Fix

- `SyncIndicator.vue`: `visibleTime` decides per state which time the pill shows, or none. `synced` is unchanged, and so are the tooltip and `aria-label` (words and full date). It is a `computed`, so a waiting pill that is redrawn after midnight does not turn its time into a date.
- `TodoListDetailView.vue`, `ListDetailView.vue`: `whitespace-nowrap` on the back button.
- AGENTS.md §7.4, the changelog and `docs/device-tests.md` updated.

Measured at 360 px, visible pill width and the gap to the button beside it:

| The pill says | Page | Before | After |
| --- | --- | --- | --- |
| Failed, earlier day | task list, list | 243 to 275 px, up to 31 px page overflow, button wraps | 157 px, gap 75 / 70 |
| Failed, earlier day | start | 76 to 108 px over the button (69 to 101 on `Mijn lijstjes`) | 157 px, gap 10 / 17 |
| Failed, today | start | 14 to 30 px over the button (7 to 23) | 157 px, gap 10 / 17 |
| Failed, never synced | start | 6 px over the button (gap 1) | 157 px, gap 10 / 17 |
| Waiting, earlier day | start | 2 to 34 px over the button (up to 27) | 83 px, gap 84 / 91 |
| Waiting, today | all | 107 to 123 px, fits | unchanged |

## Verification

## Notes / Follow-ups

- The unchanged green pill `Gesynchroniseerd` with today's time is 152 to 168 px wide, depending on the digits. With the widest time measured (`00:00`) it reaches 1 px into the box of the section button on `Mijn taken`, for 1.5 s; that edge of the button is empty space beside the arrow. The digit width is LST-0083.
