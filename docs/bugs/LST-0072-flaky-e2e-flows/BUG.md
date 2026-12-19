# LST-0072: Android e2e §4 Notch ingelogd and §6 Weergave flows are flaky

**Date:** 2026-12-19
**Issue:** [LST-0072](https://tinkerberg.kendo.dev) (Kendo, project LST)
**Status:** Fixing

## Problem

Run 50345819415 (attempt 1, branch chore/lst-0058-sync-hardening) failed three Maestro flows: §4 Notch ingelogd (landscape run) and both §6 follow-up flows (`theme-dark-view`, `theme-dark-reset`). A re-run of the job passed with no code change. The suggested cause in the issue (a race in `common/to-lists.yaml`) does not match the evidence; there are two separate causes, and the §6 failures do not follow from the §4 one.

## Reproduction Steps

**Diagnosis evidence (3b/3c, from the failed run's artifacts):**

- §4 (landscape): `commands.json` of `layout-logged-in-2` shows `to-lists` SKIPPED correctly (the app was already on Lijstjes), the list opened, `Regel 1`/`Regel 25` screenshots were taken, and the failing step is the last one: `tapOn "Alle lijstjes"` completed, then `extendedWaitUntil visible "Mijn lijstjes"` (10 s) FAILED.
- The screen hierarchy at that moment (`step-023-assertCondition-Mijn_lijstjes.json`) shows the overview with the cards at y=102 and the sync pill clipped to 2 px at y=63. In the passing run (attempt 2, `notch-ingelogd-liggend-03-overzicht.png`) the heading "Mijn lijstjes" fills y=63..300 and the cards start at y=350. So the overview was rendered scrolled ~250 px down, with its heading off-screen (not in the UI tree).
- §6: `commands.json` of `theme-dark-view` shows every step passed up to the final `tapOn "Account en acties"` after the cold start (`launchApp stopApp: true`). The hierarchy (`step-014`) shows an **open takenlijst** (title field `E2E 9415 taken`, back row `Mijn taken`), not the overview, so there is no "Account en acties" button. `theme-dark-reset` then starts from the same state (`Mijn taken` matches its first wait, `Systeem` is not visible, tapOn "Account en acties" fails).

Reproduces only by chance in CI (landscape §4; cold start timing in §6). Proof of the fix: several full `android-e2e.yml` runs on this branch, listed in the PR.

## Root Cause

**§4.** The app never resets the window scroll position when the page changes (no `scrollTo` anywhere in `src/`, `App.vue` swaps the views in the same document). The long list (25 items) is scrolled down by the flow; `scrollUntilVisible: "Alle lijstjes"` stops as soon as the back link is visible, which leaves the list at a scroll offset of roughly 380 px (title above the viewport) that depends on how far the last fling carried. After the tap the overview inherits that offset. In portrait the overview is short, so the browser clamps the offset to 0 and the heading is visible. In landscape the overview (3 cards in 2 columns) is taller than the viewport, so the offset survives, the heading `Mijn lijstjes` is scrolled out and the wait times out. Whether it passes depends on the fling distance, hence flaky. (Not the `to-lists.yaml` conditional: it was skipped for the right reason.)

**§6.** The app remembers the last visited page in `localStorage` (`lijstjes:view:<userId>`, AGENTS.md §8.13). `theme-dark-view` opens a takenlijst, goes back to the overview and then force-stops the app (`launchApp: stopApp: true`) about 2 s later. The WebView writes `localStorage` to disk with a delay (Chromium commits after ~5 s), so the "back to the overview" write is lost to the force-stop while the earlier "takenlijst open" write is not; the cold start restores the takenlijst. This is a test-side assumption (a force-stop right after a navigation keeps that navigation), not an app defect; `navigation-resume.yaml` already waits long enough.

## Chosen Approach

Approved by the commander (2026-12-19). §4: fix the root cause in the app, scroll to top when the page or section changes (filed as LST-0073). §6: wait for the localStorage flush before the force-stop (`.maestro` only; Maestro has nothing observable for a WebView flush, so a sleep with a comment citing AGENTS.md §8.13).

## Fix

- `src/App.vue`: a `watch([activeListId, activeTodoListId, activeSection])` (flush post) calls `window.scrollTo(0, 0)`. In-page updates do not change those three values, so they do not scroll. Vitest in `src/App.spec.ts` (fails without the fix); `scrollTo` is stubbed in both App specs because jsdom does not implement it. AGENTS.md §8.13 documents it.
- `.maestro/theme-dark-view.yaml`: a 7 s wait (`common/wait.yaml`) before `launchApp: stopApp: true`.
- No flow text, aria-label or data-testid changed.

## Verification

_To fill._

## Notes / Follow-ups

- Also fixed here and filed as LST-0073: the app bug behind §4.
- `.maestro/layout-logged-in.yaml` step 04 (pull-to-refresh swipe) assumes the overview is at `scrollY === 0` (AGENTS.md §8.14); the stale offset would also silently disable that pull.
