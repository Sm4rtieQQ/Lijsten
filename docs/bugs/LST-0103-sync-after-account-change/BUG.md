# LST-0103: Signing in with another account during a running sync brings nothing in

**Date:** 2026-12-31
**Issues:** LST-0103, with LST-0128 (the rest of the queue leaves with another session) and LST-0126 (the unexpected error is logged) (Kendo tinkerberg, Lijsten)
**Status:** Verified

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
- `sync.ts`: `flushOutbox` takes `isCurrent`. It is asked right before a write request starts, also after waiting for the previous one, and again when the answer is in. After a change the run stops: nothing more leaves, and that answer does not count. One exception: a create that succeeded counts as sent. The insert policies refuse it without its own session, so it certainly arrived.
- `doFlush` logs the kind of an unexpected error in development (LST-0126). Only the kind: a message can hold content of the user.

**What happens to a request of A that is on its way:**

- B's own sync starts right away. Fetching runs next to it; B's first write waits until A's request has stopped (at most 10 s, AGENTS.md §7.3). B's spinner runs during that wait.
- An update, delete or reorder stays in A's queue without an attempt, a backoff, an error or a sync time. If the queue is kept, it is sent again at A's next sign-in, with the same result.
- A create that succeeded leaves A's queue. If it stayed as "never tried", `compactOutbox` would fold a later edit into it, or drop it together with a later delete; the server ignores the repeated create, so that edit or delete was lost. The branch review found this in the first version of the fix. A create that failed or got no answer stays, like the others.
- If A signed out themselves, the queue was already cleared and stays cleared.
- Back to A: the new run waits for the old write, so nothing goes out twice at the same time.
- The same account again (`SIGNED_IN` or `TOKEN_REFRESHED` on return to the app) is not a change: the running sync goes on and no second one starts.

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** eb7d500
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useSync.account.spec.ts` -> ran with `npx --no-install vitest run src/composables/useSync.account.spec.ts`. Result: **PASS**.

```
 Test Files  1 passed (1)
      Tests  12 passed (12)
```

Cross-check in a scratch copy with `useSync.ts` and `sync.ts` of `5b6576d`, running the account and dropped specs: 15 failed, 104 passed. 11 of the failures are account specs (the same-account guard passes, as stated above); the other 4 are the two changed specs and the two new LST-0126 cases.

Full suite on HEAD: 89 files, 1173 tests passed. `vue-tsc -b` and `eslint src` reported nothing.

**The two changed specs in `useSync.dropped.spec.ts` are justified:**

- Switching account during a send now expects A's operation to stay queued (was: empty). This is the "answer does not count" rule under Fix.
- A, B and back to A now expects the old run to leave the spinner alone and a new sync to send the queue (was: the old spinner runs on). This follows from "a run belongs to one sign-in" under Chosen Approach. The test still checks the spinner and now also the empty queue.

During this pass `useSync.account.spec.ts` got an uncommitted edit that the verifier did not make (queue assertions now compare type, attempts and error). The results above are for eb7d500; with the edit the file also passes, 12 of 12.

### Regression scan

| File | Change | Note |
|------|--------|------|
| src/composables/useSync.ts | OK | Every former user-id check now uses `currentSignIn()`; rebinding the same account changes nothing in flight. Stale pulls after A, B, A are dropped by the existing bind tokens in `useLists`, `useTasks` and `useTodoLists`. |
| src/lib/sync.ts | OK | `isCurrent` defaults to true; batches confirmed before the switch are still removed from the queue; meta is not written after a switch. |
| src/lib/sync.ts (per-row reorder fallback) | MINOR | Later rows of the fallback can still leave after a switch. Already listed under Notes; `AGENTS.md` states "no write request leaves" without this exception. |
| src/composables/useSync.park.spec.ts | OK | `toEqual` became `toMatchObject` only because the options now carry `isCurrent`; `retryParked` is still asserted. |
| src/lib/testing/fakeSupabase.ts | OK | Test helper: adds `hold`. |
| AGENTS.md, CHANGELOG.md, LST-0121 BUG.md | OK | Match the code, apart from the note above. |

### Required fixes before PR

None. Optional: mention the per-row reorder exception in the new `AGENTS.md` bullet. The session behaviour of supabase-js against a real server was not tried (see Root Cause); the specs use a fake client.

## Notes / Follow-ups

- **Sent again after a later change elsewhere:** if A changes the same thing on another device before signing in here again, the repeated older change wins. That already holds for every change that waits in a queue; the alternative is losing it without a trace.
- **Small gap:** supabase-js reads the session after our last check, so a request can still start with another session or none. Its answer is then not counted, so nothing is lost. With B's session the server refuses A's rows, so nothing reaches B's data.
- **Reorder without the SQL functions:** the call to the function and the fallback, one update per row, count as one write, and only its start is checked. After a change during that write the updates still leave. The server lets them match only rows of whoever is signed in, and their answers do not count.
- **Web Locks or lease:** with Web Locks the new run of A waits for the old one's lock. The lease (browsers without Web Locks) lets the same tab through, and the queue of writes per client then keeps the requests one after another. When the old run ends it also removes the lease of the new one, so a second open tab could send at the same time. That needs two tabs, no Web Locks and A, B, A within seconds; nothing is built for it.
- **A create without an answer:** if the connection drops or the request times out exactly around the change of account, the create stays as "never tried" while it may have arrived. A later edit can then still be folded into it. #136 (LST-0109) marks a create before it is sent and closes this.
