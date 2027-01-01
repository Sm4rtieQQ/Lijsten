# LST-0051 — To-do list overview and show page

Light plan (handoff flow "plan first"). Sources: the issue's "Decided", Scope and "Done when"; epic decisions 14–16; the commander's handoff decisions (2026-12-07); AGENTS.md §8.3, §8.6, §8.13–§8.18, §9. Builds on LST-0041 (Taken section) and LST-0050 (data + the temporary bridge).

## Added after the plan (the user's review rounds)

The plan below predates two date rounds, so where it says otherwise this wins:

- Day header (d79): two lines, `Maandag` with a small `07-12` under it, the arrows centred on that block; the link under it sits in its own row under the header (still `inert` and invisible on today). `TasksSection`'s header was rewritten for this, not only moved.
- Date forms (d78, d79): `taskFormat.ts` gives the header `Maandag` / `07-12`, rolled-over `was: 04-12`, the date field `07/12/2026` and dialog times `07/12/2026, 14:05`; the year shows only outside this year. `TaskRow` and `TaskDetailDialog` follow.
- The link under the day header reads `Terug naar vandaag`, plain text without a chevron (the user, 2026-12-07, d15). Its accessible name stays `Terug naar vandaag`. Where this plan says `< Vandaag`, read `Terug naar vandaag`.
- The delete copy `Verwijdert ook N open taken.` is approved as is (the user, 2026-12-07, d15), see 8.B.
- New primitive `UiDateField` (d78): the task dialog's date as dd/mm/yyyy in a button over the native picker (`showPicker`), whatever the device locale; the value stays ISO.

## 1. Components

The Lijstjes side must not change how it looks, and the Taken cards must look identical. So the shared piece is the card shell plus the empty state. ListCard keeps its API, which proves nothing changed for Lijstjes.

| File                           | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `OverviewCard.vue` (new)       | The card shell, moved out of ListCard without changing its markup or classes: handle, title (`titleSize`, `data-testid="list-title"`), meta line + arrow, trash button, `data-drag-id` / `data-dragging` / `data-drop`, `ghost`. Props: `id`, `title`, `meta`, the three ARIA labels (open / drag / delete), `dragging`, `dropSide` and `ghost`. No armed state: both kinds delete through a dialog.                                                                                                                                                                                                                                             |
| `ListCard.vue`                 | Becomes a thin wrapper: computes `N van M afgevinkt` / `Nog geen items` and the `Lijst … openen` labels, renders `OverviewCard`. Its spec stays as is and must stay green.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `TodoListCard.vue` (new)       | Wrapper for a to-do list: meta `3 open taken` / `1 open taak` / `Geen open taken`, labels `Takenlijst … openen` / `Sleep takenlijst om te verplaatsen` / `Takenlijst … verwijderen`.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `OverviewEmpty.vue` (new)      | The dashed empty state (+ circle, h2, text, text button) moved out of HomeView, markup unchanged. Lijstjes: `Nog geen lijstjes` / `Maak je eerste lijstje…` / `Maak een lijstje`. Taken: `Nog geen takenlijsten` / `Maak je eerste takenlijst en houd je taken bij.` / `Maak een takenlijst`.                                                                                                                                                                                                                                                                                                                                                    |
| `TodoListsOverview.vue` (new)  | The Taken panel of HomeView: grid of `TodoListCard` (same grid classes), `useDragReorder` → `reorderTodoLists` with the Teleport ghost, delete through `ConfirmDeleteDialog` (to-do wording, §8 below) → `deleteTodoList`, `OverviewEmpty`, and the "Nieuwe takenlijst" dialog (same `UiDialog` as Nieuw lijstje: `NIEUWE TAKENLIJST` / `Hoe heet de takenlijst?` / `Bijvoorbeeld: Werk` / `Maak takenlijst →`, `maxlength` = `MAX_TITLE_LENGTH`). Creating opens the new list (as on Lijstjes). Open-task counts from `useTasks().tasks` (open = `completedAt === null`; all open tasks are on the device, decision 7). Exposes `openCreate()`. |
| `HomeView.vue`                 | Loses the bridge (§5). Taken panel = `<TodoListsOverview>`. The menu's first item follows the section: `+ Nieuw lijstje` on Lijstjes, `+ Nieuwe takenlijst` on Taken (calls `openCreate()`). Header margin goes back to `mb-9` on both sections (the `data-section=tasks` `mb-[18px]` was only for `< Vandaag`). Lijstjes panel: only `OverviewEmpty` swapped in.                                                                                                                                                                                                                                                                                |
| `TodoListDetailView.vue` (new) | The show page, mirroring ListDetailView: title `UiInput` (rename on `change` via `renameTodoList`, empty → revert, `MAX_TITLE_LENGTH`, `titleSize`, growing accent line, label `Naam van de takenlijst`), back row `< Alle taken` + `SyncIndicator` (same `data-testid="back-row"` markup), then `<TasksSection :key="id" :todo-list-id="id" :active="…">`. The `key` resets the shown day to today per list. While `todoListsKnown` is false and the list is not there yet: a muted `Takenlijst ophalen…`.                                                                                                                                      |
| `ConfirmDeleteDialog.vue`      | Gains a `kind` prop (`list` default, `todoList`) and `openTasks`. `todoList`: `TAKENLIJST VERWIJDEREN` / `Voer de naam in om de takenlijst te verwijderen` / label `Naam van de takenlijst`, plus `Verwijdert ook N open taken.` (`1 open taak`) when N > 0. The `list` prop is typed `{ title }` so a to-do list fits. Lijstjes texts unchanged; its spec stays green.                                                                                                                                                                                                                                                                          |
| `TasksSection.vue`             | Only the "< Vandaag" move (§3) and its comment; props unchanged (`todoListId`, `active`). No internals rewritten, so LST-0042's few lines merge cleanly.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

Title limits as lists: 24 typed (`MAX_TITLE_LENGTH`), 60 in the database and in `normalizeTodoListTitle`.

## 2. App.vue view state

```
<HomeView           v-show="!activeListId && !activeTodoListId" />
<ListDetailView     v-show="!!activeListId" />
<TodoListDetailView v-show="!!activeTodoListId" />
<PullToRefresh />   (unchanged: covers all three, §8.14)
```

`activeTodoListId` lives in `useLists` beside `activeListId` and `activeSection`, because those three are one view state with one `saveView`:

- `setActiveTodoList(id | null)`: section `tasks`, `activeListId = null`, save.
- `setActiveList(id)`: also clears `activeTodoListId` (section `lists`).
- `setActiveSection(s)`: clears both.
- `reset()` / `hydrate()`: as `activeListId`.
- Fallback: `useLists` imports the refs from `todoListState.ts` (no circular import; it only holds refs) and, when `todoListsKnown` is true and the open id is not in `todoLists`, calls `setActiveTodoList(null)` → the Taken overview. Checked after hydrate and on every change of `todoLists` (local delete, or a pull after a delete elsewhere). While the lists are unknown (empty device before the first pull) the id is kept.

## 3. "< Vandaag" under the date

The `today-row` above the day header goes. Inside the day header the date column becomes two lines: the `h2` date, and under it a small `UiButton text-muted` `< Vandaag` (`data-testid="day-today"`, `aria-label="Terug naar vandaag"`), centred. On today it is `inert` + `aria-hidden` + invisible but keeps its place, as LST-0041 decided, so nothing below jumps when you leave today; the arrows align with the date line (`items-start` + matching offset), so they don't move either. Focus after the tap still goes to the date. 44 px tap area by the usual `::after`. See open point A.

## 4. Storage shape (`lijstjes:view:<userId>`)

`StoredView` gets `todoListId: string | null`.

| Page               | Stored value                              |
| ------------------ | ----------------------------------------- |
| Lijstjes overview  | no key (as now)                           |
| A list             | `"<listId>"` (as now)                     |
| Taken overview     | `{"section":"tasks"}` (as now)            |
| A to-do list (new) | `{"section":"tasks","todoListId":"<id>"}` |

`loadView` reads `todoListId` only when it is a string; anything else → the Taken overview. Specs:

- round trip of the new shape;
- a pre-LST-0041 client (string only) reads it as the Lijstjes overview; an LST-0041/0050 client reads `section: "tasks"` and lands on its Taken page (the bridge);
- a deleted list (locally, and removed by a pull) falls back to the Taken overview; unknown lists keep the id.

## 5. Back order (§8.13)

1. An open dialog (UiDialog; LST-0042's task dialog too).
2. Account menu (overview only).
3. Show page: `TasksSection.handleBack()` (open add field → armed task → other day → today).
4. Show page → Taken overview (`setActiveTodoList(null)`), in `TodoListDetailView`'s own handler (like ListDetailView).
5. Taken overview → Lijstjes overview.
6. As now (list detail → overview, auth screens, minimise).

HomeView's handler returns `false` while a detail page is open.

## 6. What leaves the LST-0050 bridge

- HomeView: `bridgeTodoListId`, the `todo-lists-empty` block (`Nog geen takenlijst.` / `Takenlijst maken` / `Takenlijsten ophalen…`), the TasksSection mount and its `handleBack` call, the `Tijdelijk (LST-0051)` comments, the `data-section` header margin.
- HomeView.spec: the bridge `describe` (replaced by overview specs).
- TasksSection: the `Tijdelijk` prop comment.
- useTodoLists: "UI komt in LST-0051" comment.
- AGENTS.md: §8.18 bridge paragraph and the `< Vandaag` placement rewritten; §8.13 storage shape and back order; §8.15 (to-do list cards drag too); §8.8 menu item per section.

## 7. Tests (TDD, attributes only)

`storage.view.spec` (shape, old clients), `useLists` (setActiveTodoList, clearing rules, fallback), `TodoListCard` (meta text and plural, labels), `ConfirmDeleteDialog` (to-do wording, open-task line only when N > 0), `TodoListsOverview` (empty state, create, delete only after the exact name, reorder calls `reorderTodoLists`), `TodoListDetailView` (back link, rename/revert, TasksSection scoped, back order), `TasksSection` (`day-today` inside `day-header`, hidden on today), `HomeView` (menu item per section, back order), `App.spec` (view choice). Offline create/rename/reorder/delete is LST-0050's outbox, already covered; I add one spec per action that the overview calls the composable.

Maestro: no flow visits Taken; `layout-logged-in` only waits for `Mijn taken` as a title, which stays. No flow changes and no new marker.

## 8. Design points (answered by the commander, 2026-12-07)

A. "< Vandaag" keeps its place under the date, invisible and inert on today.
B. Delete follows Lijstjes: the type-the-title dialog (§8.3) in to-do wording, plus `Verwijdert ook N open taken.` when N > 0 (the user: "the same delete as lists, and the confirm says how many open tasks go with it"). Cards stay identical. Approved as is by the user (2026-12-07, d15).
C. No add row: the menu item follows the section (`+ Nieuwe takenlijst` on Taken) plus the same dialog.
D. Copy as proposed: card meta `3 open taken` / `1 open taak` / `Geen open taken`; empty state `Nog geen takenlijsten` / `Maak je eerste takenlijst en houd je taken bij.` / `Maak een takenlijst`; dialog `NIEUWE TAKENLIJST` / `Hoe heet de takenlijst?` / `Bijvoorbeeld: Werk`.
E. `Takenlijsten ophalen…` before the first sync on an empty device.
