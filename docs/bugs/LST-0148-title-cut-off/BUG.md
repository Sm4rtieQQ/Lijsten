# LST-0148: the title of the overview is cut off with large text

**Date:** 2027-01-01
**Issue:** LST-0148 (Kendo tinkerberg, Lijsten)
**Status:** Fixed

## Problem

With a large text size on Android, the title of the overview does not fit next to the menu button. It reads `Mijn l…` instead of `Mijn lijstjes`, and `Mijn t…` instead of `Mijn taken`.

## Reproduction Steps

1. Set the text size of Android to its largest step (2.0), on a screen 360 px wide.
2. Open the overview of lists.

jsdom has no layout, so a unit test cannot show the defect itself. The spec guards the class that caused it.

## Root Cause

The `h1` in `HomeView.vue` was kept on one line (`whitespace-nowrap`, `text-ellipsis`). Next to the menu button there is 270 px on a screen 360 px wide. At text size 2.0, `Mijn lijstjes` needs 368 px and `Mijn taken` 339 px.

## Fix

The title may break: `Mijn` and `lijstjes` stand below each other, in the same large letters. The owner chose this over smaller letters or a shorter title.

## Verification

Android emulator (WebView), before and after, on both overviews:

| Text size | 360 px wide                           | 320 px wide                           |
| --------- | ------------------------------------- | ------------------------------------- |
| 1.0       | one line, as before                   | one line, as before                   |
| 1.3       | one line                              | `Mijn lijstjes` two, `Mijn taken` one |
| 1.5       | `Mijn lijstjes` two, `Mijn taken` one | not measured                          |
| 2.0       | two lines, whole                      | two lines, whole                      |

- The page never becomes wider than the screen, and the title never reaches the menu button.
- `tokens.spec.ts` fails on the old code.

## Notes

On two lines the header is 81 px higher at text size 2.0.
