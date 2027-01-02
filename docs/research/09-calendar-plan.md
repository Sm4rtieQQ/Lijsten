# 09 · LST-0075 calendar: the build plan

**Approved by the user on 2026-12-30 (d11): "Build it"**, with every suggestion of §6 and the greyed-out back arrow.

Navigator: calendar · 2026-12-30 · read-only research, nothing is built.
Page for the user to approve: <https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi#lst-0075-plan>
Code read: worktree `Lijsten-lst-0079`, branch `feat/lst-0079-task-pencil`, HEAD `2dee70b` (has LST-0074 and LST-0079; the build stacks on it). All `file:line` below are in that worktree.

> **Changed later (2027-01-02):** the calendar is part of 1.6.0. Where this plan says its changelog lines
> go under `Nog niet uitgebracht` and not under 1.6.0, that no longer holds.

## 1. Question

The user chose option C of LST-0075, the calendar overview of a task list (d4, 2026-12-30). Wanted: a plan a crewmate can build without choosing anything, a split into a short stack of PRs, and every point the drawing leaves open that the person using the app would see.

Out of scope, as decided: new options, adding and dragging on the calendar, live updates between phones, changes to syncing or the database, a higher contrast in the light look.

## 2. What I found

**The page today.** `TodoListDetailView.vue:70-128` renders the title, the back row (`Mijn taken`, the open count of LST-0074, the sync pill) and one `TasksSection` with `:key="todoList.id"`. It is only mounted while a list is open, so its state starts fresh at every open. `registerBackHandler(onBack)` asks `tasksSection.handleBack()` first (`TasksSection.vue:157-171`: close the add field, disarm a waiting delete, another day goes back to today).

**The rules the calendar must repeat** are in `src/lib/taskSelectors.ts`: `tasksForDay` (`:30-45`: a done task belongs to `completedOn`; an open task counts on `plannedDate` only when that date is today or later) and `unassignedTasks` (`:52-65`: open tasks without a date or planned before today).

**The store.** `useTasks()` (`src/composables/useTasks.ts:553`) returns the one `tasks` ref every screen reads, plus `olderDays`. The phone holds all open tasks and the tasks done in the last 90 days (`TASK_WINDOW_DAYS`, `src/lib/sync.ts:1013`; cut-off `addDays(today, -90)`, `:1085`). Older days are fetched online, one day at a time, into `olderDays` (`useTasks.ts:465-495`).

**"Changed in this sync" does not exist yet.** `pullFromServer` (`useTasks.ts:524-551`) does `const merged = mergeTasks(...); tasks.value = merged;`. `mergeTasks` (`src/lib/pullMerge.ts:103-128`) returns only the new array. Nothing says what a pull changed. It has to be added, and it can be added without touching the merge, the requests or the database: keep the array from just before the assignment next to the new one.

**The day shown by "Per dag"** is private to `useTaskDay.ts` (`shownDate`); there is no way to set it from outside. "Open deze dag" needs one.

**The remembered page** is `lijstjes:view:<userId>` (`src/lib/storage.ts:230-266`); `AGENTS.md` §8.13 says its format must stay readable by older versions. `clearUserData` (`storage.ts:314-324`) removes every per-user key by name.

**Primitives.** `UiSegmented.vue` is the switch (options `{ value, label }[]`, `label`, `v-model`; roving tabindex, arrows, Home, End). `UiCheck.vue` holds the check path inline; there is no `IconCheck.vue`. `UiIconButton.vue:49` (outline, the arrow) has no look for "off". `TaskRow.vue` always renders the drag handle. `UiButton` has the `text` variant used for `Open deze dag`.

**Dates.** `src/lib/taskFormat.ts` writes days as `07-12` and adds the year outside this year (`07-12-2025`); there are no month names yet. The approved drawing writes months as words (`28 dec – 31 jan`, `WOENSDAG 30 DECEMBER (3)`), so the calendar needs its own texts; "Per dag" keeps `07-12`.

**The approved drawing** (`pages/lst-0075.html` on the project artifact, option C) fixes: the header with two arrow buttons, the range and `5 weken`; a 7-column grid with `gap: 2px`; cells of `--spacing-touch` high with the day number (`1 jan` on the first of a month) and under it the open count in the accent colour, or a check in `positive` when nothing is open and something was done; `aria-pressed` fill `accent-soft`; today `aria-current="date"` with an `accent` border; past days muted; `data-changed` = `accent-soft` + `accent-line` for 2000 ms on cells, the wide button and the touched rows; a wide `Niet ingepland` button with the count; under it the chosen day's rows without handle, at most 8 with `Toon alle N` / `Toon minder`, `Niets gepland.` / `Alles is ingepland.`, and `Open deze dag`. The selection stays when paging. The back arrow is off at the page starting 2026-10-19 (today 2026-12-30).

**Width, measured.** The shell leaves 324 px on a 360 screen (`App.vue:224`, 18 px each side). A local headless render of the drawing with the app's own fonts gives: phone 360, every cell **44.56 to 44.58 wide and 44 high**, `1 jan` is 28 px wide in a cell. The heading has 232 px between the arrows; the longest possible title, `27 dec 2027 – 30 jan 2028`, is 210 px. On a 320 screen cells would be 38.8 wide; the app's stated minimum is 360.

## 3. The plan

No new options: this is the one approved design, made exact.

### 3.1 Decisions the plan fixes (not the user's to take)

- **Store.** The calendar reads `useTasks().tasks` through the same selectors as "Per dag". No copy, no second cache. It never reads `olderDays`, because it never shows a day before the window (§6 Q1).
- **Remembered view.** A new key `lijstjes:todo-tab:<userId>` with `"overview"` or `"day"`. Anything else, a missing key or unreadable storage gives `"day"`. The existing `view` key and its format are not touched: a view stored by an older version opens as before (on "Per dag"), and an older app version ignores the new key. Per phone and account, not per list. The key is added to `clearUserData`.
- **Both views stay mounted while a list is open** (`v-show`), so the day in "Per dag" and the chosen day on the calendar survive a switch. Both start fresh when the list is opened again, as "Per dag" does now. The calendar opens on this week with today chosen.
- **`Open deze dag`** sets the day of "Per dag", switches to it and counts as "last used". The page scrolls to the top, like every other screen change (`App.vue:108-114`).
- **Changed in a sync** comes from a new `lastPull` in `useTasks` (the array before and after one pull) and a pure comparison. A change the phone made itself is already in "before", so it never tints. The first fill of an empty phone does not tint.
- **Grid for keyboard and screen reader.** A `role="group"` with 35 buttons (`aria-pressed`, today `aria-current="date"`), one tab stop, arrow keys move the focus, Enter or Space chooses. Arrows do not choose by themselves: choosing swaps the list under the grid. Day names (`ma` … `zo`) are hidden from the screen reader; every button's name carries the weekday.
- **Tokens.** No new token. Everything maps to existing ones: `accent`, `accent-soft`, `accent-line`, `positive`, `muted`, `row-line`, `disabled`, `rounded-md`, `text-sm`, `text-xs`, `h-touch`, the 180 ms transition. The two seconds are a timer, not a new animation. New primitives: `UiDayCell`, `UiWeekGrid`. The check is the existing one from the lists, moved out of `UiCheck.vue` into `IconCheck.vue` and used by both.

### 3.2 Files, per part

**Part 1 · rules and texts (pure, nothing visible)**

`src/lib/calendar.ts` (new)

- `CALENDAR_DAYS = 35`.
- `weekStart(date): string`: the Monday of that week (UTC arithmetic like `addDays`, `src/lib/localDate.ts:31`).
- `calendarDays(today, page): string[]`: 35 dates from `addDays(weekStart(today), page * 35)`. Page 0 starts with this week; negative is back.
- `earliestPage(today): number`: the lowest page whose first day is on or after `addDays(today, -TASK_WINDOW_DAYS)`. Today 2026-12-30 gives −2 (starts 2026-10-19).
- `dayMarks(tasks, todoListId, today): Map<string, { open: number; done: number }>`: one pass; done → `completedOn`; open with `plannedDate >= today` → `plannedDate`.

`src/lib/taskFormat.ts` (additions, own forms, no `Intl`)

- `WEEKDAYS_SHORT = ["ma","di","wo","do","vr","za","zo"]`, months long (`januari` …) and short (`jan, feb, mrt, apr, mei, jun, jul, aug, sep, okt, nov, dec`).
- `formatCalendarRange(start, end, today)`: `28 dec – 31 jan`; a date outside this year gets its year (`28 dec – 31 jan 2027`, `28 dec 2026 – 31 jan`); both in the same other year: once, at the end (`1 feb – 7 mrt 2027`).
- `formatCalendarCell(date)`: `30`, or `1 jan` on the first of a month.
- `formatCalendarDay(date, today)`: `woensdag 30 december`, with the year outside this year (`vrijdag 1 januari 2027`). The heading above the rows is this with a capital first letter plus the open count: `Woensdag 30 december (3)`.
- `formatCalendarDayLabel(date, today, open, done)` and `formatUnassignedLabel(count)`: the screen reader names of §6 Q4.

Specs: `calendar.spec.ts` (Monday first, also when today is a Sunday; month end; year end 2026-12-28 → 2027-01-31; 29 February 2028; the clock-change weeks of 2026-03-29 and 2026-10-25 hold seven different days; `earliestPage` for several days, also when the cut-off is a Monday; `dayMarks` equals `tasksForDay` for every day of a sample and leaves rolled-over and other lists' tasks out) and the `taskFormat.spec.ts` additions.

**Part 2 · the new parts**

`src/components/icons/IconCheck.vue` (the lists' existing check, moved, not a new icon): the path of `UiCheck.vue` (`m5 12 4 4L19 6`); `UiCheck` uses it, no visible change.

`src/components/ui/UiDayCell.vue` (new), a `<button type="button">`

- Props: `variant?: "day" | "wide"` (default `day`), `text: string`, `label: string` (accessible name), `open?: number`, `done?: number`, `selected: boolean` → `aria-pressed`, `today?: boolean` → `aria-current="date"`, `past?: boolean` → `data-past`, `changed?: boolean` → `data-changed`.
- Mark: `day`: `open > 0` → the number; else `done > 0` → `IconCheck`; else empty (the 14 px line stays). `wide`: always the number.
- Events: the native `click`. Exposes `focus()`.
- Look: the values of the drawing's `.ui-daycell` rules (quoted in §2), as utilities on tokens. Today's border is written so that the tint wins without relying on order: `aria-[current=date]:not-data-changed:border-accent`. `motion-reduce:transition-none`.

`src/components/ui/UiWeekGrid.vue` (new)

- Props: `days: { date, text, label, open, done, today, past, changed }[]` (a multiple of 7), `label: string` (name of the group). `v-model: string | null` = the chosen date (`null`: none, for example when `Niet ingepland` is chosen).
- Events: `update:modelValue` (click, Enter, Space), `page: [{ direction: -1 | 1; focus: string }]` when the keyboard leaves the 35 days.
- Exposes `focusDay(date)`.
- Keyboard, mirroring `UiSegmented`'s roving tabindex and template refs: Left/Right one day, Up/Down one week, Home/End first/last day of the week, PageUp/PageDown five weeks. The tab stop is the chosen day if shown, else today if shown, else the first day.
- Markup: `role="group"`, a row of seven `aria-hidden` day names, then the cells; `grid grid-cols-7 gap-[2px]`.

`src/components/TaskRow.vue`: prop `handle?: boolean` (default `true`); `false` leaves the drag handle out and uses the drawing's left padding (11 px).

`src/components/ui/UiIconButton.vue`: the outline variant gets a look for `disabled` (token `disabled`, no hover, default cursor). Approved by the user (d11).

Specs: `UiDayCell.spec.ts` (attributes and its own class map), `UiWeekGrid.spec.ts` (35 cells, names hidden, one tab stop, every key, `page` at the edges, model on click), additions to `TaskRow.spec.ts` and `UiIconButton.spec.ts`. `AGENTS.md` §4 and §9 name the new parts. `tokens.spec.ts` stays green without a change.

**Part 3 · the calendar itself (not reachable yet)**

`src/composables/useTaskCalendar.ts` (new): `useTaskCalendar(todoListId)`

- State: `page` (0), `selectedDay: string | null` (today; `null` = `Niet ingepland`).
- Returns `days`, `rangeTitle`, `canGoBack` (`page > earliestPage(today)`), `goBack()`, `goAhead()`, `selectDay(date)`, `selectUnassigned()`, `dayTasks` (`tasksForDay`), `unassigned` (`unassignedTasks`), `isHome`, `goHome()`.
- Follows `useToday()` like `useTaskDay`: when the date changes and today was chosen, the new today is chosen; the page is counted from the new week.

`src/components/TaskCalendar.vue` (new)

- Props `todoListId: string`, `active: boolean`. Emits `open-day: [date: string]`. Exposes `handleBack(): boolean`.
- Template, top to bottom as drawn: the header (the markup of `TasksSection.vue:362-430`: two `UiIconButton` outline arrows `Vijf weken eerder` / `Vijf weken later`, an `h2` with the range and `5 weken`, `aria-live="polite"`); `UiWeekGrid`; `UiDayCell variant="wide"` `Niet ingepland`; the panel, keyed by the selection, `animate-fade` with `motion-reduce:animate-none`: `UiEyebrow`, `TaskRow :handle="false"` rows (at most 8, `UiButton variant="text"` `Toon alle N` / `Toon minder`, reset when the selection changes), the empty text (`Niets gepland.` / `Alles is ingepland.`, class of `TasksSection.vue:489`), and for a day `UiButton variant="text"` `Open deze dag`.
- Rows behave as in "Per dag": `toggleTask`, the pencil opens `TaskDetailDialog` (`v-if`), delete in two taps through `useArmedConfirm`. No add field.
- `active` false: close the dialog, disarm. `handleBack()`: disarm a waiting delete; else if not home, go home (this week, today chosen); else `false`.

Specs: `useTaskCalendar.spec.ts` and `TaskCalendar.spec.ts` (counts and check per day, today and chosen attributes, tick changes the cell at once, unassigned, cap and `Toon alle`, empty and very long list, paging keeps the selection, back arrow off at the oldest page, `open-day`, `handleBack` order, midnight).

**Part 4 · the tint after a sync**

- `useTasks.ts`: `lastPull = shallowRef<{ before: readonly Task[]; after: readonly Task[] } | null>(null)`, set in `pullFromServer` around `tasks.value = merged` (`:548`), cleared in the store's reset, returned by `useTasks()`. Not stored, no request.
- `calendar.ts`: `changedByPull(before, after, todoListId, today): { days: string[]; unassigned: boolean; taskIds: string[] }`: days whose `open`/`done` differ, whether the unassigned count differs, and the tasks of this list that are new or whose `name`, `plannedDate` or `completedOn` differ. Empty when `before` holds no task at all.
- `src/composables/useChangedTint.ts` (new): watches `lastPull` while the calendar is active; exposes `changedDays`, `unassignedChanged`, `changedTaskIds`; one timer of `CHANGED_TINT_MS = 2000`, restarted by a new pull, cleared when the calendar is hidden or unmounted.
- `TaskRow.vue`: prop `changed?: boolean` → `data-changed` with the same two tokens. `TaskCalendar` passes `changed` to cells, the wide button and rows.

Specs: `changedByPull` (added, moved between two days, done, deleted, unassigned, another list, own change, first fill), `useChangedTint` with fake timers, `TaskCalendar` (a day that is not chosen gets `data-changed` and loses it after 2000 ms; same attributes with reduced motion), `useTasks` (a pull sets `lastPull`).

**Part 5 · the switch (from here the user sees it)**

- `storage.ts`: `loadTodoTab` / `saveTodoTab` for `lijstjes:todo-tab:<userId>`, added to `clearUserData`. `src/types/app.ts`: `TodoTab = "overview" | "day"`.
- `useLists.ts`: `activeTodoTab` (default `"day"`), read in `hydrate`, reset in `reset` (`:207-218`), `setActiveTodoTab(tab)` saves.
- `TodoListDetailView.vue`: under the back row `UiSegmented` (`label="Weergave van de takenlijst"`, options `Overzicht` | `Per dag`); `TasksSection` and `TaskCalendar` both mounted, `v-show` on the tab, `active` = list open and tab shown; `@open-day` → `tasksSection.showDate(date)` + `setActiveTodoTab("day")`; `onBack` asks the shown one's `handleBack()`.
- `useTaskDay.ts` gets `showDate(date)`; `TasksSection` exposes it next to `handleBack`.
- `App.vue:108-114`: `activeTodoTab` joins the scroll-to-top watcher.
- `AGENTS.md` §4, §8.13 (the new key, the back order on the calendar), §8.18 (the calendar), §9. `CHANGELOG.md` under `## [Nog niet uitgebracht]` → `### Taken`, not under 1.6.0. A Maestro flow `tasks-calendar.yaml` (open a list, `Overzicht`, tap a day, `Open deze dag`, back).

Specs: `storage.todoTab.spec.ts`, `useLists` (default, remembered, reset), `TodoListDetailView.spec.ts` (opens on "Per dag" the first time, remembers, a view stored by an older version still opens, `Open deze dag`, back order per tab, the count of LST-0074 unchanged).

### 3.3 The stack

| #   | Part              | Lines with specs | Works alone because                                                            |
| --- | ----------------- | ---------------- | ------------------------------------------------------------------------------ |
| 1   | Rules and texts   | about 550        | pure functions, used by nothing yet                                            |
| 2   | The new parts     | about 650        | primitives with their own specs; `UiCheck` and `TaskRow` unchanged for callers |
| 3   | The calendar      | about 700        | a complete component, mounted nowhere                                          |
| 4   | Tint after a sync | about 400        | adds one ref to the store and a state to cells and rows                        |
| 5   | The switch        | about 550        | wires it in; the only part the user sees                                       |

About 2850 lines. Each branch stacks on the one before; the first on `feat/lst-0079-task-pencil` (or on `development` once #112 and #114 are merged).

## 4. Recommendation

Build the five parts in this order after the user approves the page. Nothing is visible until part 5, so no half calendar reaches a build. Take my suggestions for the five questions of §6; only Q1 holds something new to look at (the greyed-out arrow).

## 5. Risks

- **Checks.** GitHub Actions is blocked by a billing limit since 2026-12-30 (status.md); every part is verified locally (specs, type check, Prettier, the 360 screenshots of AGENTS §9).
- **Today's border against the tint.** Two states set the border colour. The plan writes the today rule as "not while changed"; a spec in `UiDayCell.spec.ts` fixes it. No `!important`.
- **The edge of the 90 days.** The days between the cut-off and the oldest full page (0 to 34 days, 18 today) are on the phone but not in the calendar. That is the price of never showing a half-known week. They stay in "Per dag".
- **A phone that was offline for long.** The bound is counted from today, the store was filled at the last sync. The store then holds more than 90 days back from today, never less, so a shown day is never missing tasks.
- **First fill.** With the rule "no tint when nothing was on the phone", an account with no task at all that gets its first task from another phone shows no tint once. Accepted for simplicity.
- **320 px screens.** Cells would be 38.8 wide, under the 44 tap size. The app's minimum is 360; nothing in the plan makes 320 worse than elsewhere.
- **Performance.** `dayMarks` is one pass over the tasks per change; `changedByPull` two passes per pull. No concern at the sizes the 90-day window allows.
- **No data, security or migration risk:** no request, table, policy or stored format changes; one new local key.

## 6. Open questions

Answered by the drawing or an existing rule (no question):

- A day with open and done tasks: the number wins, the check shows only when nothing is open (drawing).
- Today: `accent` border; the chosen day is filled; the tint replaces both for two seconds (drawing).
- Past days: a check when something was done, empty otherwise; an open task from a past day is in `Niet ingepland` (`taskSelectors.ts:30-65`).
- Rows: check, name, pencil, bin; a tap on the name ticks (LST-0079, decided after the drawing).
- A done row shows its time, as in "Per dag" (`TaskRow.vue:57-60`).
- Months as words on the calendar while "Per dag" writes `30-12` (drawing).
- `Toon alle N` / `Toon minder` on the existing text button (drawing).
- The tab is remembered per phone, not per list (research 07 and the decision text).

For the user, each with my suggestion (drawn on the page):

1. **How far back?** The drawing stops the back arrow at the oldest five weeks the phone holds completely (today: from 19 October), so no day looks empty while something was done. The greyed-out arrow is **new**: `UiIconButton` has no look for "off". _Suggestion: stop there, greyed-out arrow as drawn, on the existing `disabled` colour._
2. **How far ahead?** The drawing stopped after three steps only because its made-up tasks ran out. _Suggestion: no limit, like "Per dag"._
3. **The year.** _Suggestion: the app's own rule, a date outside this year gets its year: `28 dec – 31 jan 2027`, `VRIJDAG 1 JANUARI 2027 (2)`, in January `28 dec 2026 – 31 jan`._
4. **Screen reader names.** _Suggestion:_ `woensdag 30 december, 3 open taken, 2 afgerond` · `donderdag 31 december, 2 open taken` · `dinsdag 29 december, 2 afgerond` · `vrijdag 1 januari 2027, geen taken` · `Niet ingepland, 4 taken`. Chosen and today come from `aria-pressed` and `aria-current`. Arrows `Vijf weken eerder` / `Vijf weken later`, switch `Weergave van de takenlijst`.
5. **Android back on the calendar.** _Suggestion: as in "Per dag": cancel a waiting delete, then back to this week with today chosen, then leave the list._

## 7. Proposed issues

Not created (the handoff says no). Five parts under LST-0075, in order. Each body ends with: stacks on the part before; tokens and `Ui*` primitives only; specs check attributes, not classes; verified locally while Actions is blocked; plan: `docs/research/09-calendar-plan.md` §3.2.

**1 · Calendar: weeks, counts and texts (LST-0075, part 1 of 5)**
Pure rules for the calendar, used by nothing yet. Done when: `src/lib/calendar.ts` has `weekStart`, `calendarDays`, `earliestPage` and `dayMarks` as in the plan; `taskFormat.ts` has the short day names, the month names, the range title, the cell text, the day title and the screen reader names; specs cover Monday first, month and year ends, 29 February, the clock-change weeks, the oldest page, and prove `dayMarks` equals `tasksForDay` and leaves rolled-over tasks out. About 550 lines.

**2 · Calendar: the lists' check, day cell, week grid, row without handle (LST-0075, part 2 of 5)**
The approved parts as primitives, not used on a screen yet. Done when: the check from the regular lists is moved out of `UiCheck.vue` into `IconCheck.vue` and used by both, with no second drawing of it and no visible change in the lists; `UiDayCell.vue` (day and wide) shows the count or the check and carries `aria-pressed`, `aria-current="date"`, `data-past`, `data-changed`; `UiWeekGrid.vue` shows day names and 35 cells with one tab stop, arrows, Home/End, PageUp/PageDown and a `page` event at the edges; `TaskRow` has `handle` (default on); the arrow button has its greyed-out look (approved 2026-12-30), on the existing `disabled` colour; seven cells are at least 44 by 44 at 360 in light and dark; AGENTS §4 and §9 name the parts; no new token. About 650 lines.

**3 · Calendar: the overview itself (LST-0075, part 3 of 5)**
The complete calendar as a component that is mounted nowhere yet. Done when: `useTaskCalendar` and `TaskCalendar.vue` exist as in the plan; five weeks from this week, arrows per five weeks, the back arrow off at the oldest full page; a tap lists the day, `Niet ingepland (n)` lists the rest; rows tick, open the details and delete in two taps; at most 8 rows with `Toon alle N`; `Niets gepland.` and `Alles is ingepland.`; `Open deze dag` emits the date; it reads the same store as "Per dag" and works offline; specs cover counts, attributes, paging, the cap, empty and very long lists, midnight and the back order. About 700 lines.

**4 · Calendar: tint a day a sync changed (LST-0075, part 4 of 5)**
Done when: `useTasks` exposes `lastPull` (before and after one pull) without a change to the merge, the requests or storage; `changedByPull` names the changed days, the unassigned count and the changed tasks of one list; cells, the wide button and rows carry `data-changed` for 2000 ms, also when another day is chosen; a change made on this phone and the first fill do not tint; with reduced motion the same states appear without a transition; specs with fake timers. About 400 lines.

**5 · Calendar: the switch Overzicht | Per dag (LST-0075, part 5 of 5)**
Makes the calendar reachable. Done when: `UiSegmented` sits under the back row; a list opens on "Per dag" the first time and on the last used view after that (`lijstjes:todo-tab:<userId>`, cleared with the other user data); a view stored by an older version still opens; `Open deze dag` opens "Per dag" on that date; the Android back button follows the agreed order on both views; the open count of LST-0074 is unchanged; AGENTS §4, §8.13, §8.18 and §9 are updated; the changelog line is under "Nog niet uitgebracht"; a Maestro flow covers it. About 550 lines.

## 8. Sources

- Handoff `.mission-control/projects/lijsten/handoffs/calendar.md`; `status.md`; Kendo LST-0075 (read-only view).
- The approved drawing: project artifact `Lijsten · mocks`, `pages/lst-0075.html` (option C: styles, texts, behaviour).
- `docs/research/07-task-list-overview.md`, `08-choices.md`.
- Worktree `Lijsten-lst-0079` at `2dee70b`: `src/App.vue`, `src/components/TodoListDetailView.vue`, `TasksSection.vue`, `TaskRow.vue`, `ui/UiSegmented.vue`, `ui/UiCheck.vue`, `ui/UiIconButton.vue`, `ui/UiButton.vue`, `src/composables/useTasks.ts`, `useTaskDay.ts`, `useLists.ts`, `useSync.ts`, `src/lib/taskSelectors.ts`, `taskFormat.ts`, `pullMerge.ts`, `sync.ts`, `storage.ts`, `localDate.ts`, `src/styles/tokens.css`, `tokens.spec.ts`, `AGENTS.md` §4, §8.13, §8.17-8.20, §9, `CHANGELOG.md`, `.maestro/`.
- One local render of the page's drawing (headless, muted, the app's own font files, no dev server, no outside request) for the cell and heading widths.
