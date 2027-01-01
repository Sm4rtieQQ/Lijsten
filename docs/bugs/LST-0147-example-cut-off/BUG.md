# LST-0147: the example for the name of a new list is cut off with large text

**Date:** 2027-01-01
**Issue:** LST-0147 (Kendo tinkerberg, Lijsten)
**Status:** Fixed

## Problem

With a large text size on Android, the grey example in the dialog for a new list is cut off: `Bijvoorbeeld: Boo`. The dialog for a new task list has the same problem with `Bijvoorbeeld: Werk`.

## Reproduction Steps

1. Set the text size of Android to its largest step (2.0), on a screen 360 px wide.
2. Open the overview of lists and tap `Nieuw lijstje`.

jsdom has no layout, so a unit test cannot show the defect itself. The specs guard the limits, the classes and both examples.

## Root Cause

The field is 258 px wide on a screen of 360 px, and does not grow with the text. `Bijvoorbeeld: Boodschappen` needs 212 px at text size 1.0, and 423 px at 2.0.

## Fix

- `NameInput.vue`: the field of both dialogs. When the long example does not fit, it shows `Bijv. Feest` or `Bijv. Werk`, which the owner chose. It works like `AddInput.vue`: CSS cannot change a `placeholder`, so the long one becomes transparent and a short one, hidden from screen readers, lies over it.
- `tokens.css`: `--container-hint-list` and `--container-hint-todo-list`, in `ch`, so the limit grows with the text.

Where the long example fits, it stays.

## Verification

Android emulator (WebView), before and after:

| Text size | 360 px wide                    | 320 px wide                    |
| --------- | ------------------------------ | ------------------------------ |
| 1.0       | both long, as before           | both long, as before           |
| 1.3       | new list short, task list long | new list short, task list long |
| 1.5       | both short                     | not measured                   |
| 2.0       | both short, whole              | both short, whole              |

- The short example stands at the same height as the long one, and is at most 146 px wide.
- The field still has the focus when the dialog opens.
- `tokens.spec.ts` fails on the old code.

## Notes

In a desktop browser with a font size of 24 px, the long example was 2 px too wide in a window of 360 px. There the short one shows now as well.
