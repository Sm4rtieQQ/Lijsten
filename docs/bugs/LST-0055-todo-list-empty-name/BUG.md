# LST-0055: An empty takenlijst name silently does nothing

**Date:** 2026-12-08
**Issue:** LST-0055 (Kendo tinkerberg, Lijsten)
**Status:** Fixed

## Problem

In the "Nieuwe takenlijst" dialog, submitting an empty or whitespace-only name closed the dialog and created nothing, with no message. Source: Navigator's full-repo review (§2, §7).

## Reproduction Steps

**Failing test:** `src/components/TodoListsOverview.spec.ts` (`een lege naam toont een fout in de dialoog, die bij typen verdwijnt`).
Run with: `npx vitest run src/components/TodoListsOverview.spec.ts`

## Root Cause

`createTodoList` returns `{ ok: false, error: TODO_LIST_TITLE_REQUIRED }` for a blank name, but `TodoListsOverview.onCreate` ignored the result: it cleared the field and closed the dialog either way.

## Chosen Approach

The user chose an error, 2026-12-08 (a first provisional fix that defaulted to "Nieuwe takenlijst" like "Nieuw lijstje" was reverted). The dialog stays open, shows the error in `role="alert"` and sets `aria-invalid` on the field; both clear on typing. A valid name still creates and opens the list. Validation copy is the existing "Geef de takenlijst een naam.".

## Fix

`src/components/TodoListsOverview.vue`: keep the dialog open and show `result.error`. `createTodoList` is unchanged.
