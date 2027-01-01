# 07 · An overview page for each task list (LST-0075)

Navigator findings, 2026-12-30. Checkout `development` at c61e9ee. Research only: nothing here is built.

Drawings (tappable, light and dark, phone first): <https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi#lst-0075>

## 1. Question

The user's wish: "each takenlijst gets an overview page. i am not sure on how it should look. something reactive is preferred. have a navigator propose 3 options."

Scope: what a task list has today, what an overview can show from data the app really has, three options that differ in idea, and one question for the user. Out of scope: building, tracker changes, the live app and its server.

**Assumption, also named on the page:** "reactive" is read as "the page reacts at once to what happens (ticking a task, a change from another phone, a tap), with motion where it helps". This is the Admiral's reading, not confirmed by the user.

## 2. What I found

### Screens of a task list today

- One screen per task list. `src/components/TodoListDetailView.vue:61-88`: the title (`EditableTitle`), a back row with "Mijn taken" and the sync pill, then `TasksSection`.
- `TasksSection.vue:370-430` shows **one day** (arrows for the previous and next day, "Terug naar vandaag") and under it the zone "NIET INGEPLAND (n)". There is no place that shows the whole list.
- No router. `src/App.vue:247-249` switches the views with `v-show` on `activeListId` / `activeTodoListId`. The open view is remembered in `lijstjes:view:<userId>` as `{"section":"tasks","todoListId":"…"}` (`src/lib/storage.ts:35`, `:211-242`). A second page inside a task list needs one more field there, readable by older stored values.

### Data per task

`supabase/tasks.sql:62-77`: `id`, `owner_id`, `todo_list_id`, `name` (1-160), `description` (up to 2000), `planned_date`, `position`, `completed_at`, `completed_on`, `created_at`, `updated_at`. A task list (`supabase/tasks.sql:23-35`) has `id`, `owner_id`, `title`, `position`, `created_at`, `updated_at`.

Rules the overview must follow (`src/lib/taskSelectors.ts:30-60`):

- A done task belongs to the day it was done (`completed_on`), not the day it was planned.
- An open task planned before today is "not planned" again (shown with `was: 27-12`), and is not shown on its old day.

### What syncs, what works offline

- Offline-first: tasks live in a per-user local cache with an outbox. Own changes are sent 30 s after the last change, at the latest 120 s after the first (`src/composables/useSync.ts:75-77`).
- A full sync runs at startup, on a tap on the pill, on swipe-down and when returning to the app or tab, at most once per 30 s (`useSync.ts:79`, `:325`).
- **There is no live link between phones.** A search of `src` (non-test) for `realtime`, `.channel(`, `postgres_changes` and `subscribe(` finds nothing. A change from another phone arrives at the next sync.
- The stored set is bounded: all open tasks plus tasks done in the last 90 days (`src/lib/sync.ts:1013`, `:1077-1085`). Older days are fetched online, one day at a time, and not stored (`src/composables/useTasks.ts:467`; offline text `useTaskDay.ts:20`).

### "Who did what" does not exist

Every policy is owner-only (`supabase/tasks.sql:39-59` for task lists, `:115-149` for tasks). Lists are not shared (sharing is out of scope for v1, `docs/research/05-todo-placement.md`). No column records a person or a device with a change, there is no history table, `updated_at` says when but not what, and a delete leaves no row.

### Design system facts that limit the options

- Tokens only; primitives in `src/components/ui`. Existing: UiButton, UiIconButton, UiCheck, UiSegmented, UiEyebrow, UiAccentLine, UiSpinner, UiDialog, UiField, UiInput, UiTextarea, UiSelect, UiDateField. Icons as files: `IconDragHandle.vue`, `IconTrash.vue` only.
- Motion: only `animate-fade` (0.22 s) and `animate-spin-fast`, plus 180 ms transitions. No option adds a kind of motion.
- **Missing, so new wherever used:** a progress bar, a number tile, a day cell or calendar grid, a check mark as its own icon, a task row without the drag handle, a "just changed" state.
- The user's rule (handoff): no exceptions, everything from tokens and primitives; anything new is named as new and only the user approves it.
- Phone width: the shell leaves 324 px inside a 360 screen (`src/App.vue:224`).

### LST-0074 in progress

The crewmate's worktree adds `src/lib/openTasks.ts` with `countOpenTasks` and `openTasksText` ("Geen open taken" / "1 open taak" / "n open taken"), uncommitted. All three options reuse it.

## 3. Options

Shared by all three: a two-way switch "Overzicht | Per dag" (existing UiSegmented) under the back row; the current day screen becomes the "Per dag" tab, unchanged; the open-task count of LST-0074 stays plain text above the sync pill; everything works offline from the stored tasks; something that changed at a sync keeps a soft tint (accent-soft, accent-line) for two seconds; reduced motion gives the same state changes without fade or growing.

The door was checked on the commander's request: a tappable count as the way in was dropped, because it would move the count from the place the user asked for and it collides with the expanded sync pill at 360 (back button about 105 px + count about 115 px + expanded pill about 170 px is more than 324 px). The switch is an existing primitive and needs no new element.

### A · "Stand" (numbers first)

- **Idea:** how is this list doing? "2 van 5 gedaan" with a bar for today, four counts (Vandaag, Niet ingepland, Later, Afgerond 7 dagen); a tap on a count lists its tasks below (5, then "Toon alle").
- **Tick:** row struck through, bar grows, numbers change. **Other phone:** at the next sync, changed counts tinted. **Tap:** a count shows its tasks.
- **Opens:** the list keeps opening on the day screen.
- **Empty / long:** zeros and "Niets gepland."; long lists cost no room.
- **New:** UiStat (tappable number tile), UiProgress (bar), the tint state, task row without drag handle.
- **Pros:** liveliest reaction, compact for long lists. **Cons:** for a list of 10 to 20 tasks the numbers say little; two new primitives.
- **Size:** medium. About 5 new files (2 primitives, overview component, selector module, specs) and about 6 changed (`TodoListDetailView.vue`, `TaskRow.vue`, `storage.ts`, view state composable, `AGENTS.md`, `TasksSection.vue` wiring).

### B · "Alles op een rij" (the whole list, grouped by when)

- **Idea:** one page with VANDAAG, NIET INGEPLAND, MORGEN, LATER and "Toon afgerond (n)" for the last 7 days. Each group shows 8 tasks, then "Toon alle".
- **Tick:** row struck through; a task ticked in another group moves to VANDAAG (the app's own rule). **Other phone:** new and changed tasks appear in their group, tinted. **Tap:** name opens the task as today.
- **Opens:** the list opens on the overview (today is at the top); adding, dragging and planning stay on "Per dag".
- **Empty / long:** one line and "Taak toevoegen" (goes to "Per dag"); a long list still makes a long page.
- **New:** no primitive, icon, token or motion. Only the tint state, the task row without drag handle and four Dutch texts.
- **Pros:** fills the real gap (no page shows the whole list today), smallest build, fits "everything from what exists". **Cons:** no dragging here in v1; long lists scroll.
- **Size:** small to medium. About 3 new files (overview component, grouping selectors, specs) and about 6 changed.

### C · "Kalender" (five weeks)

- **Idea:** a grid of five weeks from the current week, Monday first. A day shows its number of open tasks, or a check mark when all is done; a tap lists that day's tasks; "Open deze dag" jumps to "Per dag" on that date. A wide button holds "Niet ingepland (n)".
- **Tick:** the day's number drops, then turns into a check mark. **Other phone:** the changed day is tinted, also when another day is selected. **Tap:** day, arrows (five weeks), "Open deze dag".
- **Opens:** the list keeps opening on the day screen.
- **Empty / long:** bare calendar; long lists cost no room.
- **New:** UiDayCell, the week grid with day names, IconCheck as a file, the tint state, task row without drag handle.
- **Pros:** best for looking ahead and jumping to a date. **Cons:** largest build; seven 44 px cells only just fit 324 px; looking back stops at 90 days unless syncing changes.
- **Size:** large. About 6 new files and about 6 changed; most tests (weeks, month ends, keyboard use of the grid).

## 4. Recommendation

**B**, optionally with A's line "2 van 5 gedaan" and its bar on top (that adds UiProgress as the one new primitive). C can follow later on the same switch.

Why: B shows what is missing today, reacts in the most useful way (what you tick moves, what changed elsewhere shows up tinted in place), needs nothing new in the design system and is the smallest build on rows that are already tested.

## 5. Risks

- **Stored view:** the remembered tab must be added to `lijstjes:view` so older stored values still open (`storage.ts:211-242`). Covered by a spec.
- **Two places for one task:** the overview and the day screen stay mounted together (`v-show`). Both must read the same store, never a copy.
- **Tint after sync:** needs "what changed in this sync". The pull already merges rows; comparing `updated_at` before and after is enough, but it is new logic with its own tests. Unverified: whether the merge exposes the changed ids today.
- **Report 25 (edit button, name-tap):** B and C put many task rows on one page, so the open choice about a tap on the name is felt more. Build order: decide report 25 first, or build the overview with today's row behaviour.
- **Performance:** a very long list in B renders at most 8 rows per group until "Toon alle"; fine. C counts per day over the stored tasks; fine for hundreds.
- **No data or migration risk** in A, B or C: no schema change, no sync change.
- **Not checked:** the live app and server (not allowed). Text fit of "n open taken" above the pill is the LST-0074 crewmate's check.

## 6. Open questions

1. **Which option, or which parts?** For the user. In plain words: "Which overview do you want for a task list: A (numbers and today's progress), B (the whole list in order of when) or C (a calendar of five weeks)? You can also pick parts, for example B with the progress bar of A on top. My advice is B." Suggested answer: B.
2. **Is "reactive" read correctly?** For the user, only if the drawings miss the point. Suggested: yes.
3. **Which tab does a list open on?** Suggested: B opens on the overview; A and C keep the day screen first. The last used tab is remembered per phone.
4. **Adding and dragging on the overview?** Suggested: not in the first version; both stay on "Per dag".
5. **Instant updates between phones?** A separate extra, see section 7. Suggested: not now; decide after using the overview for a while.

## 7. Proposed issues (not created)

**1. Overview page for a task list (the chosen option)**
Body: build the option the user picks in LST-0075, per `docs/research/07-task-list-overview.md` and the drawings. Done when: switch "Overzicht | Per dag" under the back row; the tab is remembered and older stored views still open; works offline; a change that arrives at a sync is tinted for two seconds; reduced motion respected; every new element approved by the user and added to `AGENTS.md` section 9; specs for the grouping or counts. May simply be LST-0075 itself.

**2. Instant updates from another phone (separate extra)**
Body: today a change from another phone arrives at the next sync (`useSync.ts:79`, no live link in `src`). Offer: while the app is open, changes arrive within a second or two. Needs a live connection to the server while the app is open, a server setting per table, and care for bad reception and battery. Size: medium, on its own, independent of A, B and C. Not checked: whether the server plan allows it. Done when: a change on phone 1 shows on phone 2 without a swipe or tap; falls back to today's syncing when the connection drops.

**3. Done tasks older than 90 days in an overview (only if asked)**
Body: older days are online, one day at a time (`useTasks.ts:467`). A calendar or history that looks back further needs a fetch for a range of days. A change to syncing; only worth it if the user wants to look back that far.

## 8. Sources

- Handoffs: `.mission-control/projects/lijsten/handoffs/overview.md`, `LST-0074.md`, `choices.md`; `status.md`.
- Code: `src/App.vue`, `src/components/TodoListDetailView.vue`, `TasksSection.vue`, `TaskRow.vue`, `TaskAddRow.vue`, `EditableTitle.vue`, `SyncIndicator.vue`, `TodoListsOverview.vue`, `TodoListCard.vue`, `src/components/ui/*`, `src/lib/taskSelectors.ts`, `taskFormat.ts`, `sync.ts`, `storage.ts`, `src/composables/useTasks.ts`, `useTaskDay.ts`, `useSync.ts`, `src/types/app.ts`, `src/styles/tokens.css`, `main.css`, `supabase/tasks.sql`.
- Docs: `AGENTS.md` sections 7.3-7.4, 8.13, 8.17-8.20, 9; `docs/research/05-todo-placement.md`.
- Worktree `Lijsten-lst-0074` (uncommitted): `src/lib/openTasks.ts`.
- The drawings were rendered once in a local headless browser (muted) at 360 wide: no script errors, no sideways scroll, normal, empty and very long lists.
