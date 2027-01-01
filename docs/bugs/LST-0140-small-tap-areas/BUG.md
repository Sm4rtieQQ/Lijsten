# LST-0140: Three tap areas are still smaller than 44 px

**Date:** 2027-01-01
**Issue:** LST-0140 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

At 360 px wide, three areas cannot be tapped over 44x44 px (AGENTS.md §9): the folded sync pill on the overviews, the drag handle on an overview card, and the text of an item in a list with its edit field. All three were already so before LST-0137.

## Reproduction Steps

**Diagnosis (3b):** open the built app in Chromium at 360 px wide with a default font size of 12, 16 and 20, and measure from the middle of each element how far a tap still lands on it (`elementFromPoint`). The measurement reads up to 0.5 px high.

| Area                                          | 12        | 16        | 20        |
| --------------------------------------------- | --------- | --------- | --------- |
| Folded pill on both overviews                 | 36.5 high | 36.5 high | 41.8 high |
| Drag handle on a card                         | 42.5 wide | 42.5 wide | 42.5 wide |
| Text of an item (one line) and its edit field | 36.5 high | 36.5 high | 36.5 high |

Regression tests: `src/styles/tokens.spec.ts`, `src/components/ItemRow.spec.ts` and `src/components/ui/UiIconButton.spec.ts`. They guard the classes; sizes only show in a browser.
Run with: `npx --no-install vitest run src/styles/tokens.spec.ts src/components/ItemRow.spec.ts src/components/ui/UiIconButton.spec.ts --maxWorkers=1`

## Root Cause

1. **Pill:** its own area is 44 px high, but the account button above it takes the top. The invisible area of that button (`outline` in `UiIconButton.vue`) reaches 3 px below its visible edge, and lies on top because the button is positioned and the pill is not. Between that area and the first card only about 43 px is left at font size 12.
2. **Drag handle:** in `OverviewCard.vue` the area is 22 px plus 9 on the right and 11 on the left, which is 42. The right side stops at the title on purpose.
3. **Item text and edit field:** in `ItemRow.vue` these never had a larger tap area, like the name of a task before LST-0139.

## Chosen Approach

Only the invisible areas change, with tokens and steps of the spacing scale; approved by the commander.

## Fix

- **Pill:** the area of the `outline` button (the account button and the two day arrows) stays 44x44, but ends at the visible bottom edge instead of 3 px below it, and has `z-1`. In `SyncIndicator.vue` a second invisible area of 44 px sits a little lower than the pill. It is positioned against the root, because the pill itself has `overflow-hidden`.
- **Drag handle:** `after:w-touch` instead of a left offset, so the area grows 2 px to the left. The side of the title stays the same.
- **Item text:** the pattern of the name of a task (LST-0139), with the tick box on top.
- **Edit field:** `min-h-touch`, with a negative margin that keeps the row the same height.
- **`Verwijder afgevinkte items`** has `z-1`: the first row now forms its own layer and would otherwise cover the bottom of that button's area.

Measured after the fix on the built app at 360 px wide:

| Area                                          | 12        | 16        | 20           |
| --------------------------------------------- | --------- | --------- | ------------ |
| Folded pill on both overviews                 | 44.0 high | 45.5 high | 47.0 high    |
| Drag handle on a card                         | 44.5 wide | 44.5 wide | 44.5 wide    |
| Text of an item (one line) and its edit field | 44.5 high | 44.5 high | 44.5 high    |
| Account button, day arrows, tick box          | 44.5      | 44.5      | 44.5 or more |
| `Verwijder afgevinkte items`                  | 44.5 high | 44.5 high | 44.5 high    |

Screenshots before and after are identical at all three font sizes, also while an item is being edited, and at 900 px wide with font size 16. Rows do not move when an edit starts or ends. Real clicks on the borders reach the right button, and dragging a card from the new strip works.

## Verification

## Notes / Follow-ups

- Existing, not changed here: with font size 12 the opened account menu lies over the bottom edge of the account button, so a tap there does not close the menu. The menu starts at `top-12`, which is in rem.
- The unfolded pill is at least 44 px high over its left part and middle. Its right end, under the account button, is 39.5 px high at font size 12 and 16 (36.5 before).
