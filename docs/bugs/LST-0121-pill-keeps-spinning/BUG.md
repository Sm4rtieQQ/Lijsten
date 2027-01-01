# LST-0121: The sync pill keeps spinning after a send when something still waits

**Date:** 2026-12-31
**Issue:** LST-0121, and LST-0123 with it (Kendo tinkerberg, Lijsten)
**Status:** Verified

## Problem

A plain send (not a full sync) that leaves something in the queue leaves the pill on the spinner, while nothing is running. A change made during the send: until the next send, about 30 seconds later. No `tasks` table on the server: for good, because no timer follows. While it spins, the pill can't be tapped. Expected: `In wachtrij` as soon as the send is done.

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.dropped.spec.ts`, the describe `de spinner draait alleen zolang er iets loopt (LST-0121)`, and `een volledige sync die op het slot wacht toont al de spinner (LST-0121)` in `src/composables/useSync.multitab.spec.ts`.
Run with: `npx vitest run src/composables/useSync.dropped.spec.ts src/composables/useSync.multitab.spec.ts`

## Root Cause

`refreshStatus` in `src/composables/useSync.ts` turns "something in the queue" into `syncing` as long as `flushing` is true. `doFlush` calls it inside its `try`, while `flushing` only becomes false in `finally`; after that only a cleared storage works the status out again. The same flag has no owner: after a change of account during a send, the new account gets the spinner of the old one and keeps it.

The status is also worked out halfway a full sync, because `pulling` is only true during the fetch itself. Between sending and fetching the pill therefore goes to `synced` or `error` and back, and it shows no spinner while the sync waits for the lock of another tab. And `refreshStatus` puts a failed change before a running send: a change made during a retry turns the pill red while it is still sending.

**LST-0123** (amber instead of red after an unexpected error in a full sync): the `catch` of `doFlush` set the red by hand, so the next `refreshStatus`, at the end of `doSync`, did not know about it.

## Chosen Approach

Remember who is sending and who is in a full sync, and work the status out from that, once, after the run has ended. Approved by the commander on 2026-12-31.

## Fix

All in `src/composables/useSync.ts`; no new status, text, colour, timer or send.

- `flushing` and `pulling` became `flushingFor` and `syncingFor`: the user id the run belongs to. `syncingFor` covers the whole full sync, also the wait for the catch-up fetch and for the lock.
- `refreshStatus` uses one order: offline, running, red, amber, green.
- `doFlush` works the status out in `finally`, after `flushingFor` is cleared, for every way out. `syncWithServer` does the same in its own `finally`, the only place where the spinner of a full sync stops.
- `flushCrashed` remembers an unexpected error until the next attempt or a change of account (LST-0123).
- The `online` event shows the spinner again if something is still running.

**Ways out, and what the pill shows then:**

| Way out                                        | Pill                                                           |
| ---------------------------------------------- | -------------------------------------------------------------- |
| Sent, nothing left                             | green                                                          |
| Sent, something new or a missing `tasks` table | amber                                                          |
| Failed or parked                               | red                                                            |
| Unexpected error                               | red until the next attempt                                     |
| Offline                                        | red                                                            |
| Storage cleared by another tab                 | worked out from the empty queue                                |
| Account changed                                | that of the new account; the old run no longer touches it      |
| Server never answers                           | red after the existing 10 s limit per request                  |
| Lock never released                            | a full sync sends without the lock after `LOCK_WAIT_MS` (30 s) |

**Who read the old flags:** `flushing` and `pulling` were only read by `refreshStatus`, so the longer `syncingFor` changes only what is shown. The rest hangs on other variables, which are set and cleared at the same moments as before:

- `lastFullSyncStartedAt`: the 30 s limit when returning to the app (`syncWithServerIfStale`).
- `syncInFlight`: one full sync at a time (`syncWithServer`), who writes the time (`doFlush`), and whether a catch-up fetch may start or finish (`catchUp`, `doCatchUp`).
- `catchUpInFlight`: a full sync waits for a running catch-up fetch.
- Whether a fetch starts, or its answer is dropped, follows from the queues and `owedPulls`, not from the status.

**One run at a time:** `flushInFlight` and `syncInFlight` are not reset by a change of account, so a second send or full sync never overlaps the first. An old run can therefore not clear the flag of a new one. A send and a full sync can overlap, and have a flag each. (Changed by LST-0103: a change of account now does reset both, and an old run checks that it is still the current sign-in.)

## Verification

**Verified:** 2026-12-31 by bug-fix-verifier
**Reviewed against commit:** c5064c3
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/composables/useSync.dropped.spec.ts` and `src/composables/useSync.multitab.spec.ts`, run with `npx vitest run src/composables/useSync.dropped.spec.ts src/composables/useSync.multitab.spec.ts`. Result on HEAD: **PASS**.

```
Test Files  2 passed (2)
     Tests  114 passed (114)
```

Counter-check: the same specs with the `useSync.ts` of `origin/fix/lst-0120-stored-sync-time` (scratch copy under `/tmp`) give 13 failed, 101 passed. The failures show the bug: the pill stays on `['syncing']` where `['syncing', 'pending']` is expected (LST-0121), and ends `'error', 'pending'` after an unexpected error (LST-0123). So both defects are reproduced on the old code and gone on HEAD.

Also run on HEAD: full suite 1158 passed; `vue-tsc --noEmit -p tsconfig.app.json` clean; `eslint` on `useSync*.ts` and `prettier --check` on the touched files clean. No browser check.

### Regression scan

| File                                          | Change | Note                                                                                                                                                                         |
| --------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/composables/useSync.ts`                  | OK     | `flushingFor` and `syncingFor` are cleared in `finally`, so every way out works the status out again. No error handling removed, no new catch, no debug logging.             |
| `src/composables/useSync.ts` (`flushCrashed`) | MINOR  | After an unexpected error the pill stays red until the next attempt, also if another tab empties the queue in the meantime. A retry is always planned, so it ends by itself. |
| `src/composables/useSync.dropped.spec.ts`     | OK     | Only new tests.                                                                                                                                                              |
| `src/composables/useSync.multitab.spec.ts`    | OK     | Two new tests and one import; no test removed or weakened.                                                                                                                   |
| `AGENTS.md`, `CHANGELOG.md`                   | OK     | Match the code.                                                                                                                                                              |

### Required fixes before PR

None.

## Notes / Follow-ups

- After an unexpected error the pill now also stays red when something is changed before the retry; before, that turned it amber. A failed change already worked like this.
- Unchanged: a plain send that waits for the lock of another tab shows amber, and the pill can be tapped. This only exists with two tabs open.
- LST-0103 (another account signing in during a running full sync gets nothing in) is its own issue.
