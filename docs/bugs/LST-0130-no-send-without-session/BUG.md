# LST-0130: Without a renewable session, a change goes out with only the public key and gets lost

**Date:** 2026-12-31
**Issue:** LST-0130 (Kendo tinkerberg, Lijsten)
**Status:** Fixed

## Problem

The session has expired and must be renewed. The login server does not answer for a moment, but the database does. Nobody is signed out. Expected: changes wait in the queue and what is on the device stays. Actual:

- An update or delete leaves the queue as sent, but the server changed nothing: the change is lost.
- A new row or a new order is refused three times and gets parked, although nothing is wrong with it.
- A pull comes back empty without an error and empties the to-do lists on the device. An older day shows as an empty day.

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.session.spec.ts`
Run with: `npx --no-install vitest run src/composables/useSync.session.spec.ts`

It uses the installed supabase-js (2.120.0) and the real `lib/supabase`; only `fetch` is fake. The fake database follows the policies in `supabase/*.sql`. Without the check 19 of its 24 specs fail. The other five guard behaviour that must stay: no extra calls to the login server, a device clock that is hours ahead or behind, the 10-second timeout, and the manual retry of a parked change.

`src/lib/supabase.spec.ts` covers the check itself: which requests leave and which do not.

Not tried on a real server.

## Root Cause

supabase-js asks for the session before every request (`fetchWithAuth`, `_getSessionToken`). When the access token has expired and renewing fails with a temporary error, `getSession()` returns no session plus an error. supabase-js drops that error and sends the request with `Authorization: Bearer <public key>`. It reports no `SIGNED_OUT`.

All policies are `to authenticated`. Without a session an update, delete or select therefore matches no rows and gives no error; an insert or a reorder function gives `42501`, which `isPermanentError` counts towards parking.

The first request usually runs into our own 10-second timeout, because auth-js keeps trying for up to 30 seconds. After that auth-js remembers the failure for 60 seconds, and requests in that minute leave at once with the public key.

## Chosen Approach

One check in the `fetch` that `src/lib/supabase.ts` gives to the client. Approved by the commander on 2026-12-31.

It is the only place that every write, the per-row fallback of a reorder and every pull pass through after supabase-js has picked the session. A check before the request, in `sync.ts`, would have to ask for the session itself and could still differ from what supabase-js then sends.

## Fix

- `supabase.ts`, `fetchWithSession`: a request that does not go to `/auth/v1/` of our own Supabase URL needs an `Authorization` header with something other than the public key. Otherwise it is not sent and a `TypeError` is thrown. The start of the normalised URL is compared, so `/auth/v1/` further on in a path, or `..` in it, does not pass.
- Headers are read from an object, from `Headers` and from a `Request`; `init` wins, as in `fetch` itself. A URL or header that cannot be read throws too, so nothing is sent.
- The app already treats this error as a lost connection: no error code, so temporary. The change stays queued, is never parked and goes out by itself later. The pill is red with one of the two existing connection texts. Nobody is signed out and nothing is wiped.

**Requests that work without a session.** Checked: every use of the client in `src` (`from`, `rpc`, `auth`, `functions`, `storage`, `channel`) and every direct `fetch`.

- `sync.ts` holds all `from` and `rpc` calls (the four reorder functions). All of them are about the user's own rows and need the session.
- `useAuth.ts` (signing in, signing up, sending the confirmation again, resetting and changing the password, signing out) and `useDeepLink.ts` (`setSession`, after the link in an e-mail) only use the login server.
- No functions, storage, realtime or direct `fetch` anywhere.

**Changes parked earlier because of this bug.** A tap on the pill (`syncWithServer`) already tries parked changes again, and sends them. A spec covers it; no new code.

**Device clock.** Ahead: every change still goes out with the own session. Behind: an expired token is sent and the server refuses it with `PGRST303`; that is temporary, so the change waits and is not parked. That was already so.

## Notes / Follow-ups

- **LST-0103, small gap:** a request that starts without a session no longer leaves, also in the per-row fallback of a reorder. With the session of another account it still can; that answer does not count.
- **Not fixed here:** starting the app with an expired session while the login server cannot be reached shows the login screen. The commander files it as its own issue.
