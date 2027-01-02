# LST-0155: Android e2e: a tap on "Maak lijstje" became a long press, and five later flows failed with it

**Date:** 2027-01-02
**Issue:** LST-0155 (Kendo, project LST)
**Status:** Fix merged (#171); the Android run after the merge passed. One green run does not prove that the failure is gone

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

Local measurement (API 36 emulator, 2 cores, software GPU, WebView 133): a small offline test app with one WebView, a dialog with a blurred backdrop and a button "Maak lijstje". The page logs click, selection and text menu. "Slow app" means the app's UI thread stalls for that time on the press; the tap itself is a normal `adb shell input tap`.

| Press limit | Press | Result |
| --- | --- | --- |
| 400 ms (default) | normal tap | click, 3 of 3 |
| 400 ms | normal tap, app slow for 1.5 s | "lijstje" selected, text menu, no click, 3 of 3 |
| 400 ms | normal tap, app slow for 4 s | the same, 1 of 1 |
| 400 ms | held for 2 s | the same, 3 of 3 |
| 10 s | normal tap, app slow for 1.5 s | click, 3 of 3 |
| 10 s | normal tap, app slow for 4 s | click, 3 of 3 |
| 10 s | held for 2 s | click, 3 of 3 |
| 10 s | held for 12 s | "lijstje" selected, text menu, 1 of 1 |
| 10 s | normal tap, app slow for 8 s | no click, Android reports "not responding" (ANR), 2 of 2 |
| 400 ms, raised to 10 s while the app runs | held for 2 s | "lijstje" selected, text menu, 2 of 2 |
| 400 ms, `user-select: none` on the button | held for 2 s, or app slow for 1.5 s | no selection, but also no click, 4 of 4 |

## Root Cause

**Proven:** the tap reached the button as a long press. The word was selected, no click followed, and the dialog stayed open.

**Later flows:** Terugkeren en opstarten, Swipe in een lijst and Taken show the same open dialog with the text menu at their failing step. They start without a restart of the app (`stopApp: false`). Lijst elders verwijderd starts cold, which clears the dialog, and passed. §6 donker bekijken failed because the task list that Taken should have made did not exist ("Nog geen takenlijsten").

**Shown locally, not measured on GitHub:** a normal tap becomes a long press when the app is slow to handle the press. The release then arrives after Android's limit of 400 ms. This gives exactly the state of the failed run. The report does not hold the time between press and release, so that this delay happened on the runner is an inference from the slow steps.

**Likely, not proven:** the blurred backdrop of the dialog (`backdrop:backdrop-blur-scrim` in `src/components/ui/UiDialog.vue`) adds to the slowness without a GPU. Typing 8 characters in the test app took 421 to 739 ms with the blur and 282 to 472 ms without it (3 times each). That is less than the difference in the real runs, so it is not the whole explanation.

**Ruled out:** an old screen seen by Maestro; typing that had no effect; case 2b (the back button while editing an item).

No app fault found. A long press on a button that does not click is normal on Android.

## Chosen Approach

Approved by the commander on 2027-01-02: raise Android's press limit on the test emulator to 10 s, in `.maestro/run.sh`, before the app starts for the first time (a running app does not take it on). 10 s is above the 5 s after which Android calls an app "not responding": a slower app then fails as that, not as a long press.

It is a limit, not a wait: no step gets slower, nothing is repeated. No flow uses a long press (`longPress` does not occur in `.maestro`), and the drags move at once.

Rejected:

- `user-select: none` on the buttons: removes the selection, but there is still no click.
- A second tap when the dialog is still open: hides a button that does not work.
- A longer wait for "Alle lijstjes": the click never comes.

## Fix

`.maestro/run.sh`, device setup, right after the install and before the app starts for the first time: `settings put secure long_press_timeout 10000`. The script reads the value back and stops with an error when it is not 10000. That catches a write that fails or is refused. It does not show that the app uses the value: an image that stores it and ignores it would pass. No app code and no flow changed.

Not proven:

- That the delay between press and release happened on the GitHub runner (see Root Cause).
- That an app on the API 35 image follows the setting. Measured on API 36 only.
- That Maestro's tap on the API 35 image behaves like `adb shell input tap` on API 36. The flows themselves were not run locally: they need the live Supabase project.

Known limit: an app that stalls too long still fails, as "not responding". Measured at 8 s; 4 s still gave a click. Android's own boundary is about 5 s.

## Result after the merge

Android run 53280337866 on 2601ae1 (2027-01-02) passed all flows, the three drag flows included (Lijst slepen, Item slepen, Taak slepen). The script went past the read-back, so the API 35 image stores the value.

Still not shown: that the app on that image follows the setting, and that the failure is gone. It comes and goes, and runs without the fix passed too.

## Verification

**Verified:** 2027-01-02 by bug-fix-verifier
**Reviewed against commit:** 24fc246
**Score:** 8 / 10
**Verdict:** PASS (requires developer confirmation)

The confirmation is the Android run after the merge. The original failure was not reproduced again here: no emulator, Supabase project or GitHub job was used.

### Reproduction

**Manual repro (3c):** static verification against the post-fix code.

- `.maestro/run.sh`: the setting comes right after `adb install` and before every start of the app (the first one is the `launchApp` with `clearState` in `layout-logged-out`). Clearing app data does not reset a secure setting, and no flow or script line changes it again.
- The new lines were run on their own under `set -euo pipefail` with a stand-in `adb` function and an `EXIT` trap. Read-back `10000`: the script goes on. Read-back `400` or `null`, or a failing `put` or `get`: exit code 1, and the trap runs. `bash -n` passes. `shellcheck` is not installed here; the workflow runs it before the flows.
- No flow uses `longPress`. The drags are `adb shell input swipe` over 2000 ms, which moves from the start, and the swipes in the flows are moving gestures too. A higher limit gives these more room, not less. No long-press handling was found in `src`.
- The flow facts in Reproduction Steps and Root Cause match the YAML files and the order in `run.sh`.
- The measurements in the table support the choice: at 400 ms a slow app turns a tap into a long press, at 10 s it does not, and raising the limit while the app runs has no effect. These measurements were read, not repeated.

### Regression scan

| File | Change | Note |
|------|--------|------|
| `.maestro/run.sh` (device setup) | OK | Ten added lines; no other behaviour changed, no error handling removed. |
| `.maestro/run.sh` (new comment) | MINOR, fixed | It said as a fact that on a slow runner a tap sometimes lets go after 400 ms. For the runner this is an inference, as Root Cause says. Reworded after the review. |
| `docs/bugs/LST-0155-tap-becomes-long-press/BUG.md` | OK | Proven, likely and not proven are kept apart. The 5 s "not responding" boundary is Android's; locally 4 s and 8 s were measured, nothing in between. |

### Required fixes before PR

None. Open at the time of this review, until the Android run after the merge (see Result after the merge): that the API 35 image takes the setting and that the flows, drags included, pass. One green run does not prove the failure is gone (see Notes).

## Notes / Follow-ups

- Run 53212811585 on fe15470 passed all flows without a fix. The failure comes and goes, so one green run after the fix proves nothing.
- With the raised limit the flows no longer notice it when a slow app turns a user's tap into a long press. No flow tests that on purpose.
- Maestro's own code was not read; how it times press and release is unknown.
- `new-todo-list.yaml` has the same shape (dialog, type, tap) and the same risk.
