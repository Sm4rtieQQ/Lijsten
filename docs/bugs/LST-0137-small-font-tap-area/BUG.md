# LST-0137: Small buttons are too small to tap with a small browser font size

**Date:** 2027-01-01
**Issues:** LST-0137, LST-0139 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

With a font size below 16 in the browser settings, the tap area of the round delete button on a card is less than 44x44 px (AGENTS.md §9). The tick box, the choice in the account menu, the back and section buttons and the drag handles in the rows have the same fault.

## Reproduction Steps

**Diagnosis (3b):** open the built app in Chromium with a default font size of 12, and measure from the middle of each button how far a tap still lands on it (`elementFromPoint`).

| Button                                       | Font size 12 | Font size 16 |
| -------------------------------------------- | ------------ | ------------ |
| Delete on a card (`ghost-round`)             | 33x33        | 44x44        |
| Tick box (`UiCheck`)                         | 31x31        | 42x42        |
| `Licht`, `Donker`, `Systeem` (`UiSegmented`) | 33 high      | 44 high      |
| Back and section buttons (`text-muted`)      | 40 high      | 43 to 44     |
| Drag handle in a row                         | 37 high      | 49 high      |

Regression tests: the specs of the `Ui*` components, and `src/styles/tokens.spec.ts` for the two drag handles.

## Root Cause

The tap areas are in rem, which shrinks with the font size of the browser: `size-11` in `UiIconButton.vue`, and `after:-inset-…` steps of the spacing scale in `UiCheck.vue`, `UiSegmented.vue`, `UiButton.vue`, `ItemRow.vue` and `TaskRow.vue`. The same cause as LST-0125. The tick box is also too small at the normal font size, because `inset` counts from the inside of its border.

LST-0139 (the name of a task and `Uitloggen`, both 36 px high) has another cause: these buttons never had a larger tap area.

## Chosen Approach

Only the invisible tap area changes, so nothing looks different. Approved by the commander, with LST-0139 in the same PR.

## Fix

- `UiIconButton.vue` (`ghost-round`) and `UiCheck.vue`: a centred invisible area of `size-touch-grow`, at least 44 px. The visible button and its icon keep their size.
- `UiButton.vue` (`text-muted`), `UiSegmented.vue`, `ItemRow.vue` and `TaskRow.vue` (drag handle): the area in rem stays and gets a minimum, `after:my-auto after:min-h-touch`.
- LST-0139, `TaskRow.vue` (name) and `AccountMenu.vue` (`Uitloggen`): an invisible area of `h-touch`. The tick box lies above the name (`z-1`, inside the row by `isolate`), so its area stays whole.
- `tokens.css` and AGENTS.md §9: `--spacing-touch-grow` is no longer only for the sync pill.

Browser check: Chromium at 360 px wide, default font size 12, 16 and 20, four rows per list, one with a long name.

| Button                       | 12 before | 12 after | 16 before | 16 after |
| ---------------------------- | --------- | -------- | --------- | -------- |
| Delete on a card             | 33x33     | 44x44    | 44x44     | 44x44    |
| Tick box                     | 31x31     | 44x44    | 42x42     | 44x44    |
| `Licht`, `Donker`, `Systeem` | 33 high   | 44 high  | 44 high   | 44 high  |
| Back and section buttons     | 40 high   | 44 high  | 43 to 44  | 44 high  |
| `Terug naar vandaag`         | 37 high   | 44 high  | 40 high   | 44 high  |
| Drag handle in a row         | 37 high   | 44 high  | 49 high   | 49 high  |
| Name of a task, `Uitloggen`  | 36 high   | 44 high  | 36 high   | 44 high  |

- No tap inside a row reaches another row, and a tap between two rows goes to the nearest one.
- The three choices in the menu and the section button beside the sync pill take no taps from each other.
- Dragging by the handle and ticking 20 px above the middle of the tick box work with a finger.
- The pages are as wide and as high as before, at 320 and 360 px.
- The pictures are the same before and after, except for the clock times.

## Notes / Follow-ups

- The tick box area takes 4 px of width from the drag handle and the name beside it at font size 12, and 1 px at 16 and 20. The handle is then 23 px wide, was 27.
- The text of an item in a list is 36 px high. A tap on it does the same as the tick box beside it.
