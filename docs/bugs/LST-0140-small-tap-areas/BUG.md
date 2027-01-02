# LST-0140: Three tap areas are still smaller than 44 px

**Date:** 2027-01-01
**Issue:** LST-0140 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

At 360 px wide, three areas cannot be tapped over 44x44 px (AGENTS.md §9): the folded sync pill on the overviews, the drag handle on an overview card, and the text of an item in a list with its edit field. All three were already so before LST-0137.

## Reproduction Steps

**Diagnosis (3b):** open the built app in Chromium at 360 px wide with a default font size of 12, 16 and 20, and measure from the middle of each element how far a tap still lands on it (`elementFromPoint`). The measurement reads up to 0.5 px high.

| Area                                          | 12        | 16        | 20        |
| --------------------------------------------- | --------- | --------- | --------- |
| Folded pill on both overviews                 | 36.5 high | 36.5 high | 41.8 high |
| Drag handle on a card                         | 42.5 wide | 42.5 wide | 42.5 wide |
| Text of an item (one line) and its edit field | 36.5 high | 36.5 high | 36.5 high |

Regression tests: `src/styles/tokens.spec.ts` and `src/components/ui/UiIconButton.spec.ts`. They guard the classes; sizes only show in a browser.
Run with: `npx --no-install vitest run src/styles/tokens.spec.ts src/components/ui/UiIconButton.spec.ts --maxWorkers=1`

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
- **Edit field:** a transparent border of 13 px with an equal negative margin, the pattern of the sync pill. Both now use one token, `touch-edge`. The row keeps its height at any text size.
- **`Verwijder afgevinkte items`** has `z-1`: the first row now forms its own layer and would otherwise cover the bottom of that button's area.

Measured after the fix on the built app at 360 px wide:

| Area                                 | 12        | 16        | 20           |
| ------------------------------------ | --------- | --------- | ------------ |
| Folded pill on both overviews        | 44.0 high | 45.5 high | 47.0 high    |
| Drag handle on a card                | 44.5 wide | 44.5 wide | 44.5 wide    |
| Text of an item (one line)           | 44.5 high | 44.5 high | 44.5 high    |
| Edit field of an item                | 62 high   | 62 high   | 62 high      |
| Account button, day arrows, tick box | 44.5      | 44.5      | 44.5 or more |
| `Verwijder afgevinkte items`         | 44.5 high | 44.5 high | 44.5 high    |

Screenshots before and after are identical at all three font sizes, also while an item is being edited, and at 900 px wide with font size 16. Rows do not move when an edit starts or ends. That also holds with a minimum font size of 24 and 32 px, where the row itself is taller. Real clicks on the borders reach the right button, and dragging a card from the new strip works.

## Verification

**Verified:** 2027-01-01 by bug-fix-verifier
**Reviewed against commit:** 9e78c90
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Diagnosis evidence (3b):** the cited causes match the Fix locations (`UiIconButton.vue`, `SyncIndicator.vue`, `OverviewCard.vue`, `ItemRow.vue`). Regression tests `src/styles/tokens.spec.ts` and `src/components/ui/UiIconButton.spec.ts`, run with `npx --no-install vitest run <files> --maxWorkers=1`: **PASS** (2 files, 83 tests). `src/components/ItemRow.spec.ts` also still passes.

Browser measurement of the built app at 360 px wide, default font size 12 / 16 / 20, before against after (headless Chromium, fake local server):

- Folded pill on both overviews: 44.0 / 45.5 / 47.0 high.
- Drag handle on a card: 44.5 wide at all three.
- Item text (one line): 44.5 high at all three. Edit field: 62 high (36.5 before).
- Account button, day arrows, tick boxes and `Verwijder afgevinkte items`: at least 44.5.
- Screenshots are identical to those before the fix, also while editing, and the page size is unchanged. At 900 px wide with font size 16 the compared screenshots are identical too.
- Real clicks: the border of the account button opens the menu, the new strip of the handle drags the card, a tap beside it opens the card, taps on the edge of an item text tick it, and rows do not move when editing.

Rows while editing, with a minimum font size of 24 and 32 px (item text larger than 16 px): the height of the edited row stays the same, the edit field is 73 and 84 px high and does not take taps in another row, and the screenshots before and after are identical. For the fourth row the row positions differ between before and during the edit at these sizes, before the fix too, because the page scrolls to the field; its height does not change.

The classes are all the unit tests guard; the sizes themselves rest on the browser measurement.

### Regression scan

| File                               | Change | Note                                                                                                                                         |
| ---------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| src/components/ui/UiIconButton.vue | OK     | `outline` area goes from 46x46 to 44x44 and gets `z-1`; only the account button and the two day arrows use this variant.                     |
| src/components/SyncIndicator.vue   | OK     | Second area takes taps from header space and the strip under the account button only; no other control loses more than that.                 |
| src/components/OverviewCard.vue    | OK     | Handle area grows 2 px to the left.                                                                                                          |
| src/components/ItemRow.vue         | OK     | Tick box stays on top; row height unchanged while editing, also with large text.                                                             |
| src/components/ListDetailView.vue  | OK     | `z-1` on the clear button.                                                                                                                   |
| src specs                          | OK     | The item row class checks moved from `ItemRow.spec.ts` to `tokens.spec.ts`; the pill check now reads the whole class list. Nothing weakened. |
| AGENTS.md, CHANGELOG.md            | OK     | Text only.                                                                                                                                   |

### Required fixes before PR

None in the code. The two existing faults under Notes / Follow-ups (account menu over the button at size 12, right end of the unfolded pill 39.5 px high) are outside this fix; they need their own Kendo issue if they have none.

### Verifier pass 1 (superseded — commit 7a643aa)

Score 9, PASS. Superseded because the edit field got a different fix afterwards: the earlier one made the row shrink while editing when the item text is larger than 16 px, which pass 1 did not measure.

## Notes / Follow-ups

- Existing, not changed here: with font size 12 the opened account menu lies over the bottom edge of the account button, so a tap there does not close the menu. The menu starts at `top-12`, which is in rem.
- The unfolded pill is at least 44 px high over its left part and middle. Its right end, under the account button, is 39.5 px high at font size 12 and 16 (36.5 before).
