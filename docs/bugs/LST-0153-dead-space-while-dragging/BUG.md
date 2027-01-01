# LST-0153: Dead space between rows while dragging (with LST-0152: the handle is too narrow)

**Date:** 2027-01-01
**Issue:** LST-0153 and LST-0152 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

Letting go of a list item or an overview card between two others does nothing: the orange line is gone there. A task let go between two tasks goes to the end of its block instead. The line also jumps while the finger moves from row to row (LST-0153).

The drag handle of a list item and a task can only be grabbed over a width of 26 px, where the app keeps 44 px for everything you tap (LST-0152).

## Reproduction Steps

**Failing tests (3a):** `src/composables/useDragMove.spec.ts::targetAtPointInDocument tussen en naast de rijen (LST-0153)`, `src/components/TasksSection.drag.spec.ts::… (LST-0153, d46)` and `src/styles/tokens.spec.ts::het handvat van een item en een taak is tot de schermrand te raken (LST-0152)`. On the old code five of the six new tests in these files fail; the one for an empty block passes, because that already worked.
Run with: `npx --no-install vitest run src/lib/rowInGap.spec.ts src/composables/useDragMove.spec.ts src/components/TasksSection.drag.spec.ts src/styles/tokens.spec.ts --maxWorkers=1`

Real drags in the built app (Chromium, 360 px wide, made-up data), before the fix:

| Place of the finger                        | What happened           |
| ------------------------------------------ | ----------------------- |
| Between two items (10 px) or cards (14 px) | no target, no line      |
| Between two tasks (8 px)                   | last place of the block |
| Between the two task blocks (36 px)        | no target               |
| In the page margin beside the rows         | no target at any height |

## Root Cause

`targetAtPointInDocument` (`src/composables/useDragMove.ts`) looked only at the element under the finger. The space between two rows is a margin and belongs to no row. For items and cards that gave no target at all. For tasks the gap belongs to the block (`data-drop-zone`), and a block without a row means "last place".

For LST-0152: `handleClasses` in `ItemRow.vue` and `TaskRow.vue` made the tap area only 5 px wider than the handle, on the left.

## Chosen Approach

Decided by the user (d45, d46): no dead space, also where that makes cancelling hard; above the first task is the first place of the block, also on the heading `Niet ingepland`; the handle can be grabbed up to the left edge of the screen. The commander worked out the ends from d45: above the first and below the last item or card is the first and last place, and the space between the two task blocks is the last place of the day.

## Fix

- **Between rows:** `rowInGap` (`src/lib/rowInGap.ts`, no DOM) picks the neighbour whose line belongs in that gap: dragging down the row above it, dragging up or from another block the row below it. So the line does not jump between a row and the gap next to it. It also works in the grid of cards on a wide screen.
- **Above the first and below the last row**, and beside the rows: `targetAtPointInDocument`. In the page margin only the height counts, because the handle now reaches into it.
- **Around the day block:** the 16 px under the day header and the 36 px between the blocks belong to the day, through two invisible strips (`dayGapClasses` in `TasksSection.vue`). They exist only during a drag, so they take no tap from the buttons next to them.
- **The handle:** one token, `--spacing-handle-edge` (26 px), in both rows.

The dragged row and the gaps beside it are its own place: letting go there changes nothing.

## Verification

Measured in the built app with made-up data, before and after:

- **Drops:** 90 real touch drops over the whole height of items, tasks and cards, at 16 and 32 px browser font: every row landed where the line showed.
- **Line:** sliding over the rows gives one unbroken series of places; the line no longer disappears or jumps in a gap, also at 4 px from the screen edge and in the grid of cards.
- **Still works:** the heading `Niet ingepland` (first place), the space under the day header (first place of the day), the arrow to the next day, the empty part of a block (last place), an empty day, scrolling at the screen edge. Escape and an interrupted touch cancel.
- **Handle at 360 px:** 21 to 46 px before, 0 to 46 px after. The check box keeps 47 to 91 px, also at 12 and 20 px browser font and on wider screens.
- **Swipe from the edge to go back** (Android emulator, gesture navigation), started on the handle at different speeds and angles: always goes back, and no row moves. In some swipes the drag starts at 4 px and Android cancels it, mostly at 5 to 9 px and once at 58 px, so the floating copy can show for a moment.
- **Look:** the screens at 360, 521 and 900 px look the same before and after.

**Verified:** 2027-01-01 by bug-fix-verifier
**Reviewed against commit:** aac1692
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** ran `npx --no-install vitest run src/lib/rowInGap.spec.ts src/composables/useDragMove.spec.ts src/components/TasksSection src/styles/tokens.spec.ts --maxWorkers=1`. Result: **PASS**.

```
 Test Files  5 passed (5)
      Tests  151 passed (151)
```

The tests were not run against the old code. The real drags above were not repeated (no browser); they are the developer's measurements. The diff matches the root cause for both issues.

### Regression scan

| File                                                           | Change | Note                                                                                                                                                                 |
| -------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/composables/useDragMove.ts, src/lib/rowInGap.ts            | OK     | Every release beside or outside the rows of items and cards now has a place, as decided (d45). All rows of a view share one container. No error handling changed.    |
| src/components/TasksSection.vue                                | OK     | The two strips exist only during a drag and are as high as the margins they fill.                                                                                    |
| src/components/ItemRow.vue, TaskRow.vue, src/styles/tokens.css | OK     | One token; only the tap area of the handle grows.                                                                                                                    |
| src/components/TasksSection.drag.spec.ts                       | OK     | One existing test now drops on the add field instead of the heading, because the heading is now the first place (d46). The old assertion for the last place is kept. |
| AGENTS.md, CHANGELOG.md                                        | OK     | Describe the new behaviour; the changelog lines are under the unreleased version.                                                                                    |

No debug logging left in the diff.

### Required fixes before PR

None. (A note on the test count is corrected above.)

## Notes / Follow-ups

- With a browser font of 20 px the handle stays just under 44 px wide, because the page margin grows with the font and the handle does not. Known limit.
- Letting go on the day header itself, beside the arrows, or below the second block still does nothing for a task, as before.
