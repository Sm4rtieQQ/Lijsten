# LST-0054: Sync error: client ids are not UUIDs outside a secure context

**Date:** 2026-12-08
**Issue:** LST-0054 (Kendo tinkerberg, Lijsten)
**Status:** Fixing

## Problem

Adding a task list and tasks on the LAN preview (`http://192.168.178.208:4180/`, a production build of `d90542c` against the live Supabase project) shows a sync error. Supabase answers the INSERT into `todo_lists` with `invalid input syntax for type uuid: "1796726846955-qzucqr43"` (`22P02`). Lists and items made there fail the same way.

## Reproduction Steps

**Failing tests:** `src/lib/utils.spec.ts` (`geeft ook zonder randomUUID (insecure context) een UUID v4`) and `src/lib/idMigration.spec.ts`.
Run with: `npx vitest run src/lib/utils.spec.ts src/lib/idMigration.spec.ts`

Before the fix, `createId()` with `crypto.randomUUID` removed returned `<Date.now()>-<8 base36 chars>`, which fails the UUID v4 check; a queued `todo_list.create` with such an id gets `22P02` from the fake server in strict mode (`rejectNonUuidIds`), like Postgres.

## Root Cause

`createId()` in `src/lib/utils.ts` used `crypto.randomUUID()` and otherwise fell back to `${Date.now()}-${random}`. `randomUUID` exists only in a secure context (https or localhost); a plain-http LAN page is not one. Every id column (`lists`, `list_items`, `todo_lists`, `tasks`) is `uuid`, so the server rejected every row created there. The rejection is a permanent error class (`22`), so after three tries the operation was parked and the rows stayed local only.

Why the specs and the fake did not catch it: jsdom/Node always have `randomUUID`, and the fake Supabase accepted any string id.

`opId` (outbox operation id) is local only (a `Set` key in `lib/sync.ts`, never sent), so it does not need to be a UUID.

## Chosen Approach

Commander approved (2026-12-08): always generate a UUID v4, and repair devices that already hold non-UUID ids with a one-time local migration on bind. The bad rows never reached the server, so the repair is local only.

## Fix

- `lib/utils.ts`: `createId()` keeps `randomUUID` when present, else builds a v4 UUID from `crypto.getRandomValues` (works in insecure contexts). New `isUuid()`.
- `lib/idMigration.ts`: `migrateLocalIds(userId, backend)` collects every non-UUID entity id in the lists, tasks and todo-lists caches, both outbox queues and the stored view, maps each to a new UUID, and rewrites every reference (`id`, `listId`, `itemId`, `taskId`, `todoListId` and the id arrays) with that one map. Rewritten queue entries get a fresh attempt state (unparked); other entries, including parked ones with another cause, are untouched. Idempotent; missing or corrupt keys are skipped; all values are computed before any write, only changed keys are written, and the write is all or nothing (a failing `setItem`, e.g. quota, restores the keys already written, so a rerun never pairs two different maps).
- `composables/useSync.ts`: `bindSyncUser(userId)` runs the migration first, before any cache or queue is read (best effort: a storage error does not break binding).
- `lib/testing/fakeSupabase.ts`: opt-in `rejectNonUuidIds` returns `22P02` for a non-UUID `id`/`*_id` on insert/upsert and in `reorder_*` id arrays. Opt-in because older specs use ids like `"L1"`; a later issue can flip the default.
- `useSync.tasks.spec.ts` uses UUID ids now (it binds a user over real storage, so the migration would rewrite `"A"`/`"L1"`).

## Verification

- `npx vitest run` — all specs pass, including the new ones.
- `bug-fix-verifier`: PASS (9/10). The new specs fail on the base `createId` and pass on the fix; full suite and typecheck green.
- Bonus after merge: open the re-served LAN build in headless Chromium and confirm `createId` returns UUIDs there.
