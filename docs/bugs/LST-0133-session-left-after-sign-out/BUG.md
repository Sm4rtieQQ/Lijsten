# LST-0133: Signing out without the login server leaves the session on the device

**Date:** 2026-12-31
**Issue:** LST-0133 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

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
- `flushBeforeSignOut` is unchanged. With changes in the queue, an expired session and only the login server down, it may still wait for the renewal (up to about 25 seconds) before its dialog. Read from the code, not measured.
- If the storage refuses to remove anything, the session stays on the device. The app cannot do anything about that.

## Verification
