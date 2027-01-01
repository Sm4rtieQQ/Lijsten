# LST-0155: Android e2e: a tap on "Maak lijstje" became a long press, and five later flows failed with it

**Date:** 2027-01-02
**Issue:** LST-0155 (Kendo, project LST)
**Status:** Diagnosed (fix not chosen, not approved)

## Problem

In run 53206657318 the flow "§3 Terugknop ingelogd" failed on `Assertion is false: "Alle lijstjes" is visible`. Five later flows failed too: Terugkeren en opstarten, Swipe en pill, Swipe in een lijst, Taken, and §6 donker bekijken. Runs 53206307854 and 53209471234 passed.

## Reproduction Steps

Path 3c. It happens by chance on a slow GitHub runner. Evidence from the report and screenshots of the failed run, compared with the report of passing run 53206307854:

- The failing step is the last one of `common/new-list.yaml`, not case 2b: "Maak lijstje.*" was tapped (COMPLETED), then the 10 s wait for "Alle lijstjes" FAILED.
- The screen at that moment: the dialog is still open, the name `E2E 7318` is in the field, the word "lijstje" on the button is selected, and Android's text menu (Copy, Share, Select all, Read aloud) is open.
- Maestro tapped once, at (540, 1401), the same point as in the passing run. It went on because "something has changed in the UI": the text menu.
- "Swipe en pill" started after a cold start and failed in the same way, on its first list (A). So the long press happened twice in this run.

| Step | passing run | failed run |
| --- | --- | --- |
| Type the name in the dialog (navigation-back) | 6.4 s | 23.2 s |
| Tap "Maak lijstje" (navigation-back) | 2.8 s | 15.3 s |
| Type the name in the dialog (sync-overview, list A) | 6.5 s | 22.6 s |
| Tap "Maak lijstje" (sync-overview, list A) | 2.7 s | 11.5 s |
| Type an item in an open list, no dialog | 0.6 to 0.8 s | not reached |

Local check, API 36 emulator, Chrome, a static page with one button, press timeout at the default 400 ms: a press held for 2 s selects the word on the button and opens the same text menu. Seen in one screenshot.

## Root Cause

**Proven:** the tap reached the button as a long press. The word was selected, no click followed, and the dialog stayed open.

**Later flows:** Terugkeren en opstarten, Swipe in een lijst and Taken show the same open dialog with the text menu at their failing step. They start without a restart of the app (`stopApp: false`). Lijst elders verwijderd starts cold, which clears the dialog, and passed. §6 donker bekijken failed because the task list that Taken should have made did not exist ("Nog geen takenlijsten").

**Likely, not proven:** the release came late because the emulator was slow while the dialog was open. Android's limit for a long press is 400 ms. The time between press and release is not in the report.

**Likely, not proven:** the blurred backdrop of the dialog (`backdrop:backdrop-blur-scrim` in `src/components/ui/UiDialog.vue`) makes drawing slow without a GPU. Typing in the dialog is about 10 times slower than typing in an open list, also in the passing run. Nothing was measured without the blur.

**Ruled out:** an old screen seen by Maestro; typing that had no effect; case 2b (the back button while editing an item).

No app fault found. A long press on a button that does not click is normal on Android.

## Chosen Approach

None yet. Candidates:

1. Raise Android's own press limit on the test emulator, before the app starts: `adb shell settings put secure long_press_timeout <ms>` in `.maestro/run.sh`. No flow uses a long press (`longPress` does not occur in `.maestro`). It is a limit, not a wait, so no step gets slower and a real failure still fails. **Not tested:** whether the WebView follows this setting, and whether it needs a restart of the app.
2. `user-select: none` on buttons in the app. Changes the app, and it is not known whether a long press then gives a click.

## Fix

## Verification

## Notes / Follow-ups

- The local series with the raised limit gave no usable result: the text readout of the script stayed empty in Chrome. Repeat it with a screenshot per press.
- Maestro's own code was not read; how it times press and release is unknown.
- `new-todo-list.yaml` has the same shape (dialog, type, tap) and the same risk.
