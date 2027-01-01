# 05 — To-do feature: new app or part of Lijsten?

Navigator research, 2026-12-07. Repo `lijsten`, branch `development` at `44b3dc3`. Read-only study; nothing was built or run.

**Status: decided (the user, 2026-12-07).** Option B, with all suggested answers accepted; see sections 4 and 6.

## 1. Question

Should the new to-do feature be its own app or part of Lijsten (Lijstjes)? Wanted: pros and cons per placement, a recommendation, and open questions for the user (since answered, section 6).

The spec, verbatim:

> a customizable to-do application, where tasks can be added, assigned to dates, freely moved around, but not lost if incomplete. uncompleted tasks automatically shift to an 'unassigned' list, completed tasks remain in memory and stay on the day they were completed in, they are deletable. each task shall have a name, description (optional), timestamps, datetime completed.

Scope: placement, data model direction, how the rollover runs, migration risk. No UI design beyond a rough sketch, no code.

## 2. What I found

### Lijsten today

- **Purpose and shape.** Offline-first lists synced through Supabase (`public/manifest.webmanifest:4`). Two screens for a signed-in user, switched by state without a router: `HomeView` (overview) and `ListDetailView` (`src/App.vue:260-261`, AGENTS.md §5).
- **Data model.** Two tables: `lists` (id, owner_id, title ≤ 60, position, created_at) and `list_items` (id, list_id, text ≤ 160, done boolean, position, created_at) (`supabase/schema.sql:5-20`). There is no date, no description, no `updated_at`, no `completed_at`. An item only exists inside a list; ownership of an item is derived through its list in every RLS policy (`supabase/schema.sql:93-128`).
- **RLS.** Per-operation policies, all requiring `owner_id = auth.uid()` and `is_email_confirmed()` (`supabase/schema.sql:37-50`, `61-128`).
- **Sync.** All writes go through a FIFO outbox of eight list/item operation types (`src/types/sync.ts:13-21`), stored per user in localStorage (`src/lib/storage.ts:32-36`). `item.update` writes only `text`, `done` and `position` (`src/lib/sync.ts:576-588`).
- **Pull.** One query fetches every list with every item and replaces the whole local state (`src/lib/sync.ts:686-720`, `src/composables/useLists.ts:112-135`). The pull is skipped while the outbox is non-empty (AGENTS.md §7.4).
- **Reusable as-is.** Auth with e-mail verification and deep links, the outbox engine (compaction, batching, idempotent creates, parking, cross-tab flush lock), sync pill, pull-to-refresh, Android back handling, armed two-step delete, drag reorder with a floating copy, `Ui*` primitives and tokens, PWA shell, Capacitor Android project with a release keystore, and six CI workflows including a Supabase SQL idempotency check (AGENTS.md §10.4). Roughly 9,900 lines of source and specs under `src/`.
- **Distribution.** Android APK signed with the project keystore, application id `com.lijstjes.app` (AGENTS.md §10.2); PWA on GitHub Pages deployed from `main` (§10.3). Registration of new accounts is switched off since 2026-11-02 (§7.6). Current version 1.5.1, `versionCode 6`.

### Two facts that shape the design

1. **An old client silently drops an operation type it does not know.** `applyToClient` is a `switch` without a default; an unknown `type` leaves `error = null`, which counts as sent, and the entry is removed from the queue (`src/lib/sync.ts:523-648`). The queue validator accepts any string as `type` (`src/types/sync.ts:127-142`). Tabs and the PWA share one queue per user (AGENTS.md §7.3), so an old tab next to a new one could discard new task operations.
2. **The pull has no upper bound.** "Completed tasks remain in memory" means the task history grows forever. Fetching it all on every sync, as lists do today, would get slower each month.

### uur-wijzer as precedent

- Local-only: data lives in `localStorage`, there is no server, no account and no sync (uur-wijzer `AGENTS.md`, "Doel"). Its stack is otherwise the same (Vue 3, TS strict, Vite, Tailwind v4, Capacitor 8).
- Useful to copy, not to host the feature: dates as `yyyy-mm-dd` strings with UTC arithmetic (`src/domain/date.ts:6-30`), and one reactive "today" that refreshes at local midnight and when the app becomes visible again (`src/state/today.ts:6-40`, UUR-0051). It also already ships `@capacitor/local-notifications`, relevant if task reminders are ever wanted.
- Its domain is working hours per employer profile and ISO week. A to-do list does not belong there, and it would lose multi-device sync. Not a real third option.

## 3. Options

### Option A — New standalone app

A new repo, cloned from Lijsten's skeleton, with its own Android application id and its own Pages site.

- **Pros**
  - Clean product boundary; Lijsten stays exactly what it is.
  - Zero risk to existing Lijsten users and data.
  - Free to design a date-first navigation from scratch.
- **Cons**
  - Roughly 6,000+ lines of auth, outbox, sync, lock, deep-link and UI primitive code have to be copied and then kept in step in two repos. That code has taken several bug-fix rounds (see `docs/research/01-sync-dup-key.md`); each future fix would have to land twice.
  - One-time setup: repo, six CI workflows, branch protection, Dependabot, Pages site, Kendo project, new keystore and application id, new deep-link scheme, Mission Control tenant entry.
  - Backend choice is awkward either way. A second Supabase project means a second set of accounts, settings and e-mail limits (the free plan limits the number of active projects and pauses idle ones; exact limits not verified here). Sharing Lijsten's project keeps one account but needs the second app's redirect URL added and gives two apps that depend on one schema.
  - The user installs, updates and signs in to two apps for what is to them "things I need to remember".
- **Effort:** largest. About a week of setup and porting before the first task can be added, then the feature itself.

### Option B — A "Taken" section inside Lijsten, with its own table (recommended)

Lijsten gets a second top-level section next to the lists overview. Tasks live in a new `tasks` table and never touch `lists` or `list_items`.

- **How it works**
  - New table, sketch: `tasks(id, owner_id, name, description null, planned_date date null, position, completed_at timestamptz null, completed_on date null, created_at, updated_at)`. RLS is the same four policies as `lists`, with a direct `owner_id` check, which is simpler than the `list_items` policies.
  - New outbox operations (`task.create`, `task.update`, `task.delete`, `task.reorder`) reuse the existing engine. To rule out fact 1 above they go in their own queue key (for example `lijstjes:taskqueue:<userId>`), which an old client never reads; the sync pill and the sign-out guard count both queues.
  - A separate pull for tasks, bounded: all open tasks plus completed tasks from a recent window; older days load on request.
  - Navigation: a two-way switch on the home screen (`Lijstjes` | `Taken`). The Taken section shows a day view with an Unassigned block; see the sketch below.
- **Pros**
  - Fits the stated purpose ("helps you remember things") and reuses everything listed under "Reusable as-is".
  - Purely additive schema: an old client never queries `tasks`, so existing users and old APKs are unaffected.
  - One account, one install, one sync pill, one release pipeline.
  - Cheapest path to a working feature.
- **Cons**
  - The app grows from two screens to four or five; the "no router, state switching in `App.vue`" rule (AGENTS.md §5) gets stretched and may need revisiting.
  - The app's name and identity ("Lijstjes") now cover more than lists.
  - The sync layer gains a second entity family: a second queue and a second pull to test, and `verify:data` needs new checks.
  - Dragging between days is new work; `useDragReorder` reorders inside one container only (`src/composables/useDragReorder.ts:53-60`).
- **Affected files (expected):** new `supabase/tasks.sql` (+ `supabase-sql.yml` order), `src/lib/database.types.ts`, `src/types/app.ts`, `src/types/sync.ts`, `src/lib/storage.ts` (new keys, `clearUserData`), `src/lib/sync.ts`, `src/lib/outbox.ts`, `src/composables/useSync.ts`, new `useTasks.ts` and a `today` source, `src/App.vue`, `src/components/HomeView.vue`, new task views, `scripts/verify-data-layer.ts`, `public/sw.js` (`CACHE_VERSION`), AGENTS.md, CHANGELOG.
- **Effort:** medium. About five to seven issues (see section 7).

### Option C — A "to-do" list type inside the existing tables

Add a `kind` column to `lists` and date/description/completed columns to `list_items`; a to-do list is a special list.

- **Pros**
  - Smallest schema change on paper; reuses `useLists`, the list page and the existing operations.
- **Cons**
  - The spec is date-first with one global Unassigned list. Forcing it under a list means either one hidden magic list per user or dates on every shopping-list item.
  - Old clients do see these rows. They would show a to-do list as an ordinary list, and ticking an item there sets `done` without a completion date, because `item.update` only sends three columns (`src/lib/sync.ts:576-588`). A database trigger could patch that, but it is a workaround for a problem Option B does not have.
  - The local cache and the full-snapshot pull would carry the unbounded task history inside the lists payload.
  - Changes tables that hold real user data; highest migration risk of the three.
- **Effort:** looks small, ends up medium, with the most regression risk.

### Option D — Monorepo with a shared sync/auth package and two apps

- **Pros:** fixes Option A's duplication properly.
- **Cons:** restructures a working repo (workspaces, CI, Capacitor paths, Pages) before any feature exists, for a second app that may never be needed. Still two installs and two store identities.
- **Effort:** largest overall. Worth reconsidering only if a third product on the same stack appears. Option B does not block it: a self-contained `tasks` module is easy to lift out later.

### Comparison

|                                | A: new app           | B: section in Lijsten | C: list type           | D: monorepo       |
| ------------------------------ | -------------------- | --------------------- | ---------------------- | ----------------- |
| Fit with "remember things"     | separate product     | good                  | forced                 | separate product  |
| Reuse of auth/sync/UI/CI       | copy                 | direct                | direct                 | shared package    |
| Risk to current users          | none                 | very low (additive)   | medium                 | low to medium     |
| Old clients                    | n/a                  | blind to tasks        | see and mishandle them | n/a               |
| Ongoing maintenance            | two codebases        | one                   | one, tangled           | one, more tooling |
| User experience                | two apps, two logins | one app               | one app, odd model     | two apps          |
| Effort to first usable version | high                 | medium                | medium                 | highest           |

### How the rollover should run (applies to A, B and D)

The spec says incomplete tasks "automatically shift to an 'unassigned' list". Three ways to do that:

1. **Derived, no write (recommended).** Nothing moves in the database. The client shows a task under Unassigned when `planned_date is null`, or when it is incomplete and `planned_date` is before the local today. This cannot fail, needs no job, works offline, is identical on every device, and has no timezone problem because "today" is the device's own date. It also keeps the original date, so the row can say "was planned for 3 Dec". Assigning a new date simply overwrites `planned_date`.
2. **Client writes on open.** When the app opens, it sets `planned_date = null` for overdue tasks through the outbox. Works offline, but every device does it, it creates sync traffic each morning, and it blocks the pull until flushed. The original date is lost.
3. **Scheduled database job (pg_cron or an edge function).** The server has no idea when a user's midnight is, so a per-user timezone would have to be stored and kept correct. An offline device would still show yesterday's state until its next pull. It adds an extension and a moving part to a project that today has only SQL run by hand in the SQL Editor (AGENTS.md §4). Not recommended. (pg_cron availability on the project's plan was not verified.)

A date is a calendar day, not a moment: store `planned_date` as a Postgres `date` and handle it as `yyyy-mm-dd`, as uur-wijzer does. "Today" needs the midnight/visibility refresh from uur-wijzer's `today.ts`, otherwise an app left open overnight shows the wrong day.

### What "stay on the day they were completed in" means

- A completed task is shown on its completion day, not its planned day. Planned Monday, ticked Wednesday: it appears under Wednesday.
- The spec asks for a "datetime completed": `completed_at timestamptz`. The day it belongs to should be stored separately as `completed_on date`, taken from the device's local date at the moment of ticking. Deriving the day from the timestamp later would move tasks completed near midnight to another day when the device changes timezone or after a DST change.
- Completed tasks on past dates never roll over; only incomplete ones do. Past days therefore become a log of what was done.
- Un-ticking a completed task on a past day makes it incomplete with a past date, so under rule 1 it lands in Unassigned at once. That is consistent with "not lost if incomplete" and is the decided behaviour (decision 5).
- Deleting is the only way a task disappears. It should use the armed two-step button from AGENTS.md §8.6.

### Rough UI sketch for Option B

```text
Mijn Lijstjes                        (account)
[ Lijstjes | Taken ]              (sync pill)

  <  ma 7 dec  >        [Vandaag]
  ------------------------------------
  [ ] Tandarts bellen             ::  x
  [ ] Pakket ophalen              ::  x
  [x] Rapport versturen  14:02       x
  + Taak toevoegen

  NIET INGEPLAND (3)
  ------------------------------------
  [ ] Band plakken   was: vr 4 dec ::  x
  [ ] Cadeau Sanne                 ::  x
```

Tapping a task opens a detail dialog (name, description, date, created/updated/completed times). The date view is one day with previous/next arrows and a `Vandaag` button, with Unassigned always below it (decision 2).

## 4. Recommendation

> **Decision (the user, 2026-12-07):** Option B is chosen, with the derived rollover rule. The answers to the former open questions are recorded in section 6.

**Option B: build it inside Lijsten as its own section with its own `tasks` table, and make the rollover a derived view (rule 1).**

- It matches the app's purpose and gives the user one app, one login and one sync.
- It reuses the hardest and most bug-prone part of the codebase instead of copying it.
- The schema change is additive, so current users, old APKs and the existing lists data are not at risk.
- A separate table and queue keep the feature self-contained, so splitting it into its own app later (Option A or D) stays possible.
- Option C is the one to avoid: it saves little and is the only option where old clients mishandle the new data.

## 5. Risks

- **Old client drops task operations** (fact 1). Mitigation: a separate queue key for task operations. Also worth adding a default branch to `applyToClient` that fails instead of succeeding, for the future.
- **Sign-out wipes data.** `clearUserData` removes a fixed set of keys (`src/lib/storage.ts:178-188`). New task keys must be added there and to the sign-out guard, or tasks either leak between users or unsent ones vanish without the "Toch uitloggen" warning. Needs the cross-user isolation test from AGENTS.md §12.
- **Unbounded history.** Without a bounded pull, sync time and localStorage use grow without limit (localStorage is typically capped around 5 MB per origin). Decided (decision 7): the device keeps all open tasks plus completed tasks from the last 90 days; older days load when visited and need a connection.
- **Pull gating.** The lists pull is skipped while the outbox is non-empty. With two queues it must be decided whether a pending task operation blocks the lists pull and vice versa; independent gating is cleaner but needs tests.
- **Conflicts.** Updates are last-write-wins on the whole row. Ticking a task on the phone while editing its description offline on the laptop loses one of the two. Same limitation as items today; more visible with a description field.
- **Deploy order.** The SQL is run by hand. A new client against a database without `tasks` gets a class `42` error, which parks the operations until the next full sync (AGENTS.md §7.3). The SQL must be run before the release; the client should treat a missing table quietly.
- **Clock and timezone.** "Today" comes from the device clock. A wrong clock or travel shifts what counts as overdue; with the derived rule this corrects itself and nothing is written wrongly. `completed_on` is fixed at tick time by design.
- **Android update.** No store: users install the new APK by hand. Old installs keep working because nothing existing changes.
- **Scope creep.** "Customizable" means the listed fields plus free ordering in v1 (decision 1). Recurring tasks, reminders and sharing are out of scope; each would be a sizeable addition.
- **Test gaps.** `verify:data` covers lists only. Dragging between containers has no existing coverage.

## 6. Decisions (the user, 2026-12-07)

The user chose Option B and accepted the suggested answer to all eleven open questions.

1. **"Customizable".** In v1 this means the listed fields and free ordering, nothing more. Colours, labels and custom views are not part of v1.
2. **Date view.** One day at a time with previous/next arrows and a `Vandaag` button; the Unassigned block is always visible below it.
3. **Unassigned.** One list for both tasks without a date and tasks whose date has passed.
4. **Original date.** Kept on a rolled-over task (derived rule; nothing is written when a task rolls over). The row shows the old date.
5. **Un-ticking a completed task from a past day.** It goes to Unassigned.
6. **Rollover moment.** Local midnight: a task rolls over as soon as its date is before the device's today.
7. **History on the device.** All open tasks plus completed tasks from the last 90 days. Older days load when visited and need a connection.
8. **Name.** The app stays "Lijstjes"; the new section is called "Taken".
9. **Limits.** Name up to 160 characters, description up to 2,000.
10. **Reminders/notifications.** Not in v1, and no follow-up issue.
11. **Timestamps.** Created, last-changed and completed times, shown in the task detail dialog.

No open questions remain for the user.

## 7. Proposed issues (not created; Kendo project Lijsten, LST)

One epic, "Taken in Lijstjes", with these issues. They reflect the decisions in section 6. Order matters: 1 before 2, 2 before the rest. Every issue references `docs/research/05-todo-placement.md`.

**Epic goal:** a "Taken" section inside Lijstjes where tasks can be added, given a date, moved freely, completed and deleted; open tasks with a passed date show under one Unassigned list and are never lost. Out of scope for v1: reminders/notifications, recurring tasks, sharing, colours, labels and custom views.

1. **Add the `tasks` table with RLS** (Task)
   Add `supabase/tasks.sql` (idempotent, run after `reorder.sql`). Table `tasks`: `id uuid` primary key, `owner_id uuid` referencing `auth.users` with cascade delete, `name text` (1-160 characters), `description text` nullable (at most 2,000 characters), `planned_date date` nullable, `position integer`, `completed_at timestamptz` nullable, `completed_on date` nullable, `created_at timestamptz`, `updated_at timestamptz`. Index on `owner_id`, and one that supports the windowed pull (`owner_id`, `completed_on`). Four per-operation policies requiring `owner_id = auth.uid()` and `is_email_confirmed()`. A `security invoker` function `reorder_tasks` modelled on `reorder_lists`, not callable by `anon`. Add the script to `supabase-sql.yml` and to AGENTS.md §4.
   Done when:
   - the script runs twice cleanly in the `supabase-sql.yml` check;
   - `schema.sql`, `verification.sql` and `reorder.sql` are unchanged;
   - the length checks reject a name over 160 and a description over 2,000 characters.

2. **Task data layer: types, storage, outbox and sync** (Feature)
   Domain type `Task` and the database types. A per-user task cache and a **separate** per-user task queue key, so that an older client never reads task operations (it would drop them as sent, `src/lib/sync.ts:523-648`). Operations `task.create`, `task.update`, `task.delete` and `task.reorder` through the existing flush engine (idempotent create, compaction, batching, parking, flush lock). A windowed task pull: all open tasks plus tasks with `completed_on` in the last 90 days; a second query loads one older day on request (online only). A `useTasks` composable. The sync pill and the sign-out guard count both queues; `clearUserData` clears the new keys. The client sets `updated_at` on every change, and `completed_at` plus `completed_on` (the device's local date) when a task is ticked; un-ticking clears both.
   Done when:
   - specs cover create, update, delete, reorder, compaction and idempotent create for tasks;
   - `verify:data` checks per-user isolation for the task cache and queue;
   - signing out with unsent task operations arms `Toch uitloggen`;
   - an unknown operation type in `applyToClient` no longer counts as sent;
   - a database without the `tasks` table does not break list sync.

3. **A reactive "today" and the derived Unassigned rule** (Feature)
   A `today` source that refreshes at local midnight and on `visibilitychange` (pattern from uur-wijzer UUR-0051). Pure selectors, no writes: a day shows open tasks with that `planned_date` and completed tasks with that `completed_on`; Unassigned shows tasks without a date and open tasks whose `planned_date` is before today, in one list. A rolled-over task keeps its `planned_date`. Un-ticking a completed task from a past day puts it in Unassigned.
   Done when:
   - specs cover the change at local midnight, both DST days, and a task completed on a different day than planned;
   - a spec shows that no outbox operation is created when a task rolls over;
   - a spec covers un-ticking a completed task on a past day.

4. **Taken section: navigation, day view and Unassigned list** (Feature)
   A switch between `Lijstjes` and `Taken` on the home screen; the app name stays "Lijstjes". The Taken section shows one day at a time with previous/next arrows and a `Vandaag` button, and the Unassigned block always below it. Add a task (to the shown day or to Unassigned), tick and un-tick, delete with the two-step button of AGENTS.md §8.6. A rolled-over task shows its original date. The last visited section is remembered per user; the Android back button order is extended. Days older than the 90-day window load when visited and show a plain message when offline.
   Done when:
   - usable on desktop and at 360 px, with 44 px touch targets;
   - states are exposed through data/ARIA attributes and specs check those, per AGENTS.md §9;
   - the sync pill and pull-to-refresh work in the section;
   - UI text is Dutch.

5. **Task detail: description, date and timestamps** (Feature)
   A dialog opened from a task: edit the name (at most 160 characters), the optional description (at most 2,000), and the date (set, change or clear). It shows the created, last-changed and completed times, read-only.
   Done when:
   - `UiDialog` focus, ESC and back-button rules hold;
   - an empty description is stored as null;
   - clearing the date moves the task to Unassigned;
   - the three times are shown in Dutch date/time format.

6. **Move tasks: reorder within a day and drag between days and Unassigned** (Feature)
   Free ordering inside a day and inside Unassigned, and dragging a task between the shown day and Unassigned. Extend `useDragReorder` or add a sibling for drops across containers. Moving to another day than the shown one goes through the date field in the detail dialog.
   Done when:
   - a reorder is one request (`reorder_tasks`), with the per-row fallback when the function is missing;
   - specs cover a drop across containers and a cancelled drag;
   - dragging a rolled-over task onto the shown day gives it that date.

7. **Release: docs, service worker version and changelog** (Task)
   AGENTS.md sections for tasks (data model, queue key, derived rollover, 90-day window, section navigation), `CACHE_VERSION` bump in `public/sw.js`, CHANGELOG entry, version bump in `package.json` and `android/app/build.gradle`.
   Done when:
   - `supabase/tasks.sql` has been run in the SQL Editor of the live project before the release;
   - an install of the previous version still syncs lists against the updated database.

## 8. Sources

- Lijsten: `AGENTS.md` (all sections), `supabase/schema.sql`, `supabase/reorder.sql`, `src/types/app.ts`, `src/types/sync.ts`, `src/lib/database.types.ts`, `src/lib/storage.ts`, `src/lib/sync.ts`, `src/lib/outbox.ts` (signatures), `src/composables/useLists.ts`, `src/composables/useSync.ts` (signatures), `src/composables/useDragReorder.ts`, `src/App.vue`, `src/components/HomeView.vue` (structure), `public/manifest.webmanifest`, `public/sw.js`, `package.json`, `CHANGELOG.md`, `docs/tasks.md`, `.github/workflows/` (names), `docs/research/` (file list).
- uur-wijzer (read-only): `AGENTS.md`, `package.json`, `src/domain/types.ts`, `src/domain/date.ts`, `src/state/today.ts`.
- Not verified: Supabase plan limits (number of projects, pausing, pg_cron availability); behaviour of the live Supabase project; the Kendo board (not opened, per the rules). No code was run.
