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

**Verified:** 2026-12-19 by bug-fix-verifier
**Reviewed against commit:** 36a6868
**Score:** 8 / 10
**Verdict:** PASS (requires CI confirmation of the e2e flows)

### Reproduction

**Diagnosis evidence (3b/3c):**

- §4 (app, locally verifiable): the evidence (overview inherits the list's scroll offset, no `scrollTo` anywhere in `src/`) matches the Fix location `src/App.vue:103-114`: a `watch([activeListId, activeTodoListId, activeSection])` with `flush: "post"` calls `window.scrollTo(0, 0)`. Grep confirms that is the only `scrollTo` in non-spec code. Ran `npx vitest run src/App.spec.ts src/App.signout.spec.ts`. Result: **PASS** (2 files, 19 tests). The new describe "een andere pagina begint bovenaan (LST-0073)" asserts `scrollTo(0, 0)` is called once on opening a list, again on closing it, on opening a takenlijst and on a section change, and not at all when the values stay the same. It exercises the fix site directly (without the watch there are zero calls, so the first two tests would fail). I did not run it against the unfixed code (shipping code must not be edited); that part is by reasoning.
- §6 (test-side): the Fix (`.maestro/theme-dark-view.yaml:20-27`) adds a 7 s `common/wait.yaml` (an optional wait for text that never appears, which exists and takes `MS`) before `launchApp: stopApp: true`. It targets the step the evidence pointed at.

**E2E flows: VERIFIED ONLY BY REASONING.** The Maestro flows cannot run locally; they run only in GitHub Actions (`android-e2e.yml`, workflow_dispatch). No CI run on this branch exists yet, so nothing proves that §4 landscape and the §6 flows are stable. The PR must list 3+ green full runs; until then these are unconfirmed.

Reasoning for the e2e part:

- §4: after the fix, tapping "Alle lijstjes" sets `activeListId` to null, which triggers `scrollTo(0, 0)` after the DOM update. The overview then starts at the top and the heading "Mijn lijstjes" is visible, in landscape too. Consistent with the diagnosed mechanism.
- §6: the previous navigation write happened about 2 s before the force-stop and the Chromium flush takes about 5 s, so the 7 s wait leaves about 2 s of margin after the flush (about 9 s total). The margin is not large. The flush time is an assumption taken from the diagnosis, not measured.

### Regression scan

| File | Change | Note |
|------|--------|------|
| src/App.vue:103-114 | OK | Narrow watch on three refs, post flush; in-page updates do not change them. Side effect: restoring the last page on cold start/sign-in also scrolls to top (harmless, the document is at 0 then). |
| src/App.spec.ts | OK | Adds `activeSection` to the mock, `scrollTo` stub, 3 new tests. No existing test weakened. |
| src/App.signout.spec.ts | OK | `scrollTo` stub plus `vi.restoreAllMocks()` in afterEach. Does not weaken assertions. |
| .maestro/theme-dark-view.yaml | MINOR | Fixed 7 s sleep is a timing assumption (about 2 s margin over the ~5 s flush); adds 7 s to the flow. Acceptable, documented in a comment. |
| AGENTS.md:440 | OK | Documents the new rule in §8.13. |

No exception swallowing, no deleted tests, no `[DEBUG-` instrumentation, no flow text/aria-label/testid change.

### Required fixes before PR

1. Run `android-e2e.yml` (workflow_dispatch) on this branch 3+ times, all green including §4 Notch ingelogd (landscape) and both §6 flows, and put the run ids in the PR. Until then the e2e part is unverified.
2. Optional: if a §6 flow still fails in CI, raise the 7 s wait; the flush delay is an assumption.

## Notes / Follow-ups

- Also fixed here and filed as LST-0073: the app bug behind §4.
- `.maestro/layout-logged-in.yaml` step 04 (pull-to-refresh swipe) assumes the overview is at `scrollY === 0` (AGENTS.md §8.14); the stale offset would also silently disable that pull.
