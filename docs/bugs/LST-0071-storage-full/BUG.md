# LST-0071: A full local storage fails without a message

**Date:** 2026-12-30
**Issue:** LST-0071 (Kendo tinkerberg, Lijsten)
**Status:** Verified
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
- A refused title is retried on Enter, and on blur once typing has removed the line, even when the text is the same again, because the
  browser fires no `change` then. `renameItem` skips an unchanged text, so leaving an untouched item
  shows no message.
- `src/components/ui/UiFieldError.vue`: the red line under a field as one primitive. It replaces the
  loose markup in eight components.
- `src/components/ui/UiBanner.vue`: the existing green banner as a primitive, plus a red tone. The
  green look is unchanged. `w-max` is on the red tone only: at 360 px it would change the green
  banner from 180×58 to 204×40 px.

## Verification

**Verified:** 2026-12-30 by bug-fix-verifier
**Reviewed against commit:** 52088e1
**Score:** 9 / 10
**Verdict:** PASS

### Reproduction

**Failing test (3a):** `src/App.storage.spec.ts` → ran with `npx vitest run src/App.storage.spec.ts`. Result: **PASS** (28 of 28).

The same spec against an export of `origin/development` (c61e9ee, in the scratchpad): 26 of 28 **failed**, so the spec does show the bug.

Also on HEAD: `npx vitest run` 1082 tests passed; `typecheck`, `lint` and `format:check` clean. The by-hand step in a browser was not run.

### Regression scan

Shipping code changed since 5d120e7:

| File | Change | Note |
|------|--------|------|
| src/components/EditableTitle.vue | OK | `unsaved` keeps a refused title until it is saved, and retries on Enter or blur. A second save of the same title is a no-op in `renameList`. |
| src/components/ListDetailView.vue | OK | `commitEdit` uses `cancelEdit`, so a successful retry also clears the line. |
| src/composables/useLists.ts | OK | `renameItem` skips an unchanged text, as `renameList` does. Covered by a test. |

No tests removed or weakened since 5d120e7, no `[DEBUG-` lines.

### Required fixes before PR

None.

## Notes / Follow-ups

- **Restart without network after "queue saved, cache full":** the change is on screen until the app
  restarts. `hydrate` reads only the cache, so the old state shows until a sync succeeds. The
  operation is still in the queue and is sent. But `item.update` and `task.update` send the whole
  object: a new change to the same item or task before that sync is built on the old state and
  overwrites the queued one (rename, restart, tick: the rename is lost). Older than this branch, not
  fixed here.
- **Task lists on a full storage:** `useTodoLists.pullFromServer` writes the cache before it sets
  `todoListsKnown`. With no task lists stored yet and none on the server, the overview stays on
  `Takenlijsten ophalen…`. Older than this branch, not fixed here.
- **One lost tap:** if the tap that leaves a rename field is also the one that fails, the new line moves
  the page 35 to 44 px between press and release (measured at 360 px). The browser then sends the
  click to the container, never to another button, and a second tap works.
- A pull that cannot store its result on a full storage still shows the general sync error
  (`Synchronisatie mislukt. Probeer het opnieuw.`). Not changed here.
- Two different changes can each show their own message: a line under a field and, after a failed
  tick, the banner.
- Freeing up space is out of scope.
