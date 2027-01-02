# LST-0041 — Taken section: navigation, day view and Unassigned list

Light plan (handoff flow "plan first"). Sources: `docs/research/05-todo-placement.md` §3 (sketch) and §6, AGENTS.md §5, §7.4, §8.6, §8.13, §8.14, §8.17, §9, and the commander's decisions in the handoff.

## Goal

A second home section, `Taken`, next to the lists overview: one day at a time (today by default) with the Unassigned block always below it. Add, tick/untick and delete tasks. The section is remembered per user and the Android back button knows about it. No detail dialog (LST-0042) and no dragging (LST-0043) yet.

## Layout (after the user's design check, see the end of this file)

```text
Mijn taken                           (account)      <- title follows the section
───  Mijn lijstjes >                  (sync pill)      <- orange line where OVERZICHT was, toggle next to it

< Vandaag                                           <- where `< Alle lijstjes` sits on a list page; invisible on today
<             ma 7 dec              >              <- full width
  [ ] Tandarts bellen               x
  [x] Rapport versturen  14:02      x
  + Taak toevoegen

  NIET INGEPLAND (3)
  [ ] Band plakken   was: vr 4 dec  x
  [ ] Cadeau Sanne                  x
  + Taak toevoegen
```

The `Lijstjes` section reads `Mijn lijstjes`, `─── Mijn taken >` and shows the existing card grid unchanged below the same orange-line row.

## Components and state

| Piece                          | Kind  | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/taskFormat.ts`            | pure  | `formatDayLabel(date, today)` → `ma 7 dec` (own Dutch day/month arrays, not `Intl`, so output is stable across ICU builds; year appended when not the current year), `formatTime(iso)` → `14:02` (local time).                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `lib/storage.ts`               | data  | `loadView`/`saveView` with `View = { kind: "lists" } \| { kind: "list"; listId } \| { kind: "tasks" }` in the existing `lijstjes:view:<userId>` key (format below). `loadActiveView`/`saveActiveView` become thin wrappers or go.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `useLists`                     | state | Gains `activeSection: Ref<"lists" \| "tasks">` + `setActiveSection`, hydrated from and saved to the view key next to `activeListId`; `reset()` puts it back to `lists`. It already owns that key, so one writer.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `useTaskDay` (new composable)  | state | The section's state, no DOM: `shownDate`, `isToday`, `goPrev`/`goNext`/`goToday`, `dayTasks` (`tasksForDay(tasks, shown, today)` plus `olderDays[shown]` for a day before the 90-day window), `unassigned` (`unassignedTasks`), `olderState: "idle" \| "loading" \| "error"` plus `olderMessage` (offline is an `error` with the offline text), loading `loadTasksForDay` when `shownDate` leaves the window. Built so LST-0042/0043 can add to it (e.g. `moveToDay`).                                                                                                                                                                                     |
| `UiAccentLine.vue` (ui)        | UI    | The orange line under a title, extracted from the list page and the splash (they had a copy each) and used on the home screen. `grow` keeps the list title's focus growth.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Section toggle (in `HomeView`) | UI    | `UiButton` `text-muted` next to the orange line under the title, chevron after the text: `Mijn taken >` / `Mijn lijstjes >`, `aria-label` `Naar Mijn taken` / `Naar Mijn lijstjes` (contains the visible text; keeps the Maestro marker `Mijn lijstjes` unique to the title). (Replaces the first build's `SectionSwitch` tablist; the second design check moved it to the line row, the third (d72) gave it the other section's title.)                                                                                                                                                                                                                   |
| `TaskRow.vue`                  | UI    | One task: `UiCheck` (tick), name (tap → `emit("open")`, the LST-0042 hook), meta text (`was: vr 4 dec` for a rolled-over task, completion time for a completed one), armed delete `UiIconButton`. `data-done`, `data-rolled-over` on the `<li>`. No handle yet; leaves a spot before the check for LST-0043.                                                                                                                                                                                                                                                                                                                                               |
| `TaskAddRow.vue`               | UI    | `+ Taak toevoegen` text button that opens a one-line `UiInput` (`maxlength` 160). Enter adds and keeps the field open for the next one; Esc/blur on empty closes. Emits `add(name)`; the validation message from `addTask` is shown inline (`role="alert"`).                                                                                                                                                                                                                                                                                                                                                                                               |
| `TasksSection.vue`             | UI    | A `< Vandaag` row in the slot of `< Alle lijstjes` (same button, 18px below the header, 25px above the content; on today `inert` + `aria-hidden` and invisible, so the row keeps its height; focus moves to the day label after use), the full-width day header (`<`, label, `>`), day list + add row (→ `plannedDate = shownDate`; no add row on a past day, found in branch review), `NIET INGEPLAND (n)` block + its own add row (→ `plannedDate = null`). One `useArmedConfirm` for both blocks (one armed button at a time). Starts/stops `useToday().startClock()` in `onMounted`/`onBeforeUnmount`. Emits `open-task(id)` upward (no listener yet). |
| `HomeView.vue`                 | UI    | The title follows the section, alone in its row with the account button; the orange line replaces the `OVERZICHT` eyebrow in the pill row, with the section toggle next to it; the header's bottom margin is 18px on Taken (`data-section`), 36px on Lijstjes; below it either the list grid or `<TasksSection>` (`v-show`, both keep their state). Account menu stays shared.                                                                                                                                                                                                                                                                             |
| `App.vue`                      | —     | No new view: Taken lives inside HomeView, so the splash/auth/detail choice is unchanged. `PullToRefresh` already covers the whole signed-in shell.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## Stored view format (old-client safe)

Old clients (`loadActiveView`) do `typeof parsed === "string" ? parsed : null`; null means the overview, and an unknown list id also falls back to the overview.

| Where the user is | Stored value          | An old client lands on     |
| ----------------- | --------------------- | -------------------------- |
| Lists overview    | key removed (as now)  | overview                   |
| An open list      | `"<listId>"` (as now) | that list                  |
| Taken             | `{"section":"tasks"}` | overview (object ≠ string) |

A new client reads all three; anything else → Lists overview. Spec: an old-style read of the tasks value returns `null`.

## Back button order (§8.13 extended)

Newest handler first, as today:

1. An open dialog (UiDialog registers itself; unchanged).
2. Account menu open → close (HomeView, unchanged).
3. Taken detail states (TasksSection handler, only while Taken is visible): an open add row → close it; an armed delete → disarm; a day other than today → back to today.
4. Taken → Lijstjes overview (HomeView handler).
5. List detail → overview (unchanged).
6. Overview → minimize (unchanged fallback).

## Older days and offline

Going back past the 90-day window calls `loadTasksForDay(shownDate)`. While loading: `UiSpinner` and `aria-busy` on the day list. Offline (`NETWORK_ERROR`): `Oudere dagen zijn alleen online te bekijken.` Another error: the Dutch text `loadTasksForDay` returns. Each day is loaded once per visit to it; the day re-requests when shown again after an error.

## Tests (TDD; specs check data/ARIA attributes, never classes)

- `taskFormat.spec.ts`: labels across weekdays/months, other year, midnight/DST-safe date parsing, `formatTime`.
- `storage` view specs: the three formats, garbage → lists, old-reader compatibility.
- `useLists` section: hydrate restores Taken, `reset` clears it, opening a list from Taken.
- `useTaskDay.spec.ts`: prev/next/today, day vs Unassigned contents, an older day triggers one load, offline state, a day inside the window never loads, `today` changing at midnight keeps the shown day unless it was today (then follows).
- `UiAccentLine.spec.ts`, `TaskRow.spec.ts`, `TaskAddRow.spec.ts`, `TasksSection.spec.ts` (add to day / to Unassigned, tick moves a past-day completion, two-step delete, back-button order, rolled-over meta, older-day offline message), `HomeView` title, toggle label and pill placement per section.

## Design points (decided: commander, 2026-12-07)

All nine recommendations below were accepted. Points 1, 2, 5 and 6 are visual/product calls and stay **provisional** until the user has seen the screenshots in the push review.

1. **The `OVERZICHT` eyebrow goes**: the switch takes its place in the pill row, per the sketch. Alternative: keep the eyebrow above the switch (costs a row). _Superseded by the design check: the orange line takes the place._
2. **Day header when today is shown**: `Vandaag` stays visible but disabled (`aria-disabled`, muted), so the header doesn't jump. Alternative: hide it. _Superseded: `< Vandaag` is hidden on today, in a row that keeps its height._
3. **Day label**: `ma 7 dec`; year only when not this year (`ma 7 dec 2025`). No `Vandaag`/`Morgen` words in the label (the button covers today).
4. **New task position**: at the end of its block (the `addTask` default). Lists add items at the top; for a day plan the end reads more naturally.
5. **Order inside a day**: by `position` only (the selector's order), so completed tasks stay where they were instead of sinking. The sketch shows the done one last, which is what you get when you tick the last one.
6. **Empty states**: day without tasks → `Niets gepland.`; empty Unassigned → `Alles is ingepland.` (small muted text, the add row stays).
7. **Back from a non-today day → today** (step 3 above) before leaving Taken. Alternative: back leaves Taken straight away.
8. **`+ Nieuw lijstje` in the account menu** stays on the Taken section and opens the new list as now (back from it lands on the Lijstjes overview).
9. **Switch semantics**: tabs (`tablist`/`tab`, arrow keys). Alternative: two toggle buttons with `aria-pressed`. _Superseded: no switch, a plain button next to the title._

## Out of scope

Detail dialog and editing (LST-0042), drag and reorder (LST-0043), AGENTS/CHANGELOG release notes beyond the §8.13 and §4 lines this branch changes (LST-0045/release issue), `CACHE_VERSION`.

## Design check (the user, 2026-12-07)

The first build (segmented switch, `Vandaag` button at the right of the day header) came back with changes:

1. No switch. The title follows the section (`Mijn lijstjes` / `Mijn taken`). Next to it, a button styled like `< Alle lijstjes` with the chevron after the text points to the other section: `taken >` or `lijstjes >`. Where `OVERZICHT` was, the orange line of the list page (now the `UiAccentLine` primitive, shared with the list page and the splash) with the pill at the right. The tablist semantics are gone.
2. The day header spans the full width: arrows at the edges, the date centred. `Vandaag` becomes a `< Vandaag` link in the same style, in its own row above the day header. It is hidden while today is shown (commander), and the row keeps its height, so the arrows don't move under the finger.
3. Approved as built: done tasks keep their place, the empty-state texts, the order, the back order and the storage shape.

Second check (d71): "put the lijstjes > button under the title, next to the orange line. A, reserved, but the whitespace above it is too much. locate the < vandaag in the same position as < alle lijstjes".

4. The toggle moves from the title row to the line row: the line, a 12px gap, the toggle; the pill stays at the right. The title is alone in its row again, so the 320px wrap fix is gone.
5. Option A stays: the `< Vandaag` row is reserved on today (the button is `inert`, `aria-hidden` and invisible, so the row has exactly its own height).
6. `< Vandaag` takes the slot of `< Alle lijstjes`: the same `text-muted` button, left-aligned, 18px below the header block and 25px above the content, as `ListDetailView`'s back row. The absolute y differs from the list page by the height the toggle adds to the line row (measured in the PR screenshots).

Third check (d72): "instead of taken > and lijstjes > the link will say: Mijn taken / Mijn lijstjes". The toggle carries the other section's title; its `aria-label` (`Naar Mijn taken` / `Naar Mijn lijstjes`) contains that text, and because Maestro matches the whole accessible name, `Mijn lijstjes` still only matches the title.

No open items.
