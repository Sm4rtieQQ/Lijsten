# LST-0100 and LST-0101: sign-in texts and the missing eye button

**Date:** 2026-12-31
**Issues:** LST-0100, LST-0101 (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

- LST-0100: the e-mail confirmation screen says `uw account` and `email`. The rest of the app says `je` and `e-mail`.
- LST-0101: on the screen `Nieuw wachtwoord`, the field `Wachtwoord herhalen` has no button to show the password. The first field has one, and so do both fields on the register screen.

## Reproduction Steps

**Failing tests:** `src/components/VerifyEmailView.spec.ts` (`toont de exacte instructietekst met het e-mailadres`) and `src/components/ResetPasswordView.spec.ts` (`beide velden hebben een eigen oog-knop (LST-0101)`).
Run with: `npx vitest run src/components/VerifyEmailView.spec.ts src/components/ResetPasswordView.spec.ts`

## Root Cause

- LST-0100: the sentence in `src/components/VerifyEmailView.vue:28` was written that way, copied from the exact text in `AGENTS.md` §7.6.
- LST-0101: the repeat field in `src/components/ResetPasswordView.vue` was a plain `UiInput` with `type="password"`, not the `PasswordInput` that holds the eye button.

## Chosen Approach

Given in the issues and approved in the handoff: change only those words, and use `PasswordInput` the same way `RegisterView.vue` does.

## Fix

- `VerifyEmailView.vue`: `email` is now `e-mail`, `uw` is now `je`. `AGENTS.md` §7.6 quotes the same sentence and follows.
- `ResetPasswordView.vue`: the repeat field is a `PasswordInput` with `toggle-name="wachtwoord herhalen"`.

The other sign-in screens, `useAuth`, `errorMessages.ts` and `validation.ts` were searched for `uw`, `u` and `email` in visible text: nothing else found. The remaining hits are code, or English server errors that are only matched and never shown. The old sentence stays in the 1.3.0 changelog entry and in `docs/tasks_03.md`, which are history.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** 188168d
**Score:** 10 / 10
**Verdict:** PASS

Both specs failed before the fix and pass after it (11 tests). No regressions found in the touched files.

Looked at both screens in a headless browser at 360 px, light and dark, with made-up data and the network blocked: the new sentence shows, each eye button shows only its own field, nothing scrolls sideways.
