# LST-0048 — Run the device tests on a CI Android emulator with Maestro

Status: plan (light), 2026-12-07. Decision behind it (the user, 2026-12-07): no more phone
installs during development; the user looks at screenshots. The manual phone pass happens once,
on the signed release build, before `development` → `main`.

Scope: automate `docs/device-tests.md` §0 and §2–§4 (Android part) on an emulator. §1
(Supabase dashboard) and the iOS PWA part of §4 stay manual. No changes to `src/`,
`package.json`/lock, `android-debug.yml` or `android-release.yml`.

## 1. Workflow shape — `.github/workflows/android-e2e.yml`

- **Triggers:** `push` to `development` with `paths: src/**, android/**, capacitor.config.json,
package-lock.json, index.html, vite.config.ts, public/**, .github/workflows/android-e2e.yml,
.maestro/**` (the last four build inputs added on the review, commander 2026-12-07), and `workflow_dispatch`. **Never
  `pull_request`.**
- `permissions: contents: read`; `concurrency: android-e2e` (one group for all
  refs: one test account, one run at a time), `cancel-in-progress: false`.
- **One job `e2e`**, `ubuntu-latest`, `timeout-minutes: 30` (hard cap; target < 20 min).
- Steps (all actions pinned by full SHA with `# vX.Y.Z`, same pins as `android-debug.yml`):
  1. `checkout` (`persist-credentials: false`), `setup-node` 24 + npm cache, `setup-java` 21,
     `setup-gradle`.
  2. `npm ci`.
  3. **Build web app** — `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` with the exact LST-0047
     guard (`github.event_name != 'pull_request' && secrets.X || ''`; the trigger already
     excludes PRs, the guard is defence in depth). Writes `supabase=true|false` to
     `GITHUB_OUTPUT` and a "Supabase: …" summary line.
  4. `npx cap sync android`, `./gradlew assembleDebug --no-daemon` → `app-debug.apk`
     (`com.lijstjes.app.debug`).
  5. **Enable KVM** (the documented udev rule: `99-kvm4all.rules`, `udevadm` reload/trigger).
  6. **Install Maestro** (pinned, checksum-verified; §3).
  7. **AVD cache:** `actions/cache` (pinned) on `~/.android/avd/*` + `~/.android/adb*`, key
     `avd-<api>-<target>-<arch>-<profile>`. On a miss, one `android-emulator-runner` run with
     `force-avd-creation: false`, `-no-window … -no-snapshot-save` off, `script: echo
"snapshot"` creates the snapshot (the pattern from the runner's README). If this turns out
     flaky, drop it: a cold boot costs ~2–3 min and still fits the budget.
  8. **Run flows** — `android-emulator-runner` (pinned SHA) with the emulator settings below and
     `script: bash .maestro/run.sh`. **Only this step** gets `E2E_EMAIL`, `E2E_PASSWORD`,
     `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (same PR guard). The runner's `script` runs
     line by line, so all logic lives in the script (shellchecked).
  9. **Upload** `e2e-screenshots` (`if: always()`, 14 days): one folder per flow, plus the
     Maestro JUnit report and logs as `e2e-report`.
- **`.maestro/run.sh`** does, in order: install the APK; set the cutout overlay and gesture
  navigation; take the device-proof screenshot; decide which flows can run (§5) and write one
  summary line per flow (ran / passed / failed / **skipped: reason**); run each flow with
  `maestro test --format junit --test-output-dir …`; exit non-zero if any flow that ran failed.
  A skipped flow never fails the job.

## 2. Emulator settings

- **API 35, `google_apis`, `x86_64`, profile `pixel_6`** (recommendation; open question 2).
  Why 35: the app targets SDK 36, so on Android 15+ edge-to-edge is **enforced** — the same as
  current real phones, and exactly what §4 (safe areas) is about. API 34 would not enforce it
  and could pass a layout that breaks on a real phone. Fallback if 35 boots unreliably on the
  runner: 34.
- Runner options: `disable-animations: true`, `emulator-options: -no-window -gpu
swiftshader_indirect -noaudio -no-boot-anim -camera-back none`, `ram-size: 4096M`. KVM via the udev step (without it the emulator is unusably slow).
- **Notch:** `adb shell cmd overlay enable com.android.internal.display.cutout.emulation.tall`,
  then `adb shell cmd overlay list | grep cutout` in the log and a home-screen screenshot
  `00-device/cutout.png` proving the cutout is drawn.
- **Gesture navigation:** `adb shell cmd overlay enable
com.android.internal.systemui.navbar.gestural` (the "gebaargebied" in §4), with a screenshot.
  3-button navigation is not covered (see §6).
- Landscape: Maestro `setOrientation` (LANDSCAPE/PORTRAIT) inside the layout flows.

## 3. Maestro install and pinning

- Version **`cli-2.13.0`** (latest, 2026-11-27). Download
  `https://github.com/mobile-dev-inc/maestro/releases/download/cli-2.13.0/maestro.zip` and verify
  it against the release's own `checksums_sha256.txt`; the expected hash is **also pinned in the
  workflow** (`MAESTRO_SHA256: ccc53667…5ff`), the same pattern as `actionlint.yml`. No `curl |
bash`, no "latest".
- Unzip to `$RUNNER_TEMP/maestro`, add `bin` to `GITHUB_PATH`. Maestro runs on the job's Java 21.
- `MAESTRO_CLI_NO_ANALYTICS=1`, `MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true`.
- Upgrades by hand (version + hash together), like the actionlint version; noted in AGENTS.md §10.4.

## 4. Flows (`.maestro/`, one YAML per checklist section)

Selectors: Maestro sees the WebView through the accessibility tree, so flows select on visible
text and `aria-label`s (e.g. "Account en acties", "Naam van het lijstje", "Nieuw item
toevoegen", "Sleep item om te verplaatsen"); `data-testid` is not visible to Maestro. Every
step that changes the screen is followed by `takeScreenshot: <flow>/<nn>-<what>`. Test data:
one list per run titled `E2E <run id>`, removed at the end of the run (UI delete, plus a REST
clean-up of `E2E *` lists of the test user in a `trap`, so a failed run leaves nothing).

| Flow file                           | device-tests.md                          | Login? | What it does / asserts                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------- | ---------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `00-device` (in `run.sh`)           | §0, §4                                   | no     | APK installed, cutout + gesture nav on; screenshots                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `layout-logged-out.yaml`            | §4 Android (header, sides, splash)       | no     | Cold start: splash screenshot (best effort, see §6); login screen header below the status bar/cutout, portrait + landscape screenshots                                                                                                                                                                                                                                                                                                                               |
| `back-logged-out.yaml`              | §3 case 4, case 5 (login)                | no     | Login → "Registreren" → back → login again. Back on login → app goes to background; `run.sh` checks the process is still alive (`pidof`), relaunch shows login again                                                                                                                                                                                                                                                                                                 |
| `deeplink-fake.yaml`                | §2 (partial)                             | no¹    | Fake-token recovery link, cold (`am start -W -d …` after `am force-stop`) and warm (app open on login). Asserts: app is in front (not a browser/chooser), stays on the login screen, and no raw error text (`assertNotVisible` regex on `Error`, `JWT`, `AuthApiError`, `TypeError`, `rate limit`, `SMTP`)                                                                                                                                                           |
| `deeplink-recovery.yaml`            | §2 recovery + "groene bevestiging"       | yes    | Real tokens (open question 3): cold and warm `type=recovery` link → **"Nieuw wachtwoord"** screen; `type=signup` link → green "Je account is bevestigd." below the cutout. Does **not** set a new password (that would rotate the secret)                                                                                                                                                                                                                            |
| `navigation.yaml`                   | §3 back cases 1, 2a, 2b, 3, 5; resume    | yes    | Login; create list (dialog open → back closes it = case 1); account menu → back (2a); edit item → back cancels (2b); detail → back → overview (3); overview → back → background, relaunch → overview (5). Open list → home → relaunch → same list; `stopApp` + cold launch → same list; list deleted via REST → app falls back to overview                                                                                                                           |
| `sync-drag.yaml` (split in round 2) | §3 swipe, pill, drag                     | yes    | Swipe down from the top (past the threshold) on overview and in a list → sync runs, pill ends green (screenshots); short swipe → no sync; tap collapsed pill (screenshot only, the user judges); drag a list and an item by the handle → order asserted, list did not open. Since round 2: `sync-overview`, `drag-lists`, `sync-list`, `drag-items`; the drags run from `run.sh` (`adb shell input swipe` at the measured handle), the order is asserted with `above:` |
| `layout-logged-in.yaml`             | §4 Android (long list, sides, indicator) | yes    | List with ~25 items, scroll to the end → last item visible above the gesture area; portrait + landscape screenshots of overview and detail; pull indicator below the status bar (screenshot after release, see §6)                                                                                                                                                                                                                                                   |

¹ Needs the Supabase config in the APK (`supabase=true`); without it `setSession` is never
called and the flow proves nothing, so it is skipped.

### What the fake-token deep link proves (and doesn't)

`useDeepLink.handleIncomingUrl` calls `supabase.auth.setSession`; with a fake token that call
fails and the handler **returns silently**, so the app stays on the login screen. It does
**not** reach `ResetPasswordView` and shows no error message — by design of the current code.

- **Proves:** the `com.lijstjes.app://` intent filter routes the link to the app; both entry
  paths (`getLaunchUrl` on a cold start, `appUrlOpen` on a running app) receive it without a
  crash or a raw error on screen; the app stays usable.
- **Does not prove:** that a valid recovery link opens `ResetPasswordView`, that the mail
  arrives, that Supabase's redirect URLs are right, or how the chooser behaves with the release
  app also installed.

`deeplink-recovery.yaml` closes the first gap without a mail: `run.sh` signs the test user in
with the password grant (`POST $VITE_SUPABASE_URL/auth/v1/token?grant_type=password`, anon key,
`E2E_EMAIL`/`E2E_PASSWORD`), masks both tokens (`::add-mask::`) and fires
`com.lijstjes.app://#access_token=…&refresh_token=…&type=recovery` (and `type=signup`). The app
then runs the exact code path of a real mail link. The same session token does the REST
clean-up. Tokens never land in screenshots (the hash is never shown) or logs.

## 5. Skip rules (summary lines)

| Condition                               | Runs                                                | Summary line                                                               |
| --------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------- |
| No `VITE_SUPABASE_*`                    | `00-device`, `layout-logged-out`, `back-logged-out` | `Overgeslagen: deeplink/login-flows — Supabase-secrets ontbreken`          |
| Supabase, no `E2E_EMAIL`/`E2E_PASSWORD` | + `deeplink-fake`                                   | `Overgeslagen: flows met login — secrets E2E_EMAIL/E2E_PASSWORD ontbreken` |
| All secrets                             | all flows                                           | per flow: geslaagd / mislukt                                               |

## 6. What can't be automated, and why

- **§1 Supabase dashboard** (1.4–1.6): settings in the dashboard, not reachable from CI without
  a management token. Stays with the user.
- **Mail arrival, spam, delay** (§2 "Komt de mail aan?"): CI can't read a mailbox.
- **Opening the link from a mail app / the chooser with both apps installed:** the emulator only
  has the debug app; the link comes from `adb`, not a mail client.
- **Actually setting a new password via the link** and logging in with it: would change the
  test user's password every run (secret drift). Covered once on the release pass.
- **Sign-up confirmation with a real mail:** sign-up is off.
- **iOS PWA (§4 iOS):** no iOS in this workflow (needs macOS runners and Safari's "Zet op
  beginscherm", which can't be scripted). Stays on the release pass.
- **Mid-gesture visuals:** Maestro swipes are atomic, so "the indicator follows the finger" and
  "the floating copy follows the finger" are judged from before/after screenshots, not during
  the gesture. The splash spinner shows for a moment only; its screenshot is best effort.
- **Real-hardware differences:** OEM gesture areas, real cutout shapes, 3-button navigation.
- **"Forgot password" request** (§2 first line): it sends a real mail every run, against
  Supabase's few-mails-per-hour limit. See open question 4.

## 7. Secrets

| Secret                                        | Exists?                 | Used in                                                |
| --------------------------------------------- | ----------------------- | ------------------------------------------------------ |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | yes (repo)              | build step; flow step (password grant + REST clean-up) |
| `E2E_EMAIL`, `E2E_PASSWORD`                   | **no — the user creates** | flow step only                                         |

No service-role key, no signing secrets. All secrets are guarded against `pull_request` even
though the workflow has no PR trigger.

## 8. Docs (Dutch)

- `docs/device-tests.md`: the emulator run (`android-e2e.yml`) is the standard check, with how
  to find the screenshots (`gh run download <id> -n e2e-screenshots`); the manual phone pass is
  once, on the signed release build before `development` → `main`; §1.4–1.6 stay with the user;
  per checklist line, which flow covers it. §1 (the user's answer, 2026-12-07): mark §1.4 and
  §1.6 as checked by the user on 2026-12-07; rewrite §1.5 as "Niet mogelijk op het gratis plan;
  standaardtemplate" without checkboxes (no follow-up issue for the template).
- `AGENTS.md` §10.2 (debug APK line: e2e run), §10.4 (new bullet for `android-e2e.yml`: triggers,
  secrets, skip rules, Maestro pin), §12 (DoD line: Android-facing change → green
  `android-e2e` run on `development`, screenshots looked at; phone only on the release pass).

## 9. Gates and proof

- Local: actionlint 1.7.12 **with shellcheck** on a scratch copy (podman), `shellcheck
.maestro/run.sh`, Prettier on the new YAML/MD files, `npm run format:check`. In CI the
  workflow shellchecks `run.sh` before the build; the PR-time actionlint job does not see
  `.maestro/`, and `format:check`'s globs do not cover `.maestro/` or `docs/` (both unchanged
  here: `package.json` is out of scope).
- `/core-skills:review-branch`.
- Real proof: a green `workflow_dispatch` run on the pushed branch, then on `development` after
  merge. Time budget: build ~6 min, emulator ~1 min (snapshot) / ~3 min (cold), flows ~8 min.

## Open questions (for the user, with recommendation)

1. **Test account.** Create a dedicated e2e user in the live project (sign-up is off:
   _Authentication → Users → Add user_, "Auto confirm user" on) and the repo secrets `E2E_EMAIL`
   and `E2E_PASSWORD`? **Recommendation: yes.** RLS keeps its data apart; the run only creates
   and deletes `E2E <run id>` lists.
2. **API level and device profile.** **Recommendation: API 35, google_apis, x86_64, `pixel_6`,
   tall cutout + gesture navigation** — edge-to-edge is enforced there as on current phones.
   Fallback API 34 if 35 is flaky on the runner.
3. **Real-token deep link** (signing the test user in with the password grant inside the flow
   step, to reach `ResetPasswordView` and the green confirmation without a mail). **Recommendation:
   yes** — the fake token alone can never show those screens; it uses only the anon key and the
   e2e secrets from question 1.
4. **"Wachtwoord vergeten" request.** Send a real reset mail to the e2e address? **Recommendation:
   only on `workflow_dispatch` with an input `reset_mail` (default off)**, asserting the friendly
   message without "rate limit"/"SMTP"; never on every push. The e2e address must be a real
   mailbox (bounces hurt Supabase's sending).

## Decisions (commander, 2026-12-07)

1. Test account: queued for the user. Until it exists, the skip path runs (logged-out flows and the
   fake-token flow, with summary lines).
2. API 35, `google_apis`, x86_64, `pixel_6`, tall cutout and gesture navigation. Fallback 34 only if
   35 proves flaky.
3. Real-token deep links via the password grant in `run.sh`: yes. Tokens masked before any use,
   never in artifacts or logs.
4. Forgot-password mail: only on `workflow_dispatch` with the input `reset_mail` (boolean, default
   false).
5. Fake-token finding accepted; `useDeepLink` is not changed here (the commander files a separate
   issue for the silent failure on an invalid or expired link).

## As built (differences from the plan above)

- **Login without typing the password:** the logged-in flows start from the `type=signup` link with
  real tokens, so `E2E_PASSWORD` only ever goes to `curl`, never to Maestro (whose report would
  otherwise contain it). Every deep link gets a freshly minted session.
- **Hardware keyboard on the emulator** (`enable-hw-keyboard: true`): Android then shows no
  soft keyboard. Maestro's `hideKeyboard` always sends Back, which would trigger the app's own back
  handler (§8.13), so the flows use `common/close-keyboard.yaml`, which only acts when a keyboard
  is visible.
- **No test e-mail address in artifacts** (the repo is public): no screenshot with the account
  menu open; the forgot-password flow types the address through `adb` and erases it before its
  screenshot.
- **Flow files:** `layout-logged-out`, `back-logged-out`, `deeplink-fake`, `deeplink-reset`,
  `deeplink-verified`, `navigation-back`, `navigation-resume`, `navigation-deleted`, `sync-drag` (since round 2: `sync-overview`, `drag-lists`, `sync-list`,
  `drag-items`),
  `layout-logged-in` (portrait and landscape via `adb` rotation; the long list is seeded via the REST API since round 1),
  `forgot-open` + `forgot-check`; helpers in `.maestro/common/`. Screenshot folders:
  `00-apparaat`, `02-deeplink`, `03-navigatie`, `03-sync-slepen`, `04-notch`.
- **Secret scrub:** at exit `run.sh` greps the output for the password and every token; on a hit
  it deletes the report and screenshots and fails the job. Since round 2 it first logs every hit's
  file and kind of secret, and it also checks the e-mail address.
- Maestro 2.13.0 could not be run locally (no Android SDK here, and the local download was not
  permitted), so the flow syntax was checked against Maestro's source (`cli-2.13.0`) only. The
  first `workflow_dispatch` run is the real check.

## Round 1 (first run 47822937859 on `development`, 2026-12-07)

Build, emulator and Maestro install worked; 5 of 15 flows passed (both fake-token runs, both
real-token recovery runs, `navigation-deleted`). The rest failed on the test setup, not on the
app. Findings and fixes:

- **`-e` was overridden by the flows' `env:` defaults** (Maestro lets the flow's own `env` win), so
  `ORIENT`/`SHOT` kept their defaults and same-named screenshots were dropped. The defaults are
  gone; `run.sh` always passes them.
- **Back with a focused input only closes the keyboard first** (logcat: `IME_INSETS_HIDE_ANIMATION`),
  even with a hardware keyboard, as on a phone. Cases 1, 2b and 4 press Back once more when the
  screen is still there.
- **Green confirmation shows for 5 s** (`VERIFIED_BANNER_MS`): the flow now starts before
  `run.sh` opens the `type=signup` link (background flow + failure marker file).
- **Placeholders are not in the accessibility tree**; inputs are selected by `aria-label`
  ("Nieuw item toevoegen") or label.
- **A list card is one button** (`role="button"`), so its drag handle is not an element: the list
  drag uses coordinates of the top card's handle (pixel_6 portrait). Item handles are elements.
- **Typing is slow** (~1.6 s per character in the WebView): titles use the last four digits of the
  run id, and the 25-line list for §4 is seeded via the REST API instead of typed.
- **Landscape login:** "Inloggen" is below the fold; the flow waits for "WELKOM BIJ".
- **Cutout:** the tall-cutout overlay is active (status bar 126 px in portrait, a 126 px strip on
  the left in landscape), but `screencap` does not draw it black; `run.sh` now logs the cutout from
  `dumpsys`.
- Not a defect: the app is laid out inside the system bars (Capacitor insets), so content never
  goes under the cutout or gesture bar in these screenshots.
- The AVD cache is only saved on a green job; until then each run creates the snapshot again.

## Round 2 (run 47827224725 on `development`, 2026-12-07)

All flows passed except the list drag in `sync-drag`. The secret scrub then found a hit and wiped
every artifact, without saying which file or which secret. Fixes:

- **List drag:** the fixed 12%/24% start point missed the top card's handle (its spot depends on
  the header and any pill), so the card did not move. The drag now runs between two flows:
  `run.sh` reads the card's bounds from the UI tree (`uiautomator dump`, with `maestro hierarchy`
  as a fallback; the tree stays in the shell). It computes the handle from `ListCard.vue`'s box
  model (33 × 36 CSS px from the card's top left, times the display density). Then it drags with
  `adb shell input swipe` over 2 s. Item handles are elements, but use the same route so the drop
  point is the target row instead of wherever a directional swipe ends. `sync-drag` is split
  into `sync-overview` → drag → `drag-lists` (checks the order) → `sync-list` → drag →
  `drag-items` (checks the order). The two check flows don't call `launchApp`.
- **Scrub:** before wiping, it logs every file with a hit and the kind of secret (`wachtwoord`,
  `e-mailadres`, `access-token`, `refresh-token`), never the value, so the next run shows where
  the leak is. It still wipes the whole report and all screenshots: grep can't see a secret in a
  PNG, so a screenshot from the same moment as a text hit must not survive (branch review). The
  test e-mail address is now in the list too (public repo).

## Round 3 (run 47834080945 on `development`, 2026-12-07)

16 of 17 flows passed, including both new drag checks. The scrub then hit and wiped everything
(nothing was published):

- **Tokens in Maestro's logcat:** `report/deeplink-verified/…/logs/device-logcat.txt` held the
  access and refresh token. That flow is the only one running while `run.sh` opens the real
  signup link. Likely source: a debug build of Capacitor logs every plugin result to logcat
  (`loggingBehavior` defaults to `"debug"`, so `CapConfig` enables it only when the app is
  debuggable; release builds don't log). Maestro now writes to a folder outside `$OUT` (so a job killed
  mid-flow leaves nothing in the upload folders); afterwards `run_flow` moves every
  `device-logcat*` aside and copies the rest into the report. `finish()` reports only the log tags of lines that held a secret, then deletes
  the logcat. The scrub stays as the backstop.
- **Landscape `layout-logged-in`** failed waiting for "Mijn lijstjes" after "Alle lijstjes" (it
  passed in run 2, before LST-0041). The screenshot was wiped, so the cause is open. A guard is
  added: if the app is on Taken (kept per user in `lijstjes:view`), `common/to-lists.yaml` taps
  "Naar Mijn lijstjes" at flow start. It probably doesn't fix this failure, though: no flow
  toggles the section, and the portrait run just before passes on the same stored state, so the
  cause is likely orientation-specific (title out of view, or the tap landing elsewhere). The
  marker is unchanged. With the logcat out of the artifacts, run 4's failure screenshot should
  survive and show the state.
