# LST-0127: With a full storage, new lists can show in another order after a restart without a connection

**Date:** 2026-12-31
**Issue:** LST-0127 (Kendo tinkerberg, Lijsten)
**Status:** Diagnosed

## Problem

The storage is almost full and the local copy is behind. Someone makes three new lists: 41, 42 and 43. The server
refuses 42 and accepts the other two. After a restart without a connection the lists show as 42, 43, 41 instead of
43, 42, 41, until the next fetch. Task lists do the same. Nothing is lost; only the order is wrong.

## Reproduction Steps

**Failing test (3a):** `src/composables/orderAfterRestart.spec.ts`
Run with: `npx --no-install vitest run src/composables/orderAfterRestart.spec.ts`

On the base, 6 of the 10 tests fail: for lists and for task lists, a refused first list, a refused middle list, and
two refused out of five. A refused last list is already right, because it belongs on top.

## Root Cause

A sent change leaves the queue and goes into the local copy. If the copy does not fit together with everything that
still waits, only the sent rows are saved (`saveLeaving` in `src/lib/sentCopy.ts`): 43, 41. The refused 42 is then only
in the queue. At the start the queue is replayed over the copy, and `replayLists` and `replayTodoLists`
(`src/lib/replayQueue.ts`) always put a list that is not in the copy at the front. That is right only while no newer
list has left the queue before it.

**List items** are not affected: `putItem` puts them back by `position`. **Tasks** are not affected on screen: the
array order differs, but every view sorts by `position` (`src/lib/taskSelectors.ts`).

## Chosen Approach

## Fix

## Verification

## Notes / Follow-ups
