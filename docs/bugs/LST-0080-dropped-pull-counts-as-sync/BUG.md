# LST-0080: A pull that is thrown away still counts as a sync

**Date:** 2026-12-31
**Issue:** LST-0080 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

When something changes on the device while a pull is running, the pull throws its answer away. That is right: an older answer must never overwrite a local change. But the sync then counts as a success: it records a new sync time although nothing came in, and nothing fetches the data later. It stays away until the next full sync: a tap on the pill, a swipe, a restart, or a return to the app (which skips the pull for 30 seconds after the last full sync).

## Reproduction Steps

**Failing test (3a):** `src/composables/useSync.dropped.spec.ts`
Run with: `npx vitest run src/composables/useSync.dropped.spec.ts`

The spec uses the real `useSync`, `useLists`, `useTasks` and `useTodoLists` against the fake server. The server holds newer titles than the device, and a local change is made while it answers the lists, tasks or task lists request. On the unfixed code 6 of the 7 tests fail (three times a new sync time, three times data that never comes in). The control without a local change passes.

## Root Cause

- **No signal.** `pullFromServer` returns `null` both for "came in" and for "thrown away" (`useLists.ts:177` and `:185`, `useTasks.ts:529` and `:539`, `useTodoLists.ts:190` and `:203`). `doSync` (`useSync.ts:548`) reads `null` as success and calls `markSynced`.
- **The time is recorded before the pull too.** `doFlush` (`useSync.ts:438`) calls `markSynced` for every clean flush, also when the outbox was empty and nothing was sent. In a full sync that is before the pull starts, so skipping only the call in `doSync` would leave a new time.
- **Nothing catches up.** The local change plans a flush (`scheduleFlush`), and a flush only sends. No code remembers that a pull is still owed.

## Chosen Approach

**A, a quiet catch-up pull** (approved by the commander, 2026-12-31): `useSync` remembers that a pull is owed and does it right after the next planned send, without the spinner. If nothing is waiting to be sent it uses the same 30 s timer.

Alternatives, not chosen because both are visible (a longer spinner):

- **B:** turn the planned send into a normal full sync. Less code, but it also retries parked changes.
- **C:** retry at once inside the same sync. The new change would have to be sent first, which breaks the 30 s rule, and it needs a cap.

Also decided by the commander, 2026-12-31: a real error in the catch-up pull turns the pill red like any failed pull. The automatic sync on returning to the app can already do that without a tap, so it is no new state.

Conditions on the approval, each with a spec: the owed pull ends when everything has come in; signing out or another account clears it and its timer; offline makes no attempt and it is done when the connection is back; at most one catch-up per timer round; the sync time stays old until everything has come in; the owed pull never shows as a waiting change; a failed send leaves it owed, without a loop of its own.

## Fix

- `types/sync.ts`: `PULL_DROPPED`, the separate result of a pull that was thrown away or not started because something was queued. The pulls in `useLists`, `useTasks` and `useTodoLists` return it instead of `null`.
- `useSync.ts`: `owedPulls` holds the queues whose pull is still owed. `runPulls` (shared by the full sync and the catch-up) keeps it up to date. `flushAndCatchUp` replaces the bare `runFlush` in the timer, the retry, the `online` event and `flushNow`, and starts `catchUp` after a send that went well. `planCatchUp` sets the timer when the change that caused the drop planned none.
- The sync time: a full sync records it after the pulls and only when nothing is owed. A send on its own records none while a pull is owed. `flushOutbox` writes a time in the stored sync meta by itself and was not to be touched, so `keepSyncedAt` puts the old one back.
- A change made while a full sync is still sending skips the pull with the same result (time recorded, nothing fetched). It is the same defect, so it is owed too (`overtaken`).
- A tap during a catch-up pull shows the spinner at once, waits for that pull and then runs the normal full sync.

## Verification

## Notes / Follow-ups

- **Separate bug, not fixed here:** signing in on another account while the previous account's sync is still running joins that old sync (`syncInFlight` is not reset in `bindSyncUser`), so nothing is fetched for the new account until the next sync. Shown with a throwaway spec, on the base branch too.
- **Unchanged:** a send with an empty outbox (app to the background, back online) still records a new time when no pull is owed.
- **Unchanged:** the owed pull is kept per tab and in memory. After a restart the app does a full sync anyway.
