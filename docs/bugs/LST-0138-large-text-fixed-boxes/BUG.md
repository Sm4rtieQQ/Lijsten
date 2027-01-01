# LST-0138: With larger Android text, some texts do not fit their box

**Date:** 2027-01-01
**Issue:** LST-0138 (Kendo tinkerberg, Lijsten)
**Status:** Waiting for a choice between the options

## Problem

Android can enlarge all text up to 2.0 times. In five places the text then no longer fits its box. At the normal text size (1.0) everything fits.

| Place                                                                     | Text                         | Wrong from | What the person sees                                                                                                                 |
| ------------------------------------------------------------------------- | ---------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Add field in a list (`ListDetailView.vue`)                                | `Wat wil je onthouden?`      | 1.5        | The hint is cut off without `…`: part of the `?` is missing at 1.5, at 2.0 it reads `Wat wil je ontho`                               |
| Add field for a task (`TaskAddRow.vue`)                                   | `Wat moet er gebeuren?`      | 1.5        | The same; at 2.0 it reads `Wat moet er geb`                                                                                          |
| Theme choice in the account menu (`UiSegmented.vue` in `AccountMenu.vue`) | `Licht`, `Donker`, `Systeem` | 1.3        | At 1.3 `Systeem` sticks 11 px out of its segment, at 1.5 two words touch, at 2.0 they overlap and `Systeem` runs 4 px off the screen |
| Empty page (`OverviewEmpty.vue`)                                          | `+` in the circle            | 1.5        | The `+` sits too low at 1.5 and hangs over the edge at 2.0                                                                           |
| Login card (`AuthCard.vue`)                                               | `✓` in the logo              | 1.5        | The `✓` reaches the edge at 1.5; at 2.0 it hangs out and the logo touches the name                                                   |

The other texts in these places wrap and stay readable.

## Reproduction Steps

Measured in the Android WebView of an emulator (Android 16), 360 px wide, at text sizes 1.0, 1.3, 1.5 and 2.0, with made-up data:

1. Set the text size: `adb shell settings put system font_scale 2.0`.
2. Open a list, the add field on Mijn taken, the account menu, an account without lists, and the login page.

jsdom has no layout and a desktop browser does not apply Android's text size, so a unit test cannot show this defect.

## Root Cause

Android's WebView multiplies every font size, also sizes in `px` and `rem`. Boxes with a fixed size do not grow with it:

- The add fields have a fixed width for the text (236 and 238 px). The hints need 213.6 and 227 px at 1.3, and do not fit from 1.5. The fixed height (58 and 52 px) is not what cuts them off.
- The menu is 232 px wide and gives each of the three words an equal third.
- The circle (46 px) and the logo (48 px) are fixed squares around a character.

A box that has to grow along needs a size in `ch`. Sizes in `em` and `rem` stay the same in the WebView; this was measured.
