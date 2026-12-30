# LST-0076: Sync pill with an error or a waiting change is too wide at 360 px

**Date:** 2026-12-30
**Issue:** LST-0076 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

When a sync fails or changes are waiting, the sync pill shows words plus the time of the last sync. At 360 px that is wider than its row. On the task list and list pages the pill runs past the row, the back button wraps and the page gets too wide; on the start page the pill lies over the section button. LST-0068 fixed this for the synced state only.

## Reproduction Steps

**Failing test (3a):** `src/components/SyncIndicator.spec.ts` ("laatste sync today / earlier / never" for `error` and `pending`, and "opnieuw getekend na middernacht").
Run with: `npx vitest run src/components/SyncIndicator.spec.ts`

The specs pin what the pill shows; jsdom cannot measure a width. The widths were measured in headless Chromium on the real app at 360 px (script outside the repo, sync state set by hand), 288 combinations of page, state, time and open/collapsed.

## Root Cause

In `src/components/SyncIndicator.vue` the label and the time are both `flex-none whitespace-nowrap`, so the pill is always as wide as its text. Only `synced` with a date dropped a part (`hidesLabel`); `error` and `pending` always showed both. The back buttons had no `whitespace-nowrap`, so they wrapped before the row overflowed.

## Chosen Approach

Option A, "Keep the words" (user decision d9, 2026-12-30): `error` never shows a time, `pending` shows it only when the last sync was today.

## Fix

- `SyncIndicator.vue`: `visibleTime` decides per state which time the pill shows, or none. `synced` is unchanged, and so are the tooltip and `aria-label` (words and full date). It and `hidesLabel` are plain functions, not `computed`: "today" is worked out on every redraw, so after midnight a waiting pill drops yesterday's time and a green pill swaps its word for the date.
- `TodoListDetailView.vue`, `ListDetailView.vue`: `whitespace-nowrap` on the back button.
- AGENTS.md §7.4, the changelog and `docs/device-tests.md` updated.

Measured at 360 px, visible pill width and the gap to the button beside it:

| The pill says        | Page            | Before                                                      | After               |
| -------------------- | --------------- | ----------------------------------------------------------- | ------------------- |
| Failed, earlier day  | task list, list | 243 to 275 px, up to 31 px page overflow, button wraps      | 157 px, gap 75 / 70 |
| Failed, earlier day  | start           | 76 to 108 px over the button (69 to 101 on `Mijn lijstjes`) | 157 px, gap 10 / 17 |
| Failed, today        | start           | 14 to 30 px over the button (7 to 23)                       | 157 px, gap 10 / 17 |
| Failed, never synced | start           | 6 px over the button (gap 1)                                | 157 px, gap 10 / 17 |
| Waiting, earlier day | start           | 2 to 34 px over the button (up to 27)                       | 83 px, gap 84 / 91  |
| Waiting, today       | all             | 107 to 123 px, fits                                         | unchanged           |

## Verification

**Verified:** 2026-12-30 by bug-fix-verifier
**Reviewed against commit:** 79cce09
**Score:** 10 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/components/SyncIndicator.spec.ts` ran with `npx vitest run src/components/SyncIndicator.spec.ts src/components/ListDetailView src/components/TodoListDetailView`. Result: **PASS**.

```
 Test Files  3 passed (3)
      Tests  40 passed (40)
```

With the `SyncIndicator.vue` of 34cd54b in a copy outside the worktree, both midnight specs fail (17 pass): `expected 'In wachtrij23:50' to be 'In wachtrij'` and `expected 'Gesynchroniseerd23:50' to be '08/12/2026, 23:50'`.

**Width measurement at 360 px (headless Chromium, re-run on 79cce09):** 288 rows, 0 page errors. All `error` and `pending` rows are ok, with the same widths and gaps as in the table under Fix. One row is flagged: the green pill with today's widest time on `Mijn taken` (gap -1), as described under Notes / Follow-ups. The "Before" column was not measured again.

### Regression scan

`git diff 34cd54b..79cce09`:

| File                                     | Change | Note                                                                                                                                                |
| ---------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/components/SyncIndicator.vue:80      | OK     | `hidesLabel` and `visibleTime` are plain functions, evaluated on every redraw. The MINOR of the earlier pass (cached time after midnight) is fixed. |
| src/components/SyncIndicator.spec.ts:267 | OK     | The one midnight spec is replaced by two (`pending`, `synced`) that assert the exact text; stricter than before.                                    |
| AGENTS.md, CHANGELOG.md                  | OK     | The width claim is narrowed to error and waiting states, which matches the measurement.                                                             |

### Required fixes before PR

None.

### Verifier pass 1 (superseded — commit 34cd54b)

Verified: 2026-12-30 by bug-fix-verifier
Reviewed against commit: 34cd54b
Score: 9 / 10
Outcome of that pass: PASS

#### Reproduction

**Failing test (3a):** `src/components/SyncIndicator.spec.ts` ran with `npx vitest run src/components/SyncIndicator.spec.ts src/components/ListDetailView src/components/TodoListDetailView`. Result: **PASS**.

```
 Test Files  3 passed (3)
      Tests  39 passed (39)
```

With the `SyncIndicator.vue` of `origin/feat/lst-0074-open-task-count` in a copy outside the worktree: 7 failed, 11 passed (the six `error`/`pending` cases and "over middernacht"), for example `expected 'Fout bij synchroniseren14:05' to be 'Fout bij synchroniseren'`.

**Width measurement at 360 px (headless Chromium, re-run on HEAD):** 288 rows, 0 page errors. All `error` and `pending` rows are ok: pill 157 px for `error` (gap 10 / 17 on the start page, 75 / 70 on task list and list), 83 px or 107 to 123 px for `pending`, page width 360, no wrapping button. One row is flagged: the unchanged green pill with today's widest time on `Mijn taken` (gap -1), as described under Notes / Follow-ups. The "Before" column was not measured again.

#### Regression scan

| File                                          | Change | Note                                                                                                                                                                                                                                                           |
| --------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/components/SyncIndicator.vue:296          | OK     | `synced` shows the same text as before; tooltip and `aria-label` unchanged.                                                                                                                                                                                    |
| src/components/SyncIndicator.vue:296          | MINOR  | `visibleTime` is cached, so a waiting pill keeps yesterday's time (for example `23:50`) after midnight until the status or the last sync changes. Intended according to the Fix section (no wider pill); the tooltip holds the date from its last computation. |
| src/components/ListDetailView.vue:196         | OK     | Only `whitespace-nowrap` on the back button.                                                                                                                                                                                                                   |
| src/components/TodoListDetailView.vue:84      | OK     | Only `whitespace-nowrap` on the back button.                                                                                                                                                                                                                   |
| src/components/SyncIndicator.spec.ts:228      | OK     | Tests added only.                                                                                                                                                                                                                                              |
| AGENTS.md, CHANGELOG.md, docs/device-tests.md | OK     | Match the behaviour.                                                                                                                                                                                                                                           |

#### Required fixes before PR

None.

## Notes / Follow-ups

- The unchanged green pill `Gesynchroniseerd` with today's time is 152 to 168 px wide, depending on the digits. With the widest time measured (`00:00`) it reaches 1 px into the box of the section button on `Mijn taken`, for 1.5 s; that edge of the button is empty space beside the arrow. The digit width is LST-0083.
