# LST-0150: days and numbers overlap in the calendar with large text

**Date:** 2027-01-01
**Issue:** LST-0150 (Kendo tinkerberg, Lijsten)
**Status:** Fixed

## Problem

With a large text size on Android, the number of open tasks below a day lies over the day one week later. `1 jan` sticks out of its cell on both sides.

## Reproduction Steps

1. Set the text size of Android to its largest step (2.0), on a screen 360 px wide.
2. Open a task list with tasks on several days, and choose `Overzicht`.

jsdom has no layout, so a unit test cannot show the defect itself. The specs guard the tokens and the classes.

## Root Cause

A cell was always 44 px high, with a line of 14 px for the number of tasks. Neither grows with the text. At text size 2.0 the two lines need about 62 px. A cell is 45 px wide, and `1 jan` needs more than that from about text size 1.25.

## Fix

The owner chose higher weeks and `1` instead of `1 jan`.

- `UiDayCell.vue`: a cell is at least 44 px high (`min-h-touch`), and the line for the number grows with the text (`--spacing-day-count`). Every day has that line, also an empty one, so all weeks are equally high.
- When `1 jan` does not fit, only `1` shows (`--container-day-month`, measured with the widest month, `1 dec`). The `aria-label` keeps the full date.

## Verification

Android emulator (WebView), before and after, with tasks loaded and while they are still loading:

| Text size | Height of a cell, 360 px wide | 320 px wide  | First of the month |
| --------- | ----------------------------- | ------------ | ------------------ |
| 1.0       | 44 px                         | 44 px        | `1 jan`            |
| 1.3       | 44 px                         | 44 px        | `1`                |
| 1.5       | 47 px                         | not measured | `1`                |
| 2.0       | 61.7 px (before: 44 px)       | 61.4 px      | `1`                |

- At 1.0 the pictures before and after are the same, pixel by pixel.
- At every size measured, no text sticks out of its cell or overlaps another one. Before, at 2.0, text stuck out by 9.6 px.
- The screen reader label stays `vrijdag 1 januari, 2 open taken`.
- `UiDayCell.spec.ts` and `tokens.spec.ts` fail on the old code.

## Notes

The calendar is 88 px higher at text size 2.0.
