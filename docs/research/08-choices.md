# 08 · Product choices (reports 25, 27, 28 and LST-0070, LST-0071, LST-0076)

Navigator:choices, 2026-12-30. Checkout `development` at c61e9ee. Read-only research; nothing here is built.

Drawings: one page per choice on the project artifact "Lijsten · mocks",
`https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi`. Made-up data only.

## 1. Question

Six items wait on a choice only the user can make. For each one this file gives: the one decision,
the options with what they mean for the person using the app, a recommendation, a drawing where the
look changes, and what it takes to build (and what can be built without the choice).

Order: report 25, LST-0071, LST-0070, report 28, report 27, LST-0076.

---

## Choice 1 · Report 25: edit button on a task

Drawing: `https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi#report-25` (tappable, light and dark).

### The decision

Editing a task moves to a pencil button on its row. What should a tap on the task's name do from
then on: tick the task off, or nothing?

### What I found

- Today the name is a button that opens the details: `src/components/TaskRow.vue:115-123`
  (`aria-haspopup="dialog"`, `data-testid="task-name"`, `@click="emit('open')"`). The only tick target
  is the 20 px box (`UiCheck`, hit area 44 px).
- `TasksSection.vue:463` turns `@open` into `openTaskId = task.id`; the dialog is
  `TaskDetailDialog` (`TasksSection.vue:532-534`).
- Items in a shopping list already work the other way round: a tap on the item text ticks it
  (`src/components/ItemRow.vue:120-124`) and a pencil button edits it (`ItemRow.vue:126-135`,
  `UiIconButton variant="ghost" reveal`, label `Item aanpassen`). The pencil drawing is inline
  there; `src/components/icons/` only has `IconDragHandle` and `IconTrash`.
- AGENTS.md §8.19 records the current rule ("tikken op de taaknaam" opens `TaskDetailDialog`), so
  that text changes with either option.
- Room at 360 px (page padding 18 px each side, `App.vue:224`; row padding and gaps from
  `TaskRow.vue`): the name column is 200 px today and 131 px on a rolled-over task that shows
  `was: 28-12`. A pencil button costs 30 px plus an 11 px gap: about 159 px and 90 px. A done task
  with a time (`14:02`) keeps about 116 px.
- Ticking sets the finish day to today: `src/composables/useTasks.ts:299-309`
  (`completedOn` = local today on tick, `null` on untick).

### Options

|                                         | What it means for the person using the app                                                            | Effort                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------- |
| **A. A tap on the name ticks the task** | The whole name is a tick target, the same as an item in a list. The pencil opens the details.         | Small                        |
| **B. A tap on the name does nothing**   | Only the small box ticks; a stray tap on a name never changes anything. The pencil opens the details. | Small (slightly less than A) |

Keeping "tap on the name opens the details" next to the pencil is left out: the report asks to move
editing off the name.

In both options the pencil sits left of the bin, opens the details in one tap (no arming), and shows
on hover on wide screens like the bin does (`reveal`).

### Recommendation

**A.** List items already work this way, so one habit covers both halves of the app, and ticking is
the most frequent action on the page. A wrong tap is undone by tapping again.

### Risks

- **Finish day of older tasks (A makes an existing risk bigger).** Un-ticking and re-ticking a task
  that was finished on an earlier day gives it today as finish day (`useTasks.ts:299-309`). That is
  already so with the box; in A the name is a larger target for the same slip.
- **Narrower names at 360 px** in both options: long names wrap one line sooner, most on rolled-over
  tasks (about 90 px). The drawing shows it.
- **Touch areas.** Two 30 px ghost buttons with an 11 px gap have 44 px hit areas that overlap by
  3 px. `ItemRow` has the same today; no new rule is broken.
- **Focus.** After the dialog closes, focus has to return to the pencil button, not the name.
- **LST-0075 (overview drawing by Navigator:overview).** Its option B shows one long list of rows;
  there the same answer applies to every row, so this choice is best taken before or with LST-0075.

### New elements

None that need a design decision: the pencil is the icon list items already have, in the same
`UiIconButton ghost`. One new screen-reader text: `Taak bewerken: <naam>` (list items say
`Item aanpassen`).

### What it takes to build

- `src/components/TaskRow.vue`: add the pencil button (emits `open`); the name becomes plain text
  that toggles (A) or does nothing (B); drop `aria-haspopup` from the name.
- `src/components/icons/IconPencil.vue` (new file, the existing path moved out of `ItemRow.vue`) and
  `ItemRow.vue` using it. A code move, no new look.
- `TasksSection.vue`: wiring stays (`@open`); focus return to the pencil.
- Tests: the 13 uses of `[data-testid=task-name]` as "open" in `TaskRow.spec.ts` (2),
  `TasksSection.spec.ts` (6), `TaskDetailDialog.move.spec.ts` (3), `TodoListDetailView.spec.ts` (1)
  move to the pencil; new cases for the name tap. `.maestro/` flows do not use the name tap.
- `AGENTS.md` §8.18/§8.19 text.
- Size: one component plus specs, well under 200 lines.
- **Can be built without the choice:** `IconPencil` and the pencil button itself. Only what the name
  tap does waits.

### Open questions

1. A or B? Suggested: **A**.
2. Only if A: should a tap on the name of a task that is already done un-tick it, or only ever tick?
   Suggested: **tick and un-tick**, the same as the box and as list items; a one-way name would be a
   second rule to remember.

---

## Choice 2 · LST-0071: full local storage

Drawing: `https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi#lst-0071` (light and dark).

### The decision

When the phone has no room left, a change is not kept and today the app says nothing. How should it
tell you: a banner at the top, a line where you typed, or a popup?

### What I found

- Every change writes the queue first and only then the screen and the cache:
  `src/composables/useLists.ts:76-89` (`enqueue` → `saveQueue`), same in `useTasks.ts:110-123` and
  `useTodoLists.ts:69-82`. `saveQueue` is a bare `setItem` (`src/lib/storage.ts:100-106`). When
  storage is full it throws and nothing changes (by design, LST-0058).
- Nothing catches that throw: `src/main.ts:7` is `createApp(App).mount("#app")` with no
  `errorHandler`; no `onErrorCaptured` or `try/catch` at the call sites.
- What you typed survives: `ListDetailView.vue:144-146` clears the field after `addItem`, which is
  never reached; `TaskAddRow.vue:44-49` clears only on `result.ok`.
- Message looks that exist:
  - a red line under a field: `text-sm text-negative` with `role="alert"`
    (`ListsOverview.vue:159`, `TodoListsOverview.vue:181`, `TaskAddRow.vue:93-99`,
    `TaskDetailDialog.vue:146`, `ConfirmDeleteDialog.vue:110-116`);
  - one banner, green only, written inline in `App.vue:227-233` (fixed at the top, pill shape,
    `border-success-line bg-success-soft text-success shadow-md`), shown for 5 s
    (`VERIFIED_BANNER_MS`, `App.vue:69`);
  - `UiDialog` (sm) with a title and buttons.
- Colours: red has `--color-negative` and `--color-negative-soft` (the sync pill's error look,
  `SyncIndicator.vue:116`); there is no red edge colour like `--color-success-line`
  (`tokens.css:28-29, 60-62`). Red text on soft red is 5.15:1 in light and 6.01:1 in dark (AA).
- The sync layer already survives a full storage (`useSync.spec.ts:209-221`); this issue is only
  about changes the person makes.

### Options

|                                   | What it means for the person using the app                                                                                                                   | Effort                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| **A. A banner at the top**        | The green banner's shape in red, for every kind of change, gone after 5 seconds. Nothing to close. Covers the page title while it shows.                     | Small to medium                      |
| **B. A red line where you typed** | The existing red line under the field, until you type again. Ticking, deleting and dragging have no field, so those still need A: two looks for one problem. | Medium (A plus the per-field wiring) |
| **C. A popup you close**          | A small dialog that cannot be missed. While storage stays full it returns at every tap and must be closed each time.                                         | Small to medium                      |

Proposed text in all three: `Opslag op dit apparaat is vol. Je wijziging is niet bewaard.` (two lines
in the banner at 360 px). Short form `Opslag op dit apparaat is vol.` fits one line but leaves out
that the change is gone. C adds a title: `Opslag is vol`, button `Sluiten`.

### Recommendation

**A.** The problem can hit any change, also a tick or a drag where there is no field. One banner
covers them all, sits where the app already shows its banner, and needs no closing.

### Risks

- **No way out is offered.** Deleting something also writes the queue first, so it fails too when
  storage is full. The message can say what happened, not how to fix it. Hitting the limit with
  plain text lists is very unlikely (the browser limit is around 5 MB per site), which fits the Low
  priority; a remedy would be a separate issue.
- **Changes started outside a Vue handler** (the drag listeners on `window`,
  `useDragMove.ts:119-122`) do not reach Vue's `errorHandler`; they need the same catch.
- **Only this error may be swallowed.** A global handler must recognise the storage error and pass
  every other error on unchanged, or real bugs go silent.
- **§7.5**: the raw error text never reaches the screen; the text is a fixed constant in
  `errorMessages.ts`.

### New elements

- A: the banner in red. Existing shape, existing reds, no edge line (no red edge colour exists; one
  would be a new token and the user's call). In code the banner becomes a small primitive
  (`UiBanner`, tones success and negative) instead of the inline `<p>` in `App.vue`: same look, new
  component.
- B: none. C: no new look; new title text.

### What it takes to build (option A)

- `src/lib/storage.ts`: wrap `setItem` so a quota error becomes one typed `StorageFullError`.
- `src/lib/errorMessages.ts`: constant `STORAGE_FULL`.
- `src/main.ts` (+ a small composable, e.g. `useNotice`): `app.config.errorHandler` that turns
  `StorageFullError` into the notice and passes everything else on; the same catch around the drag
  commit in `useDragMove.ts`.
- `src/components/ui/UiBanner.vue` (+ spec): the banner as a primitive; `App.vue` uses it for the
  green and the red one.
- Tests: storage wrapper spec, handler spec (shows the Dutch text, never the raw error, other errors
  still surface), one view spec (failed add keeps the typed text and shows the banner).
- `AGENTS.md` §7.5 (text) and §9 (primitive list).
- Size: about 150-250 lines with specs.
- **Can be built without the choice:** `StorageFullError`, the `STORAGE_FULL` text constant and the
  global catch with its specs. Only where the text appears waits. The wording itself is part of the
  choice.

### Open questions

1. A, B or C? Suggested: **A**.
2. The text: both sentences, or only the first? Suggested: **both**.

Status (2026-12-30): queued by the commander as written, with both sentences as the text.

## Choice 3 · LST-0070: see and discard a refused change

Drawing: https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi#lst-0070

### The decision

Sometimes the server keeps refusing one of your changes. The sync dot then stays red, and today you
cannot see which change it is or get rid of it. Where should you find these changes: behind the red
dot, or in the menu?

### What I found

- A change the server refuses three times in a row is parked: it stays in the outbox with
  `parkedAt`, is no longer retried automatically and no longer holds the rest up
  (`src/types/sync.ts:66-70`, `src/lib/outbox.ts:359`, AGENTS.md §7.3 "Parkeren").
- While one is parked the pill stays red with `Fout bij synchroniseren` and the sync time stands
  still (AGENTS.md:259-260). A tap on the pill does a full sync, which retries each parked change
  once (`SyncIndicator.vue`, `useSync.ts:562` `syncNow: syncWithServer`).
- Nothing in the UI shows a failed change. That is a recorded choice: "Er staat geen tekst onder de
  pill — de foutmelding en mislukte operaties worden niet in de UI getoond (bewuste keuze van de
  gebruiker)" (AGENTS.md:276). `useSync` keeps `lastError`, but no component reads it. Any option
  here changes that rule in part: the pages still show nothing, a popup shows the changes on request.
- What a parked entry holds decides what a line can say (`src/types/sync.ts:75-160`):
  create and update entries carry the whole item, task or task list, so the name comes from the
  entry itself, also when the item is no longer in the cache (edge cases (a) and (b) of comment
  #34). Delete entries carry only ids (`item.delete`: `itemId`, `listId`; `task.delete`: `taskId`),
  so the name is gone: the line can say `Een item` and, where the list still exists, which list.
  Reorder entries carry the ids of a list.
- The error code is stored for diagnosis only and must never be shown (`lastCode`, §7.5), so a line
  cannot say why the server refused.
- The pull already keeps the local version only for the keys of parked changes (`pinnedKeys`,
  `src/lib/outbox.ts:497`, `src/lib/pullMerge.ts`). Remove the entry and its keys are no longer
  pinned: the next pull brings the server version. "Take the server version" therefore needs no new
  merge code, only the removal plus a full sync. Not run, read from the code and §7.3.
- Changes that wait behind a parked one (`readyEntries`, `src/lib/outbox.ts:474`) would go out once
  it is removed. Behind a refused create they would be refused in turn (the list or item does not
  exist on the server), so discarding a create has to take what waits behind it along.
- The account menu is on the start page only (`HomeView.vue:80`); the pill is on all three pages.
  The menu order is fixed in AGENTS.md §8.8 (`Weergave`, `Account`, email, `Uitloggen`).
- A two-tap confirm without a dialog exists for deleting (§8.6: first tap turns the button orange
  for 5 s, second tap does it; `UiButton` `armed`).

### Options

The popup is the same in all three: `UiDialog` (sm), eyebrow `Synchronisatie`, title
`Niet verstuurd`, the sentence `Deze wijzigingen kon de server niet verwerken. Probeer het opnieuw
of gooi ze weg.`, one line per refused change (name, under it what was done and where) with a
two-tap `Weggooien`, and `Probeer opnieuw` at the bottom.

|                             | What you get                                                                                                 | For                                                                                         | Against                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **A. Tap the red sync dot** | While a change is refused, a tap on the red dot opens the popup.                                             | The dot is what says something is wrong and it is on every page. Nothing new on the screen. | A tap on the red dot no longer retries at once in that case; retry is one tap further, in the popup. |
| **B. A line in the menu**   | The menu gets a block `Synchronisatie` with `Niet verstuurd (3)`; it opens the popup. The dot keeps its tap. | The dot behaves as today.                                                                   | Start page only; nothing points at the menu, so it is easy to miss. Changes the fixed menu order.    |
| **C. Both**                 | The tap of A and the line of B.                                                                              | Two ways in.                                                                                | The menu block is extra to build and keep right for little gain.                                     |

### Recommendation

**A.** The red dot is where the app says something is wrong, so that is where a person taps. It is on
every page and needs no new element. With only a lost connection (nothing parked) the tap keeps
retrying at once, as today.

### Risks

- **Discarding loses the change for good.** Hence the two taps. Discarding a refused new list takes
  everything in that list along; the popup has to say so before the second tap, or the line has to
  (not drawn: build detail to settle, suggested as the armed button's `aria-label` plus the sub line).
- **Offline discard.** The entry can be removed offline, but the server version only arrives with the
  next pull; until then the item still shows the discarded change. Suggested: allow it, the next sync
  corrects it.
- **Deleted items have no name** in the line. Storing the name in new delete entries would fix that
  for future ones (a type change in `src/types/sync.ts`; old entries stay nameless).
- **A temporary problem that looks permanent** (a missing column during a deploy, §7.3) also parks.
  A user may then throw away a change that would have gone through at the next sync. The sentence in
  the popup puts `Probeer het opnieuw` first for that reason.
- LST-0076 (pill too wide at 360 px) is untouched: no option changes the pill's text or look.

### New elements

- The popup, all options: dialog, title, outline button and the orange two-tap button exist. The
  lines in it are a new arrangement of existing parts (two text sizes, the row line colour, a text
  button). No new colour, icon or token.
- A: nothing more.
- B and C: a new block in the account menu, so §8.8 changes. Drawn in the look of `Uitloggen`. A mark
  on the menu button to draw the eye would be a new element; not drawn, the user's call.

### What it takes to build (option A)

- `src/lib/outbox.ts`: `discardEntry(queue, opId)` that removes the entry and, for a create, what
  waits behind it; plus `describeEntry` (or its own file) that turns an entry into the Dutch line.
- `src/lib/sync.ts`, `src/composables/useSync.ts`: expose the parked entries of both queues and
  `discardParked(opId)` (remove, save the queue, full sync).
- New `src/components/ParkedChangesDialog.vue` on `UiDialog`, `UiButton` (`text` with `armed`,
  `outline`) and `useArmedConfirm`.
- `src/components/SyncIndicator.vue`: while parked changes exist the tap opens the dialog; the
  `aria-label` says so.
- Tests: outbox specs for discard per kind, lists and tasks, with the cascade and both edge cases of
  comment #34; a dialog spec (lines, two taps, closes when empty); a pill spec (tap opens the dialog
  only when something is parked).
- `AGENTS.md` §7.3 (discard), §7.4 (what the tap does, and that failed changes are shown on request).
- Size: about 350-500 lines with specs.
- **Can be built without the choice:** `discardEntry` with its cascade and specs, `describeEntry`,
  and the `useSync` wiring. The dialog itself is the same in every option but its look and words are
  on the drawing for the user to approve, so it waits with the entrance.

### Open questions

1. A, B or C? Suggested: **A**.
2. The words: `Niet verstuurd`, `Weggooien`, and the sentence above. Suggested: as drawn.

Status (2026-12-30): queued by the commander with recommendation A.

## Choice 4 · Report 28: light theme and contrast

Drawing: https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi#report-28

### The decision

In the light look, five things are too faint to read well by the accessibility norm (WCAG AA).
Darken them, and if so: keep the bright orange and put dark text on it, or make the orange itself
darker?

### What I found

Contrast worked out from `src/styles/tokens.css` (light block, lines 20-62) with the WCAG formula.
Backgrounds: paper `#f7f1e8`, surface `#fffdfa`, an item row (`--color-row`, 42% surface on paper)
`#faf6f0`.

| Where                   | Tokens                             | Report | Measured                                    | Norm |
| ----------------------- | ---------------------------------- | ------ | ------------------------------------------- | ---- |
| Grey text               | `muted` `#938a80` on paper         | 3.0    | 3.02 (3.34 on surface)                      | 4.5  |
| Orange text             | `accent` `#e66d35` on paper        | 2.8    | 2.83 (3.13 on surface)                      | 4.5  |
| White on orange buttons | `on-accent` `#fff` on `accent`     | 3.2    | 3.18                                        | 4.5  |
| Hint in the add fields  | `placeholder` `#b2a79b` on surface | 2.3    | 2.33                                        | 4.5  |
| Tick box edge           | `check-line` `#c8b9aa`             | 1.9    | 1.88 on surface, 1.78 on the row it sits on | 3.0  |

All five hold. The report's proposed fix does not get all the way:

- **Grey `#756c62`:** 4.59 on paper, but the time inside the sync pill is `text-muted` on a tinted
  background (`SyncIndicator.vue`): 4.00 on the red pill, 4.37 on the green. `#6b6258` passes
  everywhere (5.32 paper, 4.64 red pill, 5.07 green pill, 4.69 on `accent-soft`).
- **"Accent text → the darker accent":** `accent-dark` `#ce5925` gives 3.68 on paper and 4.07 on
  surface. Not enough. Orange words need about `#b84a1b` (4.64 on paper) or, to pass on the soft
  orange hover background as well, `#ab4317` (5.27 paper, 5.83 surface, 4.65 on `accent-soft`).
- **Dark text on orange buttons:** `#1b1815` (the dark theme's `on-accent`) on `accent` gives 5.56.
  On today's hover colour `accent-dark` it gives 4.28: the hover of a solid button then needs a new
  value (in the dark theme hover goes lighter: `tokens.css:146-147`).
- **Hint and tick box edge** are not in the proposal. The other fields already use
  `field-placeholder` `#757575` (4.54 on surface); a tick box edge of `#8a8075` gives 3.60 on the
  row.

Where the colours are used: `text-muted` 35 places, `text-accent` 9 text uses (`UiEyebrow`,
`UiButton` secondary and text, error lines in the four auth views, the arrow on `OverviewCard`,
`OverviewEmpty`), `text-accent-dark` as text in `AccountMenu.vue:110` and
`ConfirmDeleteDialog.vue:85`, `text-on-accent` 14 places, `placeholder:text-placeholder` in
`ListDetailView.vue:219` and `TaskAddRow.vue:77`, `border-check-line` once.

The dark theme meets AA already (AGENTS.md:519; spot check: muted 6.48, accent text 6.64, text on
accent 6.64) and does not change.

Also below the norm in the light theme, not in the report: the pencil and bin icons (`icon`
`#aa9e91`, 2.44 on a row; a control needs 3.0), the drag handle (`subtle` `#b9aea2`, 2.02), the
struck-through text of a ticked item (`done` `#aaa198`, 2.36), and `In wachtrij` on its yellow
(`warning` on `warning-soft`, 4.43).

### Options

Grey text, the hint and the tick box edge get the same new values in A and B.

|                                       | What you get                                                                                             | For                                                                        | Against                                                                                          |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **A. Bright orange, dark text on it** | The orange stays. Text and icons on it turn dark, as in the dark look. Orange words get a darker orange. | Keeps the app's orange, which is also the icon's. One rule for both looks. | One new colour (orange for words). Ticks and the plus are dark instead of white.                 |
| **B. A darker orange, white stays**   | The orange itself darkens to about `#b84a1b` everywhere; white on it stays.                              | No new colour; two token values.                                           | The orange changes on every screen and no longer matches the app icon (`public/icons/icon.svg`). |
| **C. Leave it**                       | Nothing changes.                                                                                         | No work, the look stays.                                                   | Five spots stay below the norm.                                                                  |

Numbers: grey 3.0 → 5.3 (A, B); orange words 2.8 → 5.3 (A), 4.6 (B); text on orange 3.2 → 5.6 (A),
5.2 (B); hint 2.3 → 4.5; tick box edge 1.8 → 3.6.

### Recommendation

**A.** The bright orange is the face of the app and A keeps it; dark text on orange is how the dark
theme already does it. B is the smaller change in code but the larger change in look.

### Risks

- The exact values are a proposal that passes the sums; the eye decides. The drawing shows them at
  phone size.
- A: the hover of solid orange buttons needs its own answer (dark text on `#ce5925` is 4.28).
  Suggested: hover goes lighter, as in the dark theme. Hover only matters with a mouse.
- `src/styles/tokens.spec.ts:74-76` pins the values of `muted` and `accent`, and line 126 demands a
  dark value for every colour token: a new token needs one.
- The other faint things (icons, handle, done text, `In wachtrij`) stay as they are unless they are
  added to this change.

### New elements

- A: one new colour token, a darker orange for text (`#ab4317`; in the dark theme equal to the
  accent). Only the user approves a new token.
- B: no new token; new values for `accent` and `accent-dark`.
- Both: new values for `muted`, `placeholder` (or the add fields switch to the existing
  `field-placeholder`) and `check-line`.

### What it takes to build

- A: `src/styles/tokens.css` (3 changed values, `on-accent`, the new text token in both blocks, the
  hover value); `text-accent` → the text token in about 9 places and the two `text-accent-dark`
  texts; `tokens.spec.ts`; AGENTS.md §9 and the theme section. About 60-100 lines.
- B: `tokens.css` (5 values) and `tokens.spec.ts`. About 20 lines.
- A contrast spec that works the ratios out from `tokens.css` would keep both themes honest
  (new, about 60 lines); suggested with either option.
- **Can be built without the choice:** nothing visible. Only the contrast spec, written to report
  today's values, could go first.

### Open questions

1. A, B or C? Suggested: **A**.
2. Add the four other faint things to the same change? Suggested: a separate report, so this choice
   stays small.

Status (2026-12-30): queued with recommendation A; **the user chose C, leave it as it is.** The
report is dismissed, the follow-up for the other faint spots (LST-0081) is closed, and light theme
contrast is not raised again. Later drawings use the existing tokens as they are.

## Choice 5 · Report 27: "Wat is er nieuw" after an update

> **Changed later (2027-01-02):** the popup is part of 1.6.0 after all, with its own three lines. The
> timing below was right on 2026-12-30 and no longer holds.

Drawing: https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi#report-27

### The decision

Should the app tell you once, after an update, what is new? If yes: a few short lines written for
each release, or the full release text?

### What I found

- **Timing is already set:** release 1.6.0 goes out without it (`status.md`: "27 what's-new popup:
  not in 1.6.0"). A yes means the release after 1.6.0.
- **The release texts are long.** `CHANGELOG.md` 1.6.0 (lines 6-84): 7 headings, 36 lines. Without
  the technical block `Onder de motorkap` (6 lines: Capacitor 9, `supabase/tasks.sql`, lint) there
  are 30 lines under 6 headings, about 4300 characters. In a popup at 360 px (text column 260 px)
  that is an estimated four to five screens of scrolling. 1.5.0 has 13 lines, 1.5.1 has 4.
- **The texts are written as release notes,** with app text in backticks and fixes next to news
  ("Een naam die niet verandert, wordt niet opnieuw verstuurd"). Nothing marks which lines matter.
- **The app does not know its own version today:** no version constant in `src` or in
  `vite.config.ts`; the number lives in `package.json:3` and `android/app/build.gradle:27`.
- **When an update arrives:** Android after an app update; the web app loads a new version on the
  next open with a connection (`public/sw.js:52-63`, pages network first). "First launch after an
  update" is the first start where the running version is newer than the one this device saw last.
- **Popups:** `UiDialog` (`src/components/ui/UiDialog.vue`) has an eyebrow, a title, a close cross
  and free content; it has no scrolling area of its own and no popup today is longer than the
  screen.
- **The menu has a fixed order** (AGENTS.md §8.8, lines 380-387: Weergave, Account, e-mail,
  Uitloggen) and exists on the start page only (`HomeView.vue:80`). A new line changes that rule.
- **After login only:** `App.vue:241-258` shows splash, password reset, the app or the login views;
  the popup belongs in the `user` branch.
- **Storage rule:** every key is per user (AGENTS.md:215). "Last version seen" then is per user per
  device; logging out clears it.

### Options

|                              | What you get                                                                                                                                                                                    | For                                                                    | Against                                                                                                          |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **A. A few short lines**     | Once after an update a popup with three to five lines of the main news, written with each release. The same popup from the menu line `Wat is er nieuw`. A release without lines opens no popup. | Read in seconds, fits one screen. Small fix releases do not interrupt. | Each release needs its short lines written (and approved with the release text).                                 |
| **B. The full release text** | The same popup with everything from the release notes, scrolling.                                                                                                                               | Nothing extra to write.                                                | Four to five screens for a big release; opens for every release; needs a scrolling popup and headings inside it. |
| **C. Not now**               | Nothing is built.                                                                                                                                                                               | No work.                                                               | Updates stay silent: new things (as `Mijn taken` in 1.6.0) have to be found.                                     |

In A and B the technical block `Onder de motorkap` is never shown.

### Recommendation

**A.** A popup that opens by itself stands between the person and their list, so it has to be
readable in a few seconds. The short lines also give a natural rule for when it opens.

### Risks

- First version that has it: nothing was stored before, so the app cannot see "this was an update".
  Suggested rule: nothing stored and this device already has cached lists → show; nothing stored and
  no cache (new install, new device, after logging out) → remember the version silently.
- The news of 1.6.0 itself is never shown by a popup, since the feature comes one release later.
- Someone who skips a release sees the newest release only (suggested), not a pile.
- The short lines are one more text per release that can drift from the release notes; keeping them
  as a block inside `CHANGELOG.md` keeps one source.
- The popup must not open over another dialog or while the splash, the e-mail confirmation or the
  password reset is on screen.

### New elements

- A and B: a menu line between `Weergave` and `Account` (changes the fixed order of §8.8); drawn in
  the look of `Uitloggen`, no new colour or icon.
- A and B: a short list of plain lines in a popup (bold first words), existing text styles.
- B only: a popup that scrolls, and headings inside a popup.

### What it takes to build (option A)

- `CHANGELOG.md`: per release a short block (for example `### In het kort`), and the rule for it in
  AGENTS.md.
- The version and the short lines into the app at build time (`vite.config.ts` + a small pure
  parser, for example `src/lib/whatsNew.ts`, with a spec).
- A composable for "last version seen" (new per-user key, added to `clearUserData` in
  `src/lib/storage.ts`) and the rule above, with a spec.
- `WhatsNewDialog.vue` on `UiDialog`, mounted in the `user` branch; the line in `AccountMenu.vue`;
  AGENTS.md §8.8 and a new paragraph in §8; component specs and one flow.
- Size: roughly 250-350 lines with tests. B adds about 80 (scrolling area in `UiDialog`, headings).
- **Can be built without the choice:** nothing worth doing; every part exists only for the popup.

### Open questions

1. A, B or C? Suggested: **A**.
2. With A or B: the place of the menu line. Suggested: between `Weergave` and `Account`, as drawn.

Status (2026-12-30): queued by the commander with recommendation A. The commander left out "Not
now" (C): the report itself says the user asked for the popup, so only the amount of text is open.

## Choice 6 · LST-0076: the sync pill at 360 px

Drawing: <https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi#lst-0076>

### The decision

When syncing fails or changes are waiting, the pill shows the words and the time of the last sync.
With a date in it, that is wider than a phone has room for. One of the two has to go: the words or
the date?

A fix without a visible change does not exist: the text is wider than the row, so something that is
shown today cannot be shown. That makes it a choice for the user.

### What I found

**Cause.** In `src/components/SyncIndicator.vue` the label and the time are both
`flex-none whitespace-nowrap` (`fades`, line ~124) with only a cap (`max-w-[260px]` and
`max-w-[120px]`; the pill itself `max-w-[328px]`, line 111). The pill therefore always takes the
full width of its text. LST-0068 added `hidesLabel` (line 78) for `synced` with a date only; the
comment above it says "Fout en wachtrij houden hun tekst altijd". `pending` never collapses to a
dot (the timer at lines 21-35 runs for `synced` and `error` only), so a too-wide `In wachtrij`
stays for as long as changes wait.

The rows that hold the pill give it this much room at 360 px (content column 324 px, 16 px gap):

| Page      | Row                                         | Beside the pill                              | Room         |
| --------- | ------------------------------------------- | -------------------------------------------- | ------------ |
| Task list | `TodoListDetailView.vue:70-87` (`back-row`) | `< Mijn taken` (92 px)                       | 216 px       |
| List      | `ListDetailView.vue:~195-208`               | `< Alle lijstjes` (97 px)                    | 211 px       |
| Start     | `HomeView.vue:88-114` (`rule-row`)          | line 46 + `Mijn taken >` / `Mijn lijstjes >` | 158 / 151 px |

The back buttons are `UiButton variant="text-muted"` without `whitespace-nowrap`, so they wrap
before the row overflows. On the start page the section button is `flex-none` inside a `min-w-0`
group: there nothing wraps or overflows, the pill is laid over the button instead, and its
transparent 14 px click border covers still more of it.

**Measured** in headless Chromium with the app's own DM Sans file, on a scratch rebuild of the
three rows with the classes above (not the live app). Visible pill width in px:

| The pill says                                | Width   | Task list (216)                                              | List (211)                      | Start (158 / 151)               |
| -------------------------------------------- | ------- | ------------------------------------------------------------ | ------------------------------- | ------------------------------- |
| `Fout bij synchroniseren 29/12/2026, 14:05`  | 263-274 | 16-27 past the row, button on two lines, page 12-23 too wide | 23-34 past, page 19-30 too wide | over the button by 89-107       |
| `Fout bij synchroniseren 14:05`              | 192     | fits                                                         | fits                            | over the button by 18-25        |
| `Fout bij synchroniseren —` (never synced)   | 173     | fits                                                         | fits                            | touches (1) / over by 6         |
| `In wachtrij 29/12/2026, 14:05`              | 189-200 | fits                                                         | fits                            | over the button by 15-33        |
| `In wachtrij 14:05`                          | 118     | fits                                                         | fits                            | fits                            |
| dot + `29/12/2026, 14:05` (synced, LST-0068) | 124-135 | fits                                                         | fits                            | fits                            |
| `Gesynchroniseerd 14:05`                     | 163     | fits                                                         | fits                            | fits (gap 11 / 4 instead of 16) |

- A date is 101 to 112 px wide depending on its digits: `tabular-nums` on the time has no effect
  with the bundled font file (measured, cause not looked into).
- The issue measured 33 px past the row and a page 14 px too wide on the device; my rebuild gives
  16-27 and 12-23. Same failure, the exact numbers depend on the date and the device.
- LST-0074 (`feat/lst-0074-open-task-count`, PR #112, not merged): the count is
  `absolute right-0 bottom-full` inside a `relative` wrapper around the pill, so it follows the
  pill's right edge. With the pill inside the row its right edge is the content edge (measured:
  18 px inside the screen). It needs no change of its own.
- So three cases break today, not one: failed + older date (all pages), failed + today's time
  (start page, for the 1.5 s before the collapse), waiting + older date (start page, for as long as
  changes wait; this one also covers the arrow of the section button with the pill's click zone).
- AGENTS.md:278 (§7.4, LST-0061/LST-0068) records the current rule: with a date at `synced` the
  word is dropped; "`In wachtrij` en `Fout bij synchroniseren` houden hun tekst altijd"; tooltip and
  `aria-label` keep the word and the full date. AGENTS.md:276: no text under the pill.
- No browser test harness in the repo (`package.json`: vitest + jsdom only), so jsdom specs cannot
  prove a width. LST-0068 was proven with a unit spec on what is rendered (ff5c29f).

### Options

|                       | What the user sees                                                                                                                    | Widest pill | Fits everywhere at 360       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ---------------------------- |
| **A. Keep the words** | Failed: `Fout bij synchroniseren`, never a time. Waiting: `In wachtrij 14:05` today (as now), `In wachtrij` alone for an earlier day. | 157         | yes (start page gap 17 / 10) |
| **B. Keep the date**  | Failed: red dot + `14:05` or the date, no words. Waiting, earlier day: yellow dot + date; today as now.                               | 135         | yes                          |

Both keep the green pill, the colours, the collapse, the tap, the tooltip and the `aria-label`
(words and full date) as they are.

Looked at and not offered:

- A shorter date (`29/12, 14:05`, 66 px): with `Fout bij synchroniseren` still 228, too wide on
  every page.
- `Fout` + date (a new, shorter word): 156-167, still over the button on the start page with wide
  digits.
- Cutting the label with `…`: on the start page that leaves about 29 px for it (`Fo…`).
- A second line: against AGENTS.md:276 and the rows would grow.
- Failed keeps today's time on the two detail pages only: a rule per page for a 1.5 s label.

### Recommendation

**A.** When something is wrong, what is wrong matters more than when it last went right, and A
keeps the rule the app already has (AGENTS.md:278: failed and waiting always keep their words); B
drops it. In B a small red pill with only a date reads as "synced on that date" in the wrong colour,
and leaves colour as the only sign, which is weak for people who see colours poorly. A also has no
odd case for "never synced" (B would show a red dot and `—`).

### Risks

- A: on a phone the time of the last sync is not visible while a sync has failed or (with an older
  date) while changes wait; it is back once syncing works. Mouse and screen reader users keep it.
- Below 360 px the start page row is tighter still (at 320: about 118 / 111 px, less than
  `Fout bij synchroniseren` at 157 and than today's `Gesynchroniseerd 14:05` at 163). Out of scope
  of the issue, which sets 360; not solved by either option.
- LST-0070 (chosen: a tap on the red dot opens the popup with refused changes) touches the same
  component; the two should not be built at the same time on separate branches.
- Proof: jsdom cannot measure. The issue asks for "a spec or measurement at 360 px".

### New elements

None in either option. A leaves a part out; B is the form the green pill already has, in the red
and yellow tokens the pill already uses.

### What it takes to build (option A)

- `src/components/SyncIndicator.vue`: replace `hidesLabel` by one rule per state for label and
  time (failed: no time; waiting: time only when today; synced: as now). About 15 lines.
- `src/components/SyncIndicator.spec.ts`: failed × today / earlier day / never synced, waiting ×
  the same, synced unchanged; tooltip and `aria-label` keep word and full date.
- The two back buttons (`TodoListDetailView.vue`, `ListDetailView.vue`): `whitespace-nowrap`, so
  the button can never break onto two lines again (belongs to the fix, not visible when all fits).
- AGENTS.md:278 (§7.4) and the changelog line.
- Proof at 360: a headless measurement of every state × date × page (pill inside the row, button on
  one line, no sideways scroll, count inside the screen) attached to the PR, plus a line in
  `docs/device-tests.md` for the hand check.
- Size: about 60-90 lines with specs. B is the same size.
- **Can be built without the choice:** nothing useful. `whitespace-nowrap` on the back buttons alone
  moves the overflow from the button to the page edge.
- Order: after LST-0074 (PR #112) is merged, or on top of it, so the count is in the measurement.

### Open questions

1. A or B? Suggested: **A**.

## The user's answers so far (2026-12-30, relayed by the commander)

- Report 25: a tap on the name ticks the task.
- LST-0071: **B**, the red line under the field, plus the red banner for tick, delete and drag.
- LST-0070: **A**, a tap on the red dot.
- Report 28: **C**, leave it as it is; dismissed, LST-0081 closed, light look contrast is not
  raised again.
- Report 27: **A**, a few short lines per release (now LST-0082).
- LST-0076: queued by the commander with recommendation A, no answer yet.

## Proposed issues

None filed (Kendo project: no tracker writes). Candidates for the commander:

1. **Start page row at 320 px.** Below 360 px the row with `Mijn taken >` and the sync pill is too
   narrow for `Gesynchroniseerd 14:05` (163 px in about 118) and for `Fout bij synchroniseren`.
   `body` has `min-width: 320px` (`src/styles/main.css`). Not measured on a device; only worth an
   issue if 320 px phones are supported.
2. **`tabular-nums` does nothing on the sync time.** The date is 101 to 112 px wide depending on its
   digits, so the pill's width jumps with the date. Cosmetic; cause (font file without tabular
   figures?) not looked into.

The extra faint spots from report 28 were filed by the commander as LST-0081 and closed with the
report: not proposed again.

## Sources

- Handoff: `.mission-control/projects/lijsten/handoffs/choices.md`; `status.md`; `decisions/`.
- `AGENTS.md` §7.3-§7.5, §8.8, §8.18-§8.20, §9; `CHANGELOG.md`; `docs/device-tests.md`.
- `src/styles/tokens.css`, `src/styles/main.css`, `src/components/ui/*` (`UiButton`, `UiDialog`,
  `UiAccentLine`).
- `src/components/SyncIndicator.vue` and its spec, `TodoListDetailView.vue`, `ListDetailView.vue`,
  `HomeView.vue`, `App.vue`, `AccountMenu.vue`, `src/lib/taskFormat.ts`, `src/lib/storage.ts`,
  `src/composables/useSync.ts`, `public/sw.js`.
- Branch `feat/lst-0074-open-task-count` (PR #112); commits ff5c29f and 472728c (LST-0068).
- Measurements: headless Chromium with `src/assets/fonts/dm-sans-latin.woff2`, scratch pages only.
- Drawings: <https://claude.ai/artifact/B7CbDjYun57Twf4r7ofqxi> pages `report-25`, `lst-0071`,
  `lst-0070`, `report-28`, `report-27`, `lst-0076`.
