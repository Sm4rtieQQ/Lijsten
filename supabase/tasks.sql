-- Taken (epic "Taken in Lijstjes", LST-0038; docs/research/05-todo-placement.md).
--
-- Voer dit script uit in de SQL Editor van je Supabase-project, ná
-- supabase/schema.sql, supabase/verification.sql en supabase/reorder.sql. Het
-- is idempotent: veilig om opnieuw uit te voeren.
--
-- Puur aanvullend: het raakt `lists` en `list_items` niet. Oudere app-versies
-- vragen `todo_lists` en `tasks` nooit op en blijven dus gewoon werken.
--
-- Takenlijsten (LST-0050): elke taak hoort bij één takenlijst
-- (`tasks.todo_list_id`). Een takenlijst verwijderen verwijdert zijn taken
-- (`on delete cascade`). Er is geen standaardlijst: een nieuwe gebruiker
-- begint met een leeg Taken-overzicht.
--
-- Tijden: de app zet `created_at`, `updated_at`, `completed_at` en
-- `completed_on` zelf (offline-first: het moment van de wijziging op het
-- apparaat, niet van het versturen). Er is bewust geen trigger; de standaard
-- `now()` is alleen een vangnet voor een insert zonder tijden.
-- `completed_on` is de lokale datum van het apparaat op het moment van
-- afvinken; hij wordt niet uit `completed_at` afgeleid (tijdzone/zomertijd).

-- ---- Takenlijsten (LST-0050), net als `lists` (schema.sql) ----
create table if not exists public.todo_lists (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.todo_lists enable row level security;

create index if not exists todo_lists_owner_id_idx
  on public.todo_lists (owner_id);

-- RLS: gesplitst per operatie, alleen eigen lijsten en alleen met een
-- bevestigd e-mailadres (`public.is_email_confirmed()`, AGENTS.md §7.6).
drop policy if exists "todo_lists_select_own" on public.todo_lists;
drop policy if exists "todo_lists_insert_own" on public.todo_lists;
drop policy if exists "todo_lists_update_own" on public.todo_lists;
drop policy if exists "todo_lists_delete_own" on public.todo_lists;

create policy "todo_lists_select_own" on public.todo_lists
  for select to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed());

create policy "todo_lists_insert_own" on public.todo_lists
  for insert to authenticated
  with check (owner_id = auth.uid() and public.is_email_confirmed());

create policy "todo_lists_update_own" on public.todo_lists
  for update to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed())
  with check (owner_id = auth.uid() and public.is_email_confirmed());

create policy "todo_lists_delete_own" on public.todo_lists
  for delete to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed());

-- ---- Taken ----
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  todo_list_id uuid not null references public.todo_lists(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 160),
  description text check (char_length(description) <= 2000),
  planned_date date,
  position integer not null default 0,
  completed_at timestamptz,
  completed_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Afgevinkt is beide gezet, open is beide leeg; nooit maar één van de twee.
  constraint tasks_completed_pair_check
    check ((completed_at is null) = (completed_on is null))
);

-- Een database met de `tasks`-tabel van vóór LST-0050 (alleen een dev- of
-- testdatabase: `tasks.sql` is nooit live uitgevoerd) krijgt de kolom erbij.
-- Staan er dan nog taken zonder lijst, dan stopt het script met een melding:
-- het verwijdert nooit zelf gegevens. Anders wordt de kolom verplicht.
alter table public.tasks
  add column if not exists todo_list_id uuid
  references public.todo_lists(id) on delete cascade;

do $$
begin
  if exists (select 1 from public.tasks where todo_list_id is null) then
    raise exception using
      message = 'Er staan taken zonder takenlijst in public.tasks (van vóór LST-0050).',
      hint = 'Dit kan alleen een test- of dev-database zijn. Maak de tabel leeg met: delete from public.tasks where todo_list_id is null; en voer dit script daarna opnieuw uit.';
  end if;
  alter table public.tasks alter column todo_list_id set not null;
end
$$;

alter table public.tasks enable row level security;

-- Voor de begrensde pull: alle open taken (`completed_on is null`) plus de
-- afgeronde taken van de laatste 90 dagen. `owner_id` staat voorop, dus deze
-- index dient ook elke zoekvraag op alleen de eigenaar (en de RLS-regels).
create index if not exists tasks_owner_id_completed_on_idx
  on public.tasks (owner_id, completed_on);

-- Voor de cascade bij het verwijderen van een takenlijst en zoekvragen per lijst.
create index if not exists tasks_todo_list_id_idx
  on public.tasks (todo_list_id);

-- ---- RLS-beleid: gesplitst per operatie, net als `lists` (schema.sql) ----
-- Alleen eigen taken, en alleen met een bevestigd e-mailadres
-- (`public.is_email_confirmed()`, AGENTS.md §7.6). Bij insert en update moet
-- de takenlijst ook van de gebruiker zijn: nooit een taak in andermans lijst.

drop policy if exists "tasks_select_own" on public.tasks;
drop policy if exists "tasks_insert_own" on public.tasks;
drop policy if exists "tasks_update_own" on public.tasks;
drop policy if exists "tasks_delete_own" on public.tasks;

create policy "tasks_select_own" on public.tasks
  for select to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed());

create policy "tasks_insert_own" on public.tasks
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and public.is_email_confirmed()
    and exists (
      select 1 from public.todo_lists
      where todo_lists.id = tasks.todo_list_id
        and todo_lists.owner_id = auth.uid()
    )
  );

create policy "tasks_update_own" on public.tasks
  for update to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed())
  with check (
    owner_id = auth.uid()
    and public.is_email_confirmed()
    and exists (
      select 1 from public.todo_lists
      where todo_lists.id = tasks.todo_list_id
        and todo_lists.owner_id = auth.uid()
    )
  );

create policy "tasks_delete_own" on public.tasks
  for delete to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed());

-- ---- Volgorde opslaan in één request (zoals reorder_lists, reorder.sql) ----
-- `security invoker`: de RLS-regels hierboven gelden onverkort. Niet-ingelogde
-- bezoekers (`anon`) mogen de functies niet aanroepen.
create or replace function public.reorder_todo_lists(p_todo_list_ids uuid[])
returns void
language sql
security invoker
set search_path = public
as $$
  -- Ook expliciet op de eigenaar (defense in depth, AGENTS.md §7.1).
  update public.todo_lists as l
     set position = (o.ord - 1)::integer
    from unnest(p_todo_list_ids) with ordinality as o(id, ord)
   where l.id = o.id
     and l.owner_id = auth.uid();
$$;

revoke all on function public.reorder_todo_lists(uuid[]) from public, anon;
grant execute on function public.reorder_todo_lists(uuid[]) to authenticated;

-- Taakposities gelden per takenlijst: een herschikking zet één groep (één
-- dag, of Niet ingepland) van één lijst op 0..n-1.
create or replace function public.reorder_tasks(p_task_ids uuid[])
returns void
language sql
security invoker
set search_path = public
as $$
  -- Ook expliciet op de eigenaar (defense in depth, AGENTS.md §7.1).
  update public.tasks as t
     set position = (o.ord - 1)::integer
    from unnest(p_task_ids) with ordinality as o(id, ord)
   where t.id = o.id
     and t.owner_id = auth.uid();
$$;

revoke all on function public.reorder_tasks(uuid[]) from public, anon;
grant execute on function public.reorder_tasks(uuid[]) to authenticated;

-- De API (PostgREST) de nieuwe tabellen en functies meteen laten zien.
notify pgrst, 'reload schema';
