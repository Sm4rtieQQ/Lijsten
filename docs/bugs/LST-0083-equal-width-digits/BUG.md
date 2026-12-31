# LST-0083: The digits of the sync time don't have equal width although the style asks for it

**Date:** 2026-12-31
**Issue:** LST-0083 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

The time in the sync pill has the class `tabular-nums` (digits of equal width), but its width still depends on the digits: `11:11` is 19 px wide and `00:00` 35 px. The style does nothing.

## Reproduction Steps

**Diagnosis (3b):** `src/components/SyncIndicator.vue:187` asks for a font feature that the font file does not have.

1. List the GSUB features in `src/assets/fonts/dm-sans-latin.woff2` (the subset that holds the digits): `calt ccmp dnom frac liga locl numr`. There is no `tnum`, the feature `tabular-nums` switches on.
2. Build the app against a local fake server, open it at 360 px and compare the time with and without `tabular-nums`: every width and every pixel is the same.

## Root Cause

The digits are drawn by the self-hosted DM Sans (`src/styles/fonts.css:20`, `src/assets/fonts/dm-sans-latin.woff2`, version 4.004); Chromium reports it as the only font used for the time. That file has proportional digits and no `tnum` feature, so `font-variant-numeric: tabular-nums` (`src/components/SyncIndicator.vue:187`, before the fix) has nothing to switch on. A browser does not make up equal widths itself. The Android app bundles the same build and the same font file, and nothing in `android/app/src` sets another font, so the same holds there (derived from the files, not measured on a device).

## Chosen Approach

Remove `tabular-nums` (approved by the commander, 2026-12-31). Digits of equal width are not worth a wider pill or another font file. Don't add the class again while the app uses this font file.

| Way to equal digits                | Pill with today's time | Why not                                                                             |
| ---------------------------------- | ---------------------- | ----------------------------------------------------------------------------------- |
| Each digit in a box, widest digit  | always 168 px          | `11:11` grows by 16 px, and every time reaches 1 px into the button on `Mijn taken` |
| Each digit in a box, average digit | always about 164 px    | narrow times still grow, and the space between the digits changes                   |
| A font file that has `tnum`        | not measured           | a new file in the repo, and a visible choice for the user                           |

## Fix

- `SyncIndicator.vue`: `tabular-nums` removed from the time. In the same line the loose value `max-w-[120px]` became `max-w-sync-time`.
- `tokens.css`: the new token `--spacing-sync-time: 120px` (approved by the commander, 2026-12-31). It is in px because the text is always 12 px, so its room must not shrink with the font size of the browser. The scale step `max-w-30` was tried first and dropped: it is 7.5rem, and with a browser font size of 14, 12 or 9 px it cut 8, 23 or 45 px off the widest date.
- AGENTS.md §7.4: a note that DM Sans in the app has no digits of equal width, and the name of the token.

Nothing visible changes. Compared before and after in headless Chromium at 360 px, on both start pages, light and dark:

- The width of the pill and of the time is the same for all 1440 times and for 2920 dates with a time (every day of 2026 and 2027, four times a day).
- Folding and unfolding give the same widths at the start, at 75, 150, 225 and 299 ms, and at the end. With the widest date (`04/04/2026, 00:00`) the pill goes from 136 to 16 px, with the widest time (`00:00`) from 168 to 16 px.
- With a browser font size of 9, 12, 14, 15, 16, 20 and 24 px (light, one start page) the widest date is 113 px and whole, and folding gives the same widths.
- The screenshots with the widest time are identical.

## Verification

## Notes / Follow-ups

- The 1 px case of LST-0076 stays: with `00:00` the green pill reaches 1 px into the box of the section button on `Mijn taken`, for the 1.5 s before it folds. That edge is empty space.
- The system font size of Android was not measured.
- Measured in headless Chromium at 360 px. Per digit, 0 to 9: 8, 4, 7, 7, 8, 7, 8, 6, 8, 8 px. Pill with today's time: 152 px (`11:11`) to 168 px (`00:00`), gap to the section button 15 to -1 px on `Mijn taken` and 22 to 6 px on `Mijn lijstjes`. Time with a date: 78 to 113 px, pill at most 136 px. Light and dark are the same.
- `origin/feat/lst-0088-calendar-switch` has the same style without effect in `src/components/ui/UiDayCell.vue:71` (one centred count). It is removed there under LST-0091.
