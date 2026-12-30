# LST-0071: A full local storage fails without a message

**Date:** 2026-12-30
**Issue:** LST-0071 (Kendo tinkerberg, Lijsten)
**Status:** Fixing
**Source:** Found while working on LST-0058

## Problem

With `localStorage` full, every change to a list, item, task list or task throws a
`QuotaExceededError` out of the UI handler. Nothing catches it: the change does not happen and
the person sees nothing. Expected: a message saying that the change was not saved.

## Reproduction Steps

**Failing tests (3a):** `src/App.storage.spec.ts`. It mounts the real app and pages and makes
`Storage.prototype.setItem` throw a `QuotaExceededError` for chosen keys.

```
npx vitest run src/App.storage.spec.ts
```

To see the bug, run the spec against the shipping code of `origin/development`.

By hand: open a list, paste this in the console, then tick an item. Nothing happens.

```js
const set = Storage.prototype.setItem;
Storage.prototype.setItem = function (key, value) {
  if (/queue/.test(key)) throw new DOMException("full", "QuotaExceededError");
  return set.call(this, key, value);
};
```

## Root Cause

Line numbers are those of `origin/development` (c61e9ee).

Every mutation writes the outbox first (`useLists.ts:86`, `useTasks.ts:120`,
`useTodoLists.ts:79`). Since LST-0058 that write throws when storage is full, before anything in
memory changes. That keeps the state correct, but no caller handles the error: `storage.ts`
passes the browser's exception on as it is, and neither the pages, `App.vue` nor the `window`
listeners of `useDragMove.ts:165` catch it.

A second path gives a wrong signal: when the queue write succeeds and the cache write after it
fails (`useLists.ts:93`, `useTasks.ts:126`, `useTodoLists.ts:86`), the handler throws although the
change is saved and will be sent.

## Chosen Approach

One typed error in `storage.ts`, caught by type only. The red line under the field for typed
changes, one red banner for the rest (user decision d5, 2026-12-30; approved 2026-12-30).

## Fix

- `src/lib/storage.ts`: `StorageFullError` for both browser names, and `storageWasFull(action)`,
  which catches only that error.
- `useLists`, `useTasks`, `useTodoLists`: a full storage on the cache or the remembered page is
  silent. The queue write still throws.
- `src/composables/useStorageNotice.ts`: the banner's 5 seconds, and `fieldResult`, which turns the
  error into the `{ ok: false, error }` the add forms already show.
- `src/App.vue`: `onErrorCaptured` shows the banner for this error only. `useDragMove.ts` and the
  two delete dialogs catch it themselves.
- The three rename fields (both titles, an item) keep the typed text with the line under it. If the
  page or the edit closes while the line shows, the banner takes over.
- `src/components/ui/UiBanner.vue`: the existing green banner as a primitive, plus a red tone. The
  green look is unchanged. `w-max` is on the red tone only: at 360 px it would change the green
  banner from 180×58 to 204×40 px.

## Verification

## Notes / Follow-ups

- **Restart without network after "queue saved, cache full":** the change is on screen until the app
  restarts. `hydrate` reads only the cache, so the old state shows until a sync succeeds. The
  operation is still in the queue, so nothing is lost. Not fixed here.
- A pull that cannot store its result on a full storage still shows the general sync error
  (`Synchronisatie mislukt. Probeer het opnieuw.`). Not changed here.
- Two different changes can each show their own message: a line under a field and, after a failed
  tick, the banner.
- Freeing up space is out of scope.
