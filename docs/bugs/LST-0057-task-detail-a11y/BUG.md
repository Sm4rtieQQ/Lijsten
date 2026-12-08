# LST-0057: The task detail cannot be opened with a keyboard or screen reader

**Date:** 2026-12-08
**Issue:** LST-0057 (Kendo tinkerberg, Lijsten), findings I2 and I10 of the pre-1.6.0 repo review
**Status:** Fixing

## Problem

The only way to open the task detail is a tap on the task name in `TaskRow`, which is a `<span @click>` with no role, `tabindex` or key handler. Keyboard users and TalkBack users cannot reach the detail (and so cannot rename, plan or move a task). Two smaller gaps in the same two components: the name field in `TaskDetailDialog` has no `aria-invalid`/`aria-describedby` for its error (AGENTS.md §8.19 asks for it), and the `was:` / `Afgerond om` meta puts its `aria-label` on a plain `<span>`, which screen readers often ignore.

## Reproduction Steps

Path 3a plus 3c (the look must stay the same).

**Failing specs before the fix:** `src/components/TaskRow.spec.ts` (name is a `<button>`, meta is `sr-only` text) and `src/components/TaskDetailDialog.spec.ts` (`aria-invalid` + `aria-describedby` on a name error).
Run with: `npx vitest run src/components/TaskRow.spec.ts src/components/TaskDetailDialog.spec.ts`

Manual (headless Chromium, 360 px): press Tab in a task list. Before: focus goes handle, check, delete; the name is skipped and nothing opens with Enter or Space. After: handle, check, name; Enter or Space opens the detail.

## Root Cause

`src/components/TaskRow.vue` (name element) was a `<span :class="nameClasses" @click="emit('open')">`. A span is not focusable and exposes no role, so there is no keyboard or assistive-technology path to `open`. The delete and check controls are real buttons, which is why only the name was missed (`ItemRow.vue` has a separate "Item aanpassen" button).
The meta carried `:aria-label` on a `<span>`, a generic element on which name-from-author is not reliably exposed. `TaskDetailDialog.vue` rendered its error in `role="alert"` but never linked it to the field.

## Chosen Approach

As the handoff prescribes (the commander's brief is the approval): make the name a `<button type="button">` with the same classes plus `text-left`, `aria-haspopup="dialog"`; keep focus return to the native `<dialog>` (it restores focus to the element that had it when `showModal()` ran); mark the name field invalid only for a name error (`TASK_NAME_REQUIRED` / `TASK_NAME_TOO_LONG`), because the message can also be about the date or list (an existing spec pins that); render the meta as an `aria-hidden` visible span plus an `sr-only` span with the full sentence.

## Fix

- `TaskRow.vue`: name `<span @click>` becomes `<button type="button" aria-haspopup="dialog" data-testid="task-name">`; meta becomes `aria-hidden` text (`data-testid="task-meta"`) plus `sr-only` text (`data-testid="task-meta-sr"`). The drag handle, row `data-*` attributes and the `handle-pointerdown` emit are untouched.
- `TaskDetailDialog.vue`: error `<p>` gets an id (`useId`); the name input gets `aria-invalid="true"` and `aria-describedby` while the error is a name error.
- Specs updated and added; AGENTS.md §8.15/§8.19 text updated (Dutch).

## Verification

- `npx vitest run`: green, including the new specs. The new specs fail on the base.
- Headless Chromium on the real components (harness outside the repo), 360 px light and dark, before vs after: list and dialog PNGs are byte-identical, and every row's and name's box is identical. Keyboard: Tab order is handle, check, name; Enter and Space open the dialog; Escape closes it and focus is back on the name button.
- Drag: `TasksSection.drag.spec.ts` and `useDragMove` specs pass; the handle button and the row's pointer handling are not touched by the diff.

## Notes / Follow-ups

- Focus return relies on the native `<dialog>`; if the saved task moves to another day the row is unmounted and focus falls back to the page (pre-existing for any element that leaves the DOM).
- Keyboard focus on the name shows the app's standard orange focus outline (only on keyboard focus, never at rest).
