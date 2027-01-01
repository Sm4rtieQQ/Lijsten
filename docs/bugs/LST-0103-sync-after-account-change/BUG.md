# LST-0103: Signing in with another account during a running sync brings nothing in

**Date:** 2026-12-31
**Issues:** LST-0103, with LST-0128 (the rest of the queue leaves with another session) and LST-0126 (the unexpected error is logged) (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

A sync of account A is running. Sign out and sign in with B before it ends: B gets no sync of its own. The pill is green, but nothing of B comes in until the next sync. The same goes for a plain send: a change of B waits for the next send. Expected: B is synced right away, and nothing of A ends up with B or the other way round.

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.account.spec.ts`
Run with: `npx --no-install vitest run src/composables/useSync.account.spec.ts`

The specs for the defect fail on the base (`5b6576d`). The same-account spec, and the ones under "een item dat al onderweg was" where the item was changed before the switch, guard behaviour that must stay. The first and six of those eight pass there too.

## Root Cause

`syncInFlight` and `flushInFlight` in `src/composables/useSync.ts` have no owner, and `bindSyncUser` leaves them alone. `syncWithServer` and `runFlush` hand a caller the running promise, also when it belongs to the previous account. That run stops itself at its `boundUser !== userId` checks, so nothing runs for B.

Those checks compare the user id. After A, B and back to A the id is the same again, so an old run would pass them.

**The rest of A's queue:** `flushOutbox` in `src/lib/sync.ts` does not know that the account changed and goes on with the next batch. supabase-js attaches the session when a request starts, so that batch leaves with the session of B, or with none. The server then refuses a new row, and an update or delete matches nothing without an error. The latter counts as sent and leaves A's queue: A's change is lost if the queue was kept (a session that ended without the user signing out).

The answer to a request that was already on its way has the same problem. When an expired session cannot be renewed, supabase-js removes it inside the request itself (`getSession` in `fetchWithAuth`), reports `SIGNED_OUT` and still sends the request, with the public key only. An update then matches nothing and the server answers without an error.

This follows from the policies in `supabase/schema.sql` and the installed supabase-js. It was not tried on a real server.

## Chosen Approach

A run belongs to one sign-in, counted by a number that goes up on every real change of account. The new account starts its own runs; an old run stops at its next check and touches nothing. Approved by the commander on 2026-12-31, LST-0128 included.

## Fix

- `useSync.ts`: `bindSyncUser` raises `signIns` when the account really changes and lets go of the running send and full sync. Every check after an `await` now asks `currentSignIn()` instead of comparing the user id. `flushing` and `syncing` replace `flushingFor` and `syncingFor`: they always belong to the current sign-in.
- `sync.ts`: `flushOutbox` takes `isCurrent`. It is asked right before a write request starts, also after waiting for the previous one, and again when the answer is in. After a change the run stops: nothing more leaves, and that answer does not count. One exception: a create that arrived, or may have, see below.
- `useSync.ts`, `running`: a new run of an account first waits for the previous run of that same account in this tab. Web Locks already does that; the lease (browsers without Web Locks) lets the same tab through.
- `doFlush` logs the kind of an unexpected error in development (LST-0126). Only the kind: a message can hold content of the user.

**What happens to a request of A that is on its way:**

- B's own sync starts right away. Fetching runs next to it; B's first write waits until A's request has stopped (at most 10 s, AGENTS.md §7.3). B's spinner runs during that wait.
- An update, delete or reorder stays in A's queue without an attempt, a backoff, an error or a sync time. If the queue is kept, it is sent again at A's next sign-in, with the same result.
- A create that succeeded leaves A's queue. If it stayed as "never tried", `compactOutbox` would fold a later edit into it, or drop it together with a later delete; the server ignores the repeated create, so that edit or delete was lost. The insert policies refuse a create without its own session, so one that succeeded certainly arrived.
- A create that was sent and got no answer (timeout, connection lost) may have arrived. It stays in A's queue as a failed attempt, exactly as without a change of account, so a later edit is not folded into it. A create that was never sent gets no attempt.
- The branch review found both cases, and the one under "Back to A", in earlier versions of this fix.
- If A signed out themselves, the queue was already cleared and stays cleared.
- Back to A: the new run waits until A's old run has ended, before it reads the queue. So nothing goes out twice at the same time, and an edit is not folded into a create that is still on its way.
- The same account again (`SIGNED_IN` or `TOKEN_REFRESHED` on return to the app) is not a change: the running sync goes on and no second one starts.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** d24d016
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useSync.account.spec.ts` -> ran with `npx --no-install vitest run` together with the dropped and park specs. Result: **PASS**.

```
 Test Files  3 passed (3)
      Tests  136 passed (136)
```

Cross-checks on the account spec (20 tests) in a scratch copy:

- With `useSync.ts` and `sync.ts` of `5b6576d`: 15 fail, 5 pass (the same-account guard and four "item dat al onderweg was" cases).
- With `useSync.ts` of `ceb37bd`: both "terug naar hetzelfde account vóór het antwoord" cases fail (edit and delete). This is the lease case of the earlier pass; it passes on HEAD, so it is gone.
- With `sync.ts` of `ceb37bd`: both "er komt geen antwoord" cases fail; they pass on HEAD.

Full suite on d24d016: 1181 tests passed (reported by the caller, not rerun).

**Added after this pass** (`f180141`, specs and the fake server only): two cases in which the connection drops, which supabase-js reports as an error without a code. Both fail when that error does not count as "no answer". The account spec now has 22 tests, 15 of which fail on `5b6576d`; the full suite has 1183, all passing.

### Regression scan

| File | Change | Note |
|------|--------|------|
| src/composables/useSync.ts (`running`) | OK | A new run waits for the previous run of the same account only; another account does not wait. No run calls `lockedFlush` from inside itself, so it cannot wait on itself. |
| src/lib/sync.ts (`unanswered`, `stopped`) | OK | Set only when the request was sent and the error has no code, as the installed postgrest-js reports network errors (read in its source). A request that never left gets no attempt. |
| src/composables/useSync.account.spec.ts | OK | Cases added and one stricter assertion; nothing weakened. |
| AGENTS.md, BUG.md | OK | Match the code; the reorder sentence no longer splits the one about the next sign-in. |

### Required fixes before PR

None. The session behaviour of supabase-js against a real server was not tried; the specs use a fake client.

## Notes / Follow-ups

- **Sent again after a later change elsewhere:** if A changes the same thing on another device before signing in here again, the repeated older change wins. That already holds for every change that waits in a queue; the alternative is losing it without a trace.
- **Small gap:** supabase-js reads the session after our last check, so a request can still start with another session or none. Its answer is then not counted, so nothing is lost. With B's session the server refuses A's rows, so nothing reaches B's data.
- **Reorder without the SQL functions:** the call to the function and the fallback, one update per row, count as one write, and only its start is checked. After a change during that write the updates still leave. The server lets them match only rows of whoever is signed in, and their answers do not count.
- **A create with an error answer:** after a change of account it stays without an attempt. The database refused it, so the row is not there and a later edit may be folded into it.
