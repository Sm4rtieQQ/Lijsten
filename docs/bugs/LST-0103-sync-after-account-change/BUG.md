# LST-0103: Signing in with another account during a running sync brings nothing in

**Date:** 2026-12-31
**Issues:** LST-0103, with LST-0128 (the rest of the queue leaves with another session) and LST-0126 (the unexpected error is logged) (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

A sync of account A is running. Sign out and sign in with B before it ends: B gets no sync of its own. The pill is green, but nothing of B comes in until the next sync. The same goes for a plain send: a change of B waits for the next send. Expected: B is synced right away, and nothing of A ends up with B or the other way round.

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.account.spec.ts`
Run with: `npx --no-install vitest run src/composables/useSync.account.spec.ts`

The specs for the defect fail on the base (`5b6576d`). The one that binds the same account again guards existing behaviour and passes there too.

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
- `sync.ts`: `flushOutbox` takes `isCurrent`. It is asked right before a write request starts, also after waiting for the previous one, and again when the answer is in. After a change the run stops: nothing more leaves, and that answer does not count.
- `doFlush` logs the kind of an unexpected error in development (LST-0126). Only the kind: a message can hold content of the user.

**What happens to a request of A that is on its way:**

- B's own sync starts right away. Fetching runs next to it; B's first write waits until A's request has stopped (at most 10 s, AGENTS.md §7.3). B's spinner runs during that wait.
- A's change stays in A's queue without an attempt, a backoff, an error or a sync time. If the queue is kept, it is sent again at A's next sign-in. A create that did arrive is ignored as a duplicate; an update or delete gives the same result again. If A signed out themselves, the queue was already cleared and stays cleared.
- Back to A: the new run waits for the old write, so nothing goes out twice at the same time.
- The same account again (`SIGNED_IN` or `TOKEN_REFRESHED` on return to the app) is not a change: the running sync goes on and no second one starts.

## Verification

## Notes / Follow-ups

- **Sent again after a later change elsewhere:** if A changes the same thing on another device before signing in here again, the repeated older change wins. That already holds for every change that waits in a queue; the alternative is losing it without a trace.
- **Small gap:** supabase-js reads the session after our last check, so a request can still start with another session or none. Its answer is then not counted, so nothing is lost. With B's session the server refuses A's rows, so nothing reaches B's data.
- **Reorder without the SQL functions:** the fallback sends one update per row inside one write, and only the first is checked. Their answers do not count either.
- **Web Locks or lease:** with Web Locks the new run of A waits for the old one's lock. The lease lets the same tab through, and the queue of writes per client then keeps the requests one after another.
