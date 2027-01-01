# LST-0138: With larger Android text, some texts do not fit their box

**Date:** 2027-01-01
**Issue:** LST-0138, with LST-0141 (Kendo tinkerberg, Lijsten)
**Status:** Fixed on a screen of 360 px and wider, except the `+` and the `✓`, which LST-0112 replaces. For 320 px at 2.0 see "Not solved" below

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

Found while measuring, both only at 2.0:

- The hint `Minimaal 6 tekens` in the password fields (`LoginView.vue`, `RegisterView.vue`, `ResetPasswordView.vue`) needs 247.7 px and has 205 px, so it is cut off.
- **LST-0141:** on the page for a new password the fields and the button stick out 17 px to the right.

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

LST-0141 has another cause. The button `Wachtwoord opslaan →` cannot get narrower than its longest word, the arrow and its padding: 279 px at 2.0, where the form has 262 px. The form is a grid, so its only column grows to 279 px and takes the fields along.

## Fix

Chosen by the owner, per place:

- **Add fields:** when the long hint does not fit, the field shows `Nieuw item` (list) or `Nieuwe taak` (task). The box stays the same. CSS cannot change a `placeholder`, so the long hint stays the real placeholder and turns transparent, and a text with `aria-hidden` shows the short one (`AddInput.vue`). The accessible name does not change.
- **Theme choice:** `Licht`, `Donker` and `Systeem` go below each other when they do not fit next to each other (`UiSegmented.vue`). The menu keeps its width. Below each other they stand 8 px apart, so each keeps a tap area of 44 px that does not cover the next one.
- **Password fields:** when `Minimaal 6 tekens` does not fit, the field shows `Min. 6 tekens`, in the same way (`PasswordInput.vue`).
- **Save button (LST-0141):** when the arrow does not fit next to `Wachtwoord`, it is no longer shown and the text stands in the middle (`ResetPasswordView.vue`). Screen readers get the same name as before. The limit belongs to this label only: `Inloggen →` and `Account aanmaken →` still fit at 2.0 and keep their arrow.
- **`+` in the circle and `✓` in the logo:** not changed here. LST-0112 replaces the logo with the name and draws the plus.

The limits are container sizes in `ch` in `tokens.css` (`--container-hint-item`, `--container-hint-task`, `--container-hint-password`, `--container-segments`, `--container-save-password`), so they grow along with the text.

## Verification

**Verified:** 2027-01-01 by bug-fix-verifier
**Reviewed against commit:** 4264fc5
**Score:** 9 / 10
**Verdict:** PASS

- **Emulator** (Android 16, 360 px wide), before and after at 1.0: a list, a task list and the open menu are the same to the pixel. At 1.3 the long hints still fit and stay. At 1.5 and 2.0 the short hints show in full, and a typed text hides them. From 1.3 the three words are below each other, 36 px high each, and the page is no longer wider than the screen.
- **Password fields and save button, same emulator:** the pages for a new password, register and log in are the same to the pixel at 1.0, 1.3 and 1.5. At 2.0 the short hint shows in full on all three, and a typed password hides it. At 2.0 the form on the new password page is 262 px wide again (was 279 px). The arrow comes from the font of Android, not from DM Sans, so on a phone with another font its width can differ a little.
- **Not solved:** on a screen of 320 px at 2.0 the end of `Min. 6 tekens` is still cut off, and the form on the new password page is still 8 px too wide (more before). Measured in a desktop browser with doubled text sizes, not in the emulator.
- **Not part of this fix:** the example in the dialogs for a new list (LST-0147) and the page title at 2.0 (LST-0148).
- **Specs:** `AddInput.spec.ts` and `PasswordInput.spec.ts` check both hints. `tokens.spec.ts` ties the limits to the measured texts, so a longer text or a smaller limit fails. Whether it looks right at large text only shows on a device or an emulator.
