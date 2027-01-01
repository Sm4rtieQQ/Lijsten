# LST-0132: Starting with an expired session and no login server shows the sign-in screen

**Date:** 2026-12-31
**Issue:** LST-0132 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

The app starts while the stored session has expired and the login server does not answer: no connection at all, or only the login server down. Nobody has signed out. Expected: the lists and tasks on the device, as with a session that has not expired. Actual: about 25 seconds of loading, then the sign-in screen.

## Reproduction Steps

**Failing test (3a):** `src/App.session.spec.ts`
Run with: `npx --no-install vitest run src/App.session.spec.ts`

It uses the real `App.vue`, sync and supabase-js (2.120.0); only `fetch` is fake. A start loads all modules again on the same storage. Measured before the fix, in simulated time:

| Server | Session not expired | Session expired |
| --- | --- | --- |
| No connection | 3.0 s, overview | 25.4 s, sign-in screen |
| Only the login server down | 0.4 s, overview | 25.4 s, sign-in screen |

`useAuth.ts` and `App.vue` are the same on `origin/development`, so the bug is there too. Not tried on a real server.

## Root Cause

`init()` (`src/composables/useAuth.ts:199`) waits for `getSession()` before the loading screen may go. With an expired session supabase-js first renews it, and repeats that for about 25 seconds on a temporary error.

After that it reports no session, with an error, and sends `INITIAL_SESSION` without a session. The stored session stays. `useAuth.ts:194` and `:200` read both as "signed out" and clear `user`. Only `SIGNED_OUT`, or nothing left in storage, means that the session has ended.

## Chosen Approach

At the start, take the person from the session stored on this device. Only `SIGNED_OUT`, or no readable session, means signed out. Approved by the commander on 2026-12-31.

## Fix

- `src/lib/supabase.ts`: `storedUser()` reads the person from the stored session, also when it has expired. No session, or one that cannot be read or is incomplete, gives nobody.
- `src/composables/useAuth.ts`: `init()` uses it before asking supabase-js, so the loading screen no longer waits. An event or answer without a session no longer clears the person while the session is still stored.
- The message about an e-mail link that does not work is kept until supabase-js has confirmed the session. If the login server refuses the session, the sign-in screen still shows it.
- `src/composables/useSync.ts`, `src/App.vue`: when the session has been renewed (`TOKEN_REFRESHED`), `resumeSync()` fetches what is still open, once. With nothing open it does nothing.

After the fix, in the same set-up: 3.0 s without a connection and 0.4 s with only the login server down, both the overview.

The app gives supabase-js its storage key and storage itself now, because every public function of supabase-js first waits for the renewal. The key is the one supabase-js already made, so nobody is signed out by the update. `src/lib/supabase.spec.ts` stores a session with a client without the option and reads it with the app's client, so it fails when an update changes the key or the shape.

## Notes / Follow-ups

- An e-mail link opened without a connection, with an expired session on the device: the lists show and the link does nothing visible, as already happens with a valid session. Before, the sign-in screen came after 25 seconds, with a message about the link. That message now only shows if the session turns out to have ended.
- An empty 404 or 200 from the database counts as sent and as an empty fetch. That was already so; reported to the commander, not changed here.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** c8a693a
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/App.session.spec.ts` -> ran with `npx --no-install vitest run src/App.session.spec.ts src/lib/supabase.spec.ts`. Result: **PASS**.

```
 Test Files  2 passed (2)
      Tests  100 passed (100)
```

Without the fix (scratch clone at base `3534b30` with the spec from `c8a693a`, `-t "LST-0132"`): **FAIL**, 9 failed, 8 passed, 27 skipped. This includes `expected 25400 to be less than or equal to 3000` and `expected 'inlogscherm' to be 'overzicht'`, which matches the Problem section. The scratch clone has been removed.

Full suite at HEAD: 92 files, 1308 tests passed. `vue-tsc --noEmit -p tsconfig.app.json`: no errors.

Not covered: a real server or device. `fetch` is fake and time is simulated.

### Regression scan

| File | Change | Note |
|------|--------|------|
| src/composables/useAuth.ts | OK | The person comes from storage before `getSession()`; `SIGNED_OUT` or empty storage still signs out. The sign-out changes belong to LST-0133. |
| src/lib/supabase.ts | OK | `storedUser()` rejects missing, unreadable and incomplete sessions. Same storage key, guarded by `supabase.spec.ts`. The `endSession` and refresh handling belong to LST-0133 and LST-0134. |
| src/composables/useSync.ts, src/App.vue | OK | `resumeSync()` runs on `TOKEN_REFRESHED` and does nothing without an open pull. |
| src/composables/useLists.ts | OK | The `try/catch` around `clearUserData` swallows a storage error on purpose, with a comment (LST-0133), so that sign-out continues. It is not around this fix. |
| src/App.signout.spec.ts, src/composables/useAuth.spec.ts | OK | Only mocks added; no test removed or weakened. |
| AGENTS.md, CHANGELOG.md | OK | Describe the behaviour of the fix. |

### Required fixes before PR

None.
