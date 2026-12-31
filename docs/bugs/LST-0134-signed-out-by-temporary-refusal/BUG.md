# LST-0134: A temporary refusal while renewing the session signs the person out

**Date:** 2026-12-31
**Issue:** LST-0134 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

The app renews an expired session. The login server answers that there are too many requests, or a Wi-Fi network answers with its own sign-in page. Expected: the person stays signed in and the app tries again later. Actual: the session is removed and the sign-in screen appears.

## Reproduction Steps

**Failing test (3a):** `src/lib/supabase.spec.ts`, "een geweigerde verversing (LST-0134)"
Run with: `npx --no-install vitest run src/lib/supabase.spec.ts`

It starts the real client with an expired session and a fake `fetch`. Without the rule the session is gone after a 408, 409, 425, 429, 507 or 511, and after a 4xx with a web page, plain text, no body or a broken body. A 500 keeps it. `src/App.session.spec.ts` ("te druk") shows the same with the whole app.

## Root Cause

supabase-js 2.120.0 repeats a renewal only after a network error, most 5xx answers and an unreadable success. It treats every other error as a refusal and removes the session (`_callRefreshToken` in `GoTrueClient.js`). The app passed all answers on unchanged.

## Chosen Approach

Only a 4xx with a JSON answer ends the session, except 408, 409, 425 and 429. Everything else that is not a success counts as temporary. Approved by the commander on 2026-12-31.

## Fix

`fetchWithSession` in `src/lib/supabase.ts` looks at the answer to a renewal (`grant_type=refresh_token` on our own login server) and passes a 503 to supabase-js when it is not a real refusal. It reads a copy, so supabase-js can still read the answer. The abort signal goes along unchanged. Signing in with a password keeps its own answers.

## Notes / Follow-ups

- 409 is on the list because the login server is thought to use it for too many renewals at the same time. That is not verified. If it is wrong, little happens: a session that really ended with a 409 stays on the device and its renewals keep failing, but nothing reaches the database without a valid session, and signing out still works.
- With a constant 429 the app sends 8 requests in 25 seconds, then pauses for 60 seconds, and repeats that: 165 requests in 30 minutes. It already did this for a 5xx.
- A body that never arrives keeps the session, but that renewal then waits as long as the connection stays open, as it did before.
- A Wi-Fi page with a 200 already counted as temporary in supabase-js. A 200 with JSON but without a session still ends the session; the rule only looks at answers that are not a success.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** c8a693a
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/lib/supabase.spec.ts` -> ran with `npx --no-install vitest run src/lib/supabase.spec.ts`. Result: **PASS**.

```
 Test Files  1 passed (1)
      Tests  56 passed (56)
```

`src/App.session.spec.ts` also passes (44 of 44).

Counter-check in a scratch clone at c8a693a with only the refusal rule in `renew()` switched off (every answer passed on unchanged):

- `supabase.spec.ts`: 12 failed, 44 passed. The failures are "de sessie blijft staan" for 408, 409, 425, 429, 507, a web page on 400, 403, 404 and 511, and a 400 with no body, plain text or a broken body.
- `App.session.spec.ts`: 2 failed, 42 passed, both "te druk" (one shows `inlogscherm` instead of `overzicht`).

So the tests depend on the rule, and the defect no longer reproduces with it. The full suite on the unchanged clone passes (1308 of 1308), and `vue-tsc --noEmit -p tsconfig.app.json` is clean.

### Regression scan

| File | Change | Note |
|------|--------|------|
| src/lib/supabase.ts (`isRefusal`, `renew`) | OK | Only `grant_type=refresh_token` on the project's login server is rewritten. A 4xx JSON refusal and a success pass through unchanged; password sign-in keeps its own answers. Matches the behaviour of auth-js 2.120.0, which retries a 503. |
| src/lib/supabase.ts, src/composables/useAuth.ts, useSync.ts, useLists.ts, src/App.vue | OK | Belong to LST-0132 and LST-0133; those have their own verifiers. No empty catch around the LST-0134 fix site and no debug logging seen. |
| src/App.signout.spec.ts, src/composables/useAuth.spec.ts, src/lib/supabase.spec.ts | OK | Mocks extended and tests added; no test of behaviour removed or weakened (`load` helper only moved). |

Not verified: behaviour against the real login server (including whether it uses 409 for concurrent renewals, as the Notes already say) and the request counts in the Notes.

### Required fixes before PR

None.
