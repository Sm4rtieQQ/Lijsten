# LST-0149: the sync pill is under 44 px to tap with a very small browser font

**Date:** 2027-01-01
**Issue:** LST-0149 (Kendo tinkerberg, Lijsten)
**Status:** Fixed

## Problem

With a browser font size of 9 px, the sync pill on the overview is less than 44 px high to tap. Folded, only 33.5 px is left in the middle. A tap just below the pill opens the first card or hits its delete button. At the normal font size the pill is fine.

## Reproduction Steps

1. Set the font size of a desktop browser to 9 px, in a window 360 px wide.
2. Open the overview with at least one list.
3. Tap the pill column by column (`elementFromPoint`) and count the height that reaches it.

jsdom has no layout, so a unit test cannot show the defect itself. The specs guard the token and the classes.

## Root Cause

A browser font size changes `rem`, not `px`. Three things then move towards each other:

| What                                                 | At 16 px | At 9 px  |
| ---------------------------------------------------- | -------- | -------- |
| The second tap area of the pill drops (`mt-1.5`)     | 6 px     | 3.4 px   |
| Top of the first card (`mb-9` above it)              | 125.3 px | 109.6 px |
| Top of the tap area of the delete button on the card | 132.3 px | 104.3 px |

- The account button is 38 px and does not shrink. With a smaller drop, the second tap area starts under that button, which wins.
- The first card comes later in the page, so it lies over the lower part of the area.
- The delete button is in `rem`, its tap area is at least 44 px and was centred. With a small font it stuck out above the card, over the pill.

## Fix

- `tokens.css`: `--spacing-touch-drop`, at least 4.5 px. From 12 px up it is the same as `mt-1.5`.
- `SyncIndicator.vue`: the second tap area uses that token.
- `tokens.css`: `--spacing-header-gap`, the space below the header of both overviews, at least 26 px. The tap area of the pill ends at 25 px, and the browser rounds the edge of a card to whole pixels, so 1 px is added. The first card (or the empty box) starts below the tap area. From a font size of 11.6 px up it is the same as `mb-9`.
- `UiIconButton.vue`: the tap area of `ghost-round` (only the delete button on a card) starts at the top of the button, and sticks out below it only.

## Verification

Chromium, `development` against this branch, on both overviews, with the pill folded and unfolded. At 360 px wide with font sizes 9, 10, 11, 12, 16 and 24 px, with cards and empty. At 320 and 900 px wide with 9 px, with cards:

- No point of a card, the empty box or another button goes to the pill, at any size.
- At 9 px and 360 px wide, the folded pill is 44 px high or more over 45 px of its width (before: 11 px).
- From 12 px up, the pictures (pill folded) are the same, pixel by pixel. So are a list and the calendar, at 9 and 16 px.
- At 9 px the cards start 5.75 px lower, at 11 px 1.25 px.
- `tokens.spec.ts` and `UiIconButton.spec.ts` fail on the old code.

## Notes

- The tap area of the delete button lies lower: 1 px at the normal font size, 6.5 px at 12 px. What you see does not move.
