# LST-0049: An invalid or expired email link fails silently on the login screen

**Date:** 2026-12-07
**Issue:** LST-0049 (Kendo tinkerberg, Lijsten, id 117)
**Status:** Fixing

## Problem

Opening a recovery or signup-confirmation link that no longer works (expired, already used, or malformed) does nothing visible: the app stays on the login screen with no message. The user cannot tell the link failed or what to do next. Found by LST-0048's fake-token e2e flow (`.maestro/deeplink-fake.yaml`).

## Reproduction Steps

**Failing test (3a):** `src/composables/useDeepLink.spec.ts` (the `meldt …` cases) and `src/components/LoginView.spec.ts` (`e-maillink die niet werkte`)
Run with: `npx vitest run src/composables/useDeepLink.spec.ts src/components/LoginView.spec.ts`

Before the fix, 8 `useDeepLink` specs failed (no `deepLinkProblem` state existed; `setSession` errors, missing tokens and Supabase error links were all dropped silently).

## Root Cause

`handleIncomingUrl` in `src/composables/useDeepLink.ts` returned silently on every failure path: `if (!accessToken || !refreshToken) return;`, `if (error) return;` after `setSession`, and a thrown `setSession` was not caught at all. Nothing in the auth state told `LoginView` that a link had failed. Two further cases never reached the handler: a `type=signup` link without tokens was not recognised as a link (`isSignupConfirmationUrl` requires tokens), and the real Supabase expired-link redirect (`#error=access_denied&error_code=otp_expired…`, no `type`, no tokens) matched neither URL check.

## Chosen Approach

Per the commander's decisions in the handoff: record the failed link kind in shared auth state (`deepLinkProblem`) and have `LoginView` show a fixed Dutch `role="alert"` message, plus a one-tap "Nieuwe herstellink aanvragen" for recovery links; never the raw Supabase error.

## Fix

- `lib/urlParams.ts`: new `authLinkKind(url)` returns `recovery | signup | unknown | null`, also for token-less links and Supabase error links (`error_code` / `error=access_denied`).
- `composables/useDeepLink.ts`: every failure path (error link, missing token pair, `setSession` error or throw) calls `reportLinkProblem(kind)`, which sets `deepLinkProblem` and closes the verification page (otherwise `App.vue` would show it instead of the login screen). A successful link clears the problem. `readCurrentLocation` uses `authLinkKind`, so the hash of error links is stripped from the URL bar too.
- `composables/useAuth.ts`: `deepLinkProblem` ref + `setDeepLinkProblem` (ignored while a user is signed in); cleared when a session appears and on `signOut`.
- `lib/errorMessages.ts`: `LINK_EXPIRED` = "Deze link is verlopen of al gebruikt. Vraag een nieuwe aan."
- `components/LoginView.vue`: alert `<p data-testid="auth-link-message" data-state="link-expired" data-link="<kind>" role="alert">` in the same text style as the existing auth message; for `recovery` a text button `data-testid="auth-link-retry"` that runs the existing forgot-password flow. Both clear the notice when the user logs in or asks for a reset.
- `.maestro/deeplink-fake.yaml`: asserts the message and the retry button.

## Verification

**Verified:** 2026-12-07 by bug-fix-verifier
**Reviewed against commit:** 734df5e
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useDeepLink.spec.ts` + `src/components/LoginView.spec.ts` -> ran with `npx vitest run src/composables/useDeepLink.spec.ts src/components/LoginView.spec.ts`. Result: **PASS**.

```
 Test Files  2 passed (2)
      Tests  22 passed (22)
```

The `meldt ...` cases now cover: token-less signup/recovery link, Supabase error link (`unknown`), `setSession` error, `setSession` throw, notice cleared by a later successful link, and an ordinary URL leaving the notice alone. `LoginView.spec.ts` covers the alert and the recovery-only retry button.

### Regression scan

| File                           | Change | Note                                                                                                                                                                                                |
| ------------------------------ | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| src/composables/useDeepLink.ts | OK     | Every failure path reports via `reportLinkProblem`; the new try/catch reports instead of swallowing. Success path unchanged apart from clearing the notice.                                         |
| src/lib/urlParams.ts           | OK     | `authLinkKind` is additive; `isRecoveryUrl`/`isSignupConfirmationUrl` untouched.                                                                                                                    |
| src/composables/useAuth.ts     | OK     | New ref + setter; cleared when a session appears.                                                                                                                                                   |
| src/components/LoginView.vue   | OK     | Fixed Dutch text, no raw error shown (AGENTS.md section 7.5).                                                                                                                                       |
| src/lib/errorMessages.ts:42    | MINOR  | The existing comment `Vangnet voor onbekende auth-fouten` now sits above the `LINK_EXPIRED` doc block instead of `AUTH_GENERIC_ERROR`. Move it back.                                                |
| src/**/*.spec.ts               | OK     | Removed specs (`doet niets als het tokenpaar ontbreekt`, `negeert een fout van setSession`) asserted the old silent behaviour and are replaced by stricter `meldt ...` specs; no coverage weakened. |
| .maestro/deeplink-fake.yaml    | OK     | Now asserts the message and retry button. Not executed here (needs emulator).                                                                                                                       |

No `[DEBUG-` instrumentation or `console.log` left in the diff.

### Required fixes before PR

1. (Optional, MINOR) Restore the displaced `Vangnet voor onbekende auth-fouten` comment above `AUTH_GENERIC_ERROR` in `src/lib/errorMessages.ts`.

## Notes / Follow-ups

- The recovery retry button is labelled "Nieuwe herstellink aanvragen", not "Wachtwoord vergeten?": that label already exists on the screen and a duplicate would be ambiguous for screen readers and Maestro.
- A retryable `setSession` error (`isAuthRetryableFetchError`) or a throw is reported as `network` ("Geen verbinding…"), not as expired, because the link may still be valid.
- Any link carrying `error_code`/`error=access_denied` is treated as a failed auth link, so another app firing the custom scheme can close the verification page and show the notice. UI-only, no session or data effect; accepted.
- A link opened while the Register screen is showing (`registerOpen`, local to `App.vue`) still does not reach the login screen; out of scope here.
