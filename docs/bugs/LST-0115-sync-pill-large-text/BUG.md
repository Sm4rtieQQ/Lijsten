# LST-0115, LST-0124, LST-0125: The sync pill breaks at another text size

**Date:** 2026-12-31
**Issues:** LST-0115, LST-0124, LST-0125 (Kendo tinkerberg, Lijsten)
**Status:** Fixed

## Problem

The sync pill only works at the normal text size.

- **LST-0115:** with larger text the date of the last sync is cut off.
- **LST-0124:** with larger text `Gesynchroniseerd 14:05` lies over the section button (`Mijn lijstjes >`), and on a list page it runs off the screen.
- **LST-0125:** with a smaller font size in the browser the tap area is less than 44 px.

Larger text comes from a minimum font size in the browser or from the font size of Android. The Android app follows the system setting: nothing in `android/` or the Capacitor config changes the text zoom.

## Reproduction Steps

**Diagnosis (3b):** open the built app at 360 px against a local fake server, set a pill state and measure the text against its box. The widest digits are `0` and `4`, so the time is `00:00` and the date `04/04/2026, 00:00`.

| Setting               | Date cut off | `Gesynchroniseerd 00:00` over the section button (lists / tasks) | Off the screen (list / task list) |
| --------------------- | ------------ | ---------------------------------------------------------------- | --------------------------------- |
| Normal, minimum 12    | 0            | 0                                                                | 0                                 |
| Browser, minimum 14   | 12.5 px      | 21.9 / 27.3 px                                                   | 0                                 |
| Browser, minimum 16   | 31.4 px      | 55.6 / 61.7 px                                                   | 0                                 |
| Browser, minimum 20   | 69.2 px      | 123 / 130.7 px                                                   | 66.5 / 63 px                      |
| Android font size 1.3 | 27.6 px      | 61.7 / 68.7 px                                                   | 4.8 / 1.7 px                      |
| Android font size 1.5 | 50.3 px      | 104 / 112 px                                                     | 47.8 / 44.2 px                    |
| Android font size 2.0 | 107 px       | 163 / 174 px                                                     | 141.6 / 136.8 px                  |

With a default font size of 12 px in the browser the tap area of the folded pill is 33x42 px and the visible pill 5 px wide instead of 16.

Android was measured on an emulator (Android 16) in a WebView with the built app, not in the installed app.

## Root Cause

All in `src/components/SyncIndicator.vue`:

- **LST-0115:** the time has `max-w-sync-time`, a fixed 120 px, with `overflow-hidden`. The text grows, the box doesn't. The label (260 px) and the pill (328 px) have the same fault at Android 2.0.
- **LST-0124:** the texts are `flex-none` and `whitespace-nowrap`, and the pill takes the width of its text. Nothing ties it to the room beside the section button.
- **LST-0125:** the tap area was `min-h-11` and `min-w-11` (2.75rem), which shrinks with the font size of the browser, while the transparent border around the pill is in px.

## Chosen Approach

The pill shows less when there is too little room ("Show less", chosen by the user, 2026-12-31).

| State                   | Shows, from much to little room               |
| ----------------------- | --------------------------------------------- |
| Synced today            | `Gesynchroniseerd 14:05`, `14:05`, dot        |
| Synced on another day   | `07/12/2026, 09:30`, `07/12/2026`, dot        |
| Never synced            | `Gesynchroniseerd —`, `Gesynchroniseerd`, dot |
| Waiting, synced today   | `In wachtrij 14:05`, `In wachtrij`, dot       |
| Waiting, synced earlier | `In wachtrij`, dot                            |
| Error                   | `Fout bij synchroniseren`, then cut with `…`  |

It is CSS only. The root of the pill is a size container that fills the free room of its row, and each limit is a token in `ch`, the width of the `0` in the font that is really on screen. The width of each text in `ch` is the same at every font size, so one number covers a minimum font size, the Android setting, a rotation and a longer section name. Nothing is measured in code, so there is no loop between measuring and layout, and no long text that flashes first.

## Fix

- `tokens.css`: nine limits `--container-pill-*`. `--spacing-sync-time` went from 120px to `ch`; new are `--spacing-sync-label`, `--spacing-sync-pill` (both were loose px values) and `--spacing-touch-grow` (`max(44px, 2.75rem)`, LST-0125).
- `SyncIndicator.vue`: the root is the container; styles on `data-form` say per form what goes away below which limit. What goes away is only out of sight (`sr-only` or 0 px wide), so a screen reader still announces a new state. The `, 09:30` behind a date is a part of its own. The 1.5 s folding and the tap are not touched.
- `HomeView.vue`: the pill gets all room beside the section button. The empty strip in the icon, right of the arrow, counts as room. Where the two meet the section button lies on top (`z-1`).
- `TodoListDetailView.vue`: the wrapper of the pill fills its row.
- AGENTS.md §7.4, the changelog and the device tests describe the rule.

## Verification

**Verified:** 2027-01-01 by bug-fix-verifier
**Reviewed against commit:** 89cf809 (after a PASS on 93b9a5d, 8 / 10, and a FAIL on 9c972cf, 5 / 10, see "Changes after the branch review")
**Score:** 8 / 10
**Verdict:** PASS

### Reproduction

The numbers in this section are from the run on 93b9a5d.

**Diagnosis evidence (3b):** verified that the cited causes (fixed 120px time box, `flex-none` text with a pill as wide as its text, `min-h-11`/`min-w-11` in rem) match the Fix in `src/components/SyncIndicator.vue`, `HomeView.vue`, `TodoListDetailView.vue` and `tokens.css`.

Base and new build, measured in headless Chromium at 360 px against a fake server. The Android font size was imitated by scaling the `--text-*` tokens.

| Setting     | Date cut off, base / new | Pill over the arrow, lists and tasks, base / new | Off the screen on list pages, base / new |
| ----------- | ------------------------ | ------------------------------------------------ | ---------------------------------------- |
| Minimum 14  | 12.5 / 0 px              | 14.9 and 20.3 / 0 px                             | 0 / 0                                    |
| Minimum 16  | 31.4 / 0 px              | 48.6 and 54.7 / 0 px                             | 0 / 0                                    |
| Minimum 20  | 69.2 / 0 px              | 116 and 124 / 0 px                               | 66.5 and 63 / 0 px                       |
| Android 1.3 | 27.5 / 0 px              | 54.6 and 61.6 / 0 px                             | 4.8 and 1.6 / 0 px                       |
| Android 1.5 | 50.3 / 0 px              | 97 and 105 / 0 px                                | 47.8 and 44.2 / 0 px                     |
| Android 2.0 | 107 / 0 px               | 190 and 201 / 0 px                               | 142 and 137 / 0 px                       |

The overlap here is the widest of all states, measured from the arrow; the table under Reproduction Steps measures to the button box, about 7 px more.

- LST-0125, default 12: tap area of the folded pill 33x42 px on base, 44x44 px new; visible width 5 and 16 px.
- The new specs fail on the base code (22 failed, 70 passed). `npm test` on the new code: **PASS** (1192).
- Normal size and minimum 12: 64 of 64 cases identical in picture and geometry. Fold animation at normal size: identical frames.
- 18 browser settings, 864 cases: at least 0.9 px from the arrow or button, no date or time cut, nothing off the screen.
- Narrowing the row in 0.05 px steps changes each form once per step down. The pill follows a change of width and of text size while the app is open.

Not rechecked: the Android emulator or a phone, the installed app, Firefox and Safari, the web font loading late, a change of section name while open.

### Regression scan

| File                                        | Change | Note                                                                                    |
| ------------------------------------------- | ------ | --------------------------------------------------------------------------------------- |
| `src/components/SyncIndicator.vue`          | OK     | Forms match the table in Chosen Approach                                                |
| `src/components/HomeView.vue:92`            | OK     | The right edge of the section button is still clickable                                 |
| `src/components/TodoListDetailView.vue:102` | OK     | Wrapper fills the row                                                                   |
| `src/styles/tokens.css`                     | MINOR  | As intended, but below a default of 16 px the visible pill is 2 px higher               |
| Specs                                       | MINOR  | Nothing checked which part each form hides. Added after this check, in `tokens.spec.ts` |

### Required fixes before PR

The sentence about a default of 12 in the measurements below was wrong. Corrected.

### Changes after the branch review

The review of 14c691b found two things in the pill itself, both fixed after it:

- `hidden` and `invisible` also took the text away from the screen reader. In the accessibility tree of Chromium the live region was empty when only the dot fitted, so `In wachtrij` was no longer announced. Now every form keeps its text there.
- In a browser that gives a container its own layer (imitated with `contain: layout`), the pill took 5 to 8% of the points of the section button. Now 0, with and without it.

The first version of this (9c972cf) made the page wider than the screen: `sr-only` is `absolute`, so the hidden `, 09:30` lay beside the screen when an older date was folded or did not fit. The verifier found it (42 of 640 cases, a layout of up to 479 px on a 360 px screen). The pictures did not show it, because they were compared at a fixed size. `relative` on the time fixes it: 0 of 640 cases, measured as `innerWidth` against the width of the device (8 font settings, 320 and 360 px, 4 pages, 6 states, open and folded).

Position and picture are the same as in 14c691b in all browser cases below (1152 cases, 1008 pictures). The Android emulator was not run again. TalkBack itself was not tried.

### Measurements during the fix

Measured in headless Chromium and on an Android 16 emulator, with made-up data.

- **Normal text size:** position and picture are the same before and after in all 64 cases (4 pages, 8 states, 360 and 1280 px). The same with a minimum of 12. With a default of 12 the pill is 2 px higher (18 instead of 16, the height it has at normal size) and the dot is whole, both from LST-0125. The fold animation has the same frames, every 20 ms, for time, date and error.
- **Android 1.0, 1.3, 1.5 and 2.0** (4 pages, 6 states): no date or time is cut, the pill never lies over the arrow or off the screen, and the page below never moves.
- **Other browser sizes** (18 settings, 1152 cases): the pill stays at least 0.9 px away from the arrow or the button. Two cases show less although the long text just fitted, with 0.1 and 0.5 px to spare: `Gesynchroniseerd —` at a minimum of 15, and `Gesynchroniseerd 00:00` at a default of 19.
- **Default font size 20, tasks page, 360 px:** `Gesynchroniseerd 00:00` became `00:00`. It did not fit before: the pill lay 0.5 px over the arrow.
- **While the app is open:** the pill follows a change of width (rotation), of the text size and of the section name. Making the row narrower in steps of 0.05 px changes each form exactly once.
- **Opening the page** with the web font 1.5 s late: one form from the first frame, before and after the font.

Not measured: the installed app on a real phone, Firefox and Safari.

## Notes / Follow-ups

- Android recreates the app when the system font size changes, so the page loads again with the new size.
- Other texts in boxes with a fixed px size. Seen: the placeholder of the add form on a list page (`ListDetailView.vue:216`, 58 px high) is cut at the side from Android 1.5. From the code only, not measured: `TaskAddRow.vue:69` (52 px), `UiSegmented.vue:48` (36 px) in `AccountMenu.vue:103` (232 px), `UiIconButton.vue:53`, `OverviewEmpty.vue:22`, `AuthCard.vue:19`.
- Shortened with `…` on purpose: `EditableTitle.vue:45`, `HomeView.vue:76`, `OverviewCard.vue:99`, `UiDateField.vue:92`, `AccountMenu.vue:109`.
