# LST-0133: Signing out without the login server leaves the session on the device

**Date:** 2026-12-31
**Issue:** LST-0133 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

Someone signs out while the login server cannot be reached. The sign-in screen appears, but the session stays on the device. The next start signs the same person in again. Expected: after signing out nothing of the session is left, whatever the login server does.

The issue describes this for an expired session. It also happens with a session that is still valid.

## Reproduction Steps

**Failing test (3a):** `src/App.session.spec.ts`
Run with: `npx --no-install vitest run src/App.session.spec.ts`

Set-up as in LST-0132. Measured before the fix, in simulated time, with an empty queue:

| Server | Session | Sign-out takes | Session on device | Next start |
| --- | --- | --- | --- | --- |
| No connection, or login server down | valid | at most 0.1 s | stays | signed in again |
| No connection, or login server down | expired | 25.4 s | stays | signed in again |
| Accepts the request, never answers | either | more than 90 s | stays | signed in again |
| Normal | either | at most 0.1 s | gone | sign-in screen |

`useAuth.ts` is the same on `origin/development`, so the bug is there too. Not tried on a real server.

## Root Cause

`signOut()` (`src/composables/useAuth.ts:296`) calls `supabase.auth.signOut()` and ignores the error it returns. With the default scope `global`, supabase-js removes the stored session only after the server has confirmed. If renewing the session or the logout request fails for a moment, it returns the error and keeps the session. `signOut()` then only clears `user`, which is in memory.

There is no time limit either, so the person waits for all renewal attempts.

## Chosen Approach

Ask the login server to end the session, wait at most 3 seconds, then always remove the session from the device. Approved by the commander on 2026-12-31.

## Fix

- `src/lib/supabase.ts`: `endSession()` calls `supabase.auth.signOut()` with a limit of 3 seconds, and then removes every key supabase-js keeps for the session. Other keys stay.
- A renewal that answers later does not write the session back: supabase-js discards it when the storage is empty or holds another session.
- A logout request that has not left by then is stopped. Otherwise it could end the session of whoever signs in next.
- A renewal that is still waiting is let go, as if it was refused. Otherwise supabase-js keeps waiting for it, and nothing syncs for the next person who signs in.
- `src/composables/useAuth.ts`: `signOut()` uses it. A late event no longer changes whether the person signed out themselves, also not in the sign-in log.
- `src/composables/useLists.ts`: when the storage refuses, clearing the lists no longer throws, so the sign-in screen still appears.

After the fix, in the same set-up:

| Server | Session | Sign-out takes | Session on device | Next start |
| --- | --- | --- | --- | --- |
| No connection, or login server down | valid | at most 0.1 s | gone | sign-in screen |
| No connection, or login server down | expired | 3.0 s | gone | sign-in screen |
| Accepts the request, never answers | either | 3.0 s | gone | sign-in screen |
| Normal | either | at most 0.1 s, ended on the server too | gone | sign-in screen |

## Notes / Follow-ups

- Without the login server, or when it answers slower than 3 seconds, the session may not be ended on the server. It then stays valid there until it ends by itself, but nothing of it is left on this device.
- Only a renewal that is waiting for an answer at that moment is let go. If supabase-js is between two attempts, and the next attempt then hangs, whoever signs in next does not sync until that connection closes. Read from the code, not measured, and left as it is because it takes three rare things in a row.
- `flushBeforeSignOut` is unchanged. With changes in the queue, an expired session and only the login server down, it may still wait for the renewal (up to about 25 seconds) before its dialog. Read from the code, not measured.
- If the storage refuses to remove anything, the session stays on the device. The app cannot do anything about that.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** c8a693a
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/App.session.spec.ts` → ran with `npx --no-install vitest run src/App.session.spec.ts`. Result: **PASS** (44 of 44).

To check that the tests show the bug, a scratch clone of HEAD got only `signOut()` put back to `supabase?.auth.signOut()`. The `uitloggen (LST-0133)` block then gave 18 failed and 3 passed: session keys stay on the device, and sign-out takes 25 400 ms or more than 90 000 ms instead of at most 3 000 ms. The same block at the base (3534b30) also gave 18 failed.

Full suite at HEAD: 1308 of 1308 passed. `vue-tsc --noEmit -p tsconfig.app.json`: no errors. Not tried on a real server.

### Regression scan

| File | Change | Note |
|------|--------|------|
| src/lib/supabase.ts (`endSession`) | OK | 3 s limit, then removes only the session keys. Late renewal and late logout are covered by tests. |
| src/lib/supabase.ts (`clearStoredSession`) | MINOR | When the app removes the session itself, supabase-js does not tell other open tabs (web only). Read from the code, not tested. |
| src/composables/useAuth.ts (`signOut`, listener) | OK | `AccountMenu.vue` is the only caller; no direct `supabase.auth.signOut()` elsewhere in `src`. |
| src/composables/useLists.ts (`reset`) | OK | The new empty `catch` only covers clearing stored lists when the storage refuses; explained in Fix. |
| src/App.vue, src/composables/useSync.ts | OK | `resumeSync` belongs to LST-0132. |
| src/App.signout.spec.ts, useAuth.spec.ts, supabase.spec.ts | OK | Mocks and tests added; no test removed or weakened. |

### Required fixes before PR

None.
