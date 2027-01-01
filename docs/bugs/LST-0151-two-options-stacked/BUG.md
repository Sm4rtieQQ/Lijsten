# LST-0151: `Overzicht` and `Per dag` stand below each other while they still fit

**Date:** 2027-01-01
**Issue:** LST-0151 (Kendo tinkerberg, Lijsten)
**Status:** Fixed

## Problem

On the page of a task list, `Overzicht` and `Per dag` stand below each other at Android text size 2.0, while there is room for both next to each other. The control is then 44 px higher than needed, and the calendar moves down by the same amount. Nothing is cut off.

## Reproduction Steps

Measured in the Android WebView of an emulator (Android 16), 360 and 320 px wide, with made-up data:

1. Set the text size: `adb shell settings put system font_scale 2.0`.
2. Open a task list with the calendar.

jsdom has no layout and a desktop browser does not apply Android's text size, so a unit test cannot show the defect itself. The specs guard the limit and the classes.

## Root Cause

`UiSegmented.vue` puts its options below each other under one limit, `--container-segments` (LST-0138). That limit is the room that three options need, measured with `Systeem` in the theme choice. The choice on the page of a task list has two options and needs less, but used the same limit.

| Width | Room for the control | Old limit at 2.0 | Needed for two options at 2.0 |
| ----- | -------------------- | ---------------- | ----------------------------- |
| 360   | 324 px               | 344 px           | 254 px                        |
| 320   | 284 px               | 344 px           | 254 px                        |

## Fix

- `tokens.css`: a second limit for two options, `--container-segments-two`: the border, the spaces, and twice the widest label (`Overzicht`, 6.76 `ch`).
- `UiSegmented.vue`: two options use the new limit, three options keep the old one with the same classes.

Two options still go below each other when they really do not fit, as the owner chose in LST-0138.

## Verification

Same emulator, before and after, both widths:

| Text size  | Width       | Before           | After                        |
| ---------- | ----------- | ---------------- | ---------------------------- |
| 1.0 to 1.5 | 360         | Side by side     | Same picture, pixel by pixel |
| 1.5        | 320         | Side by side     | Same picture, pixel by pixel |
| 2.0        | 360 and 320 | Below each other | Side by side, 44 px high     |

- At 2.0 `Overzicht` is 114.2 px wide in a button of 157 px (360) or 137.1 px (320).
- The theme choice with three options gives the same picture as before at every size and width measured.
- `tokens.spec.ts` checks that the limit is just enough for the measured text and that the labels are still the measured ones. `UiSegmented.spec.ts` checks which limit two and three options use. Both failed before the fix.

## Notes

- Measure the limit again when a label of a choice with two options changes: `tokens.spec.ts` fails then.
