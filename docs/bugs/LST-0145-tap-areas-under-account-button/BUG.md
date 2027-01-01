# LST-0145 and LST-0144: Tap areas around the account button

**Date:** 2027-01-01
**Issue:** LST-0145 and LST-0144 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

Both were found while fixing LST-0140, and both existed before it.

- **LST-0145:** on the overviews, the right end of the unfolded sync pill cannot be tapped over 44 px (AGENTS.md §9).
- **LST-0144:** with a small font size in the browser, the open account menu covers the bottom edge of the account button. A tap there does not close the menu.

## Reproduction Steps

**Diagnosis (3b):** open the built app in Chromium at 360 px wide with a default font size of 12, 16 and 20.

- **LST-0145:** unfold the pill and measure per column of the visible pill how high a tap still lands on it (`elementFromPoint`).
- **LST-0144:** open the menu and tap 1 px above the bottom edge of the account button, at font size 12.

Regression tests: `src/styles/tokens.spec.ts` and `src/components/ui/UiIconButton.spec.ts`. They guard the classes; sizes only show in a browser.
Run with: `npx --no-install vitest run src/styles/tokens.spec.ts src/components/ui/UiIconButton.spec.ts --maxWorkers=1`

## Root Cause

- **LST-0145:** the account button lies over the top of the pill's tap area. The second area from LST-0140 (`SyncIndicator.vue`) makes up for that, but it had no horizontal position, so it started where the pill starts. Folded, that is under the button; unfolded, it is the left end, where it is not needed.
- **LST-0144:** the menu starts at `top-12` (`AccountMenu.vue`), which is in rem: 36 px at font size 12. The button is always 38 px high, so the menu covers its last 2 px.

## Chosen Approach

Only the invisible areas change, with steps of the spacing scale and an existing layer; approved by the commander. The 2 px that the menu visibly covers stay: moving the menu would look different.

## Fix

- **LST-0145:** while the pill is unfolded, the second area lies against its visible right end (`after:right-0`) and is as wide as the tap area of the account button (`after:w-touch`, 44 px). Folded, nothing changes.
- **LST-0144:** while `aria-expanded="true"`, the `outline` button in `UiIconButton.vue` has no layer of its own, and its invisible area lies above the menu (`z-10`). The button itself stays under the menu, so nothing looks different. The two day arrows use the same variant but never have `aria-expanded`.

Measured on the built app, before and after the fix (the measurement reads up to 0.5 px high):

| Area                                                      | 12             | 16            | 20            |
| --------------------------------------------------------- | -------------- | ------------- | ------------- |
| Right end of the unfolded pill, 360 px wide               | 38.5 -> 44.25  | 38.5 -> 45.75 | 41.5 -> 47.25 |
| Folded pill, 360 px wide                                  | 44.25 (same)   | 45.75 (same)  | 47.25 (same)  |
| Account button                                            | 44.75 (same)   | 44.75 (same)  | 44.75 (same)  |
| Menu after a tap 1 px above the bottom edge of its button | open -> closed | closed (same) | closed (same) |

At 900 px wide and font size 16 the right end goes from about 42 to 49.75. Screenshots before and after are identical in all cases, folded, unfolded, red and with the menu open, on both overviews. The page does not get wider or higher. At 360 px wide the pill takes only empty header space, and the lifted area takes only the edge of the menu, no menu item. At font size 9, 24 and 32 the page also stays 360 px wide on the overviews and the detail pages, and the pill takes no tap from another button. At 32 the unfolded pill used to make the overviews about 380 px wide; that is gone too. An open dialog still lies above both areas.

## Verification

**Verified:** 2027-01-01 by bug-fix-verifier
**Reviewed against commit:** b045447
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Diagnosis evidence (3b):** the fix sits where the root cause points (`SyncIndicator.vue`, the second tap area, and the `outline` variant in `UiIconButton.vue`). Ran the two named specs with `--maxWorkers=1`: **PASS**, 2 files and 86 tests.

A headless browser measurement on the built app at 360 px wide, strictly inside the visible pill, compared this commit with the base placement of the second area (emulated with CSS on the same build):

- Right end of the unfolded pill (error state) at font size 12, 16 and 20: 38.5 -> 44.25, 45.75 and 47.25 px.
- A tap 1 px above the bottom edge of the account button at font size 12, with the menu open: stays open on the base placement, closes now.
- The 38.5 px that a sample just outside the visible right edge still reads is not part of the visible pill; it reads the same on the base placement.
- At font size 32 the page is 360 px wide with the pill unfolded; the base placement made it wider.
- Folded screenshots and tap maps, and all screenshots at 12, 16 and 20, are identical to those from before the fix.

### Regression scan

| File                                     | Change | Note                                                                        |
| ---------------------------------------- | ------ | --------------------------------------------------------------------------- |
| `src/components/SyncIndicator.vue`       | OK     | Only the unfolded second area moves; folded classes are those of the base.  |
| `src/components/ui/UiIconButton.vue`     | OK     | Applies to `aria-expanded="true"` only; the lifted area takes no menu item. |
| `src/styles/tokens.spec.ts`              | OK     | Test added, none removed. It guards the classes, not the sizes.             |
| `src/components/ui/UiIconButton.spec.ts` | OK     | Test added, none removed.                                                   |
| `AGENTS.md`, `CHANGELOG.md`              | OK     | Match the change.                                                           |

### Required fixes before PR

None. Two optional wording notes on the text above:

- Known limit at font size 9: "41 px at most" is the upper value; columns of the pill go down to 33.5 px, the same as before.
- The old overview width at font size 32 read 380 px in this check, against 379 px under Fix.

## Notes / Follow-ups

- The first version used steps in rem (`-right-3.5` and `w-20`). The branch review found that the area then sticks out of the screen with a large font: the page became 3 px wider at 24 and 10 px at 32. `right-0` and `touch` do not depend on the font size.
- Known limit: the outermost 2 to 3 px on the left of the unfolded pill stay 42.5 to 43.75 px high at font size 12 and 16, because of the round corner.
- Known limit: at font size 9 ("very small" in Chrome) the pill under the account button is still lower than 44 px, folded and unfolded: 33.5 to 41 px. It was so before, because the distance below the button shrinks with the font.
