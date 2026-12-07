# LST-0043 — Move tasks by drag: reorder, Unassigned and the day arrows

Lean plan (handoff flow "short plan, then implement"). Sources: the issue's Done when, epic "Taken in Lijstjes" decisions 1–16 (12: dragging also moves tasks to other days, e.g. onto the previous/next arrows), research 05, AGENTS.md §8.15, §8.17–§8.19, §9. Builds on LST-0041 (Taken section), LST-0042 (detail dialog, date field) and LST-0051 (to-do list page, day header).

## 1. Approach

### Drag engine

- New `useDragMove` (pointer events, same rules as §8.15: 4 px start, ghost, auto-scroll at the screen edge, ESC/`pointercancel` cancel, the click after a drag is swallowed). Instead of one list of ids it hit-tests **drop zones**: `targetAt(x, y)` → `{ zone, overId }`, from `elementFromPoint(...).closest("[data-drop-zone]")` and `closest("[data-drag-id]")`. The caller decides whether a target is valid (`accepts(fromId, target)`) and what a drop does (`onDrop(fromId, target)`).
- `useDragReorder` becomes a thin wrapper over `useDragMove` (one zone, `moveId` on drop); its API and spec stay unchanged, so lists, to-do lists and items keep working exactly as now.

### Zones in `TasksSection`

| Zone         | Element                                                        | Drop does                                                                                                          |
| ------------ | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `day`        | the day block (list, empty text, add row)                      | same zone: reorder (`moveId`); from Unassigned: `plannedDate = shownDate`, inserted before the hovered row or last |
| `unassigned` | the whole Niet ingepland block (heading, list, empty, add row) | same zone: reorder; from the day: `plannedDate = null`, inserted before the hovered row or last                    |
| `prev`       | the `Vorige dag` arrow                                         | `plannedDate = shownDate − 1`, last in that day; the view stays                                                    |
| `next`       | the `Volgende dag` arrow                                       | `plannedDate = shownDate + 1`, last in that day; the view stays                                                    |

- A rolled-over task dropped on the day gets the shown date (Done when 4); from Unassigned it is the same rule.
- Valid targets (proposal, see design points): the `day` zone and an arrow only when the target date is today or later (an open task with a past date rolls straight back to Niet ingepland). A completed task only reorders inside its own day (its place is its completion day, §8.17); Unassigned and the arrows don't accept it.

### Data (`useTasks`)

- Reorder inside a zone: the existing `reorderTasks(ids)` → one `task.reorder` (`reorder_tasks`, per-row fallback already in `sync.ts`).
- `moveTask(id, plannedDate, orderIds)`: across zones. Sets `plannedDate`, `updatedAt` and the new position locally, sends `task.update` and then one `task.reorder` for the target zone's new order (skipped when the order didn't change). The source zone keeps a gap in its positions; ordering only compares positions, so that is fine.
- `moveTaskToDate(id, date)`: the arrows. `plannedDate = date`, `position = nextPosition(list)` (last in that day, as the issue says), one `task.update`.

### UI

- `TaskRow`: the drag handle in the existing `handle` slot (`IconDragHandle`, `touch-action: none` only on the handle, label `Sleep taak om te verplaatsen`), `data-drag-id`, `data-dragging`, `data-drop`, and a `ghost` mode like `ItemRow`.
- Ghost: `TaskRow ghost` via `Teleport` to `<body>` (`aria-hidden`, `inert`, `pointer-events: none`, no `data-drag-id`).
- While dragging, the section has `data-dragging`; every valid zone gets `data-drop-target`, the hovered one `data-drop-active`. Styles hang on those attributes (§9); specs check them.
- After an arrow drop a polite live region says `Verplaatst naar dinsdag 08-12` (the task leaves the shown day, so without it a screen reader hears nothing).
- AGENTS.md §8.15 and §8.18 updated (Dutch). CHANGELOG: none here; the release issue (LST-0044) writes the Taken entry.

## 2. Files

`src/composables/useDragMove.ts` (+ spec, new), `src/composables/useDragReorder.ts`, `src/composables/useTasks.ts` (+ spec), `src/lib/taskDrop.ts` (+ spec, new: `planTaskDrop` and the B/C switches), `src/components/TaskRow.vue` (+ spec), `src/components/TasksSection.vue` (+ new `TasksSection.drag.spec.ts`), `AGENTS.md`. No CHANGELOG entry here (LST-0044 writes the Taken entry).

No SQL, no new outbox operation type, no storage change.

## 3. Acceptance (the issue's Done when)

- [ ] a reorder is one request (`reorder_tasks`), with the per-row fallback when the function is missing;
- [ ] dropping a task on the previous/next arrow moves it to that day (`planned_date` ±1 day, last in that day's order) and the view stays on the current day;
- [ ] specs cover a drop across containers (day ↔ Unassigned), a drop on each arrow, and a cancelled drag;
- [ ] dragging a rolled-over task onto the shown day gives it that date;
- [ ] the arrow drop targets are reachable and visible as drop targets while dragging (touch and mouse), with 44 px targets.

## 4. Design points for Martin

**Status: provisional (commander, 2026-12-07).** All five proposals below are built as proposed; Martin judges them with the 360/1280 screenshots and the click-through preview in the push review. Each is one place in the code: A and D the classes in `TasksSection.vue` (`arrowClasses`, `zoneClasses`, the sticky classes on the day header), B `ALLOW_MOVE_TO_PAST_DAY` and C `ALLOW_MOVE_COMPLETED` in `src/lib/taskDrop.ts`, E `ARROW_FLASH_MS` and `dropStatus` in `TasksSection.vue`. Added while building: over an arrow the drag ghost turns translucent, so the filled arrow stays visible under a finger.

A. **Arrows while dragging.** Both arrows get an orange ring when they accept the task, filled orange when the task hangs over them. To keep them reachable from far down the page (Niet ingepland under a long day), the day header sticks to the top of the screen during a drag (`position: sticky`), on top of the edge auto-scroll. Proposal: sticky header.

B. **Arrow to a past day.** On today, `<` points at yesterday: an open task there would show up straight away in Niet ingepland as `was: gisteren`. Proposal: the arrow is not a drop target when its day is before today (no ring), and a past shown day accepts no drops. Alternative: allow it (it behaves like "move to Unassigned with an old date").

C. **Completed tasks.** Proposal: they keep their handle but only reorder inside their day; Unassigned and the arrows don't light up for them.

D. **Unassigned and an empty day as targets.** The whole block lights up (dashed orange outline) when the dragged task would land at its end; over a row it is the orange line as with items.

E. **Feedback after an arrow drop.** The row leaves the day; the arrow flashes once (about 300 ms) plus the live-region text. Proposal: yes.
