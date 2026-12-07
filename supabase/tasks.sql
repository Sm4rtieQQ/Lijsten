-- Taken (epic "Taken in Lijstjes", LST-0038; docs/research/05-todo-placement.md).
--
-- Voer dit script uit in de SQL Editor van je Supabase-project, ná
-- supabase/schema.sql, supabase/verification.sql en supabase/reorder.sql. Het
-- is idempotent: veilig om opnieuw uit te voeren.
--
-- Puur aanvullend: het raakt `lists` en `list_items` niet. Oudere app-versies
-- vragen `tasks` nooit op en blijven dus gewoon werken.
--
-- Tijden: de app zet `created_at`, `updated_at`, `completed_at` en
-- `completed_on` zelf (offline-first: het moment van de wijziging op het
-- apparaat, niet van het versturen). Er is bewust geen trigger; de standaard
-- `now()` is alleen een vangnet voor een insert zonder tijden.
-- `completed_on` is de lokale datum van het apparaat op het moment van
-- afvinken; hij wordt niet uit `completed_at` afgeleid (tijdzone/zomertijd).

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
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

alter table public.tasks enable row level security;

-- Voor de begrensde pull: alle open taken (`completed_on is null`) plus de
-- afgeronde taken van de laatste 90 dagen. `owner_id` staat voorop, dus deze
-- index dient ook elke zoekvraag op alleen de eigenaar (en de RLS-regels).
create index if not exists tasks_owner_id_completed_on_idx
  on public.tasks (owner_id, completed_on);

-- ---- RLS-beleid: gesplitst per operatie, net als `lists` (schema.sql) ----
-- Alleen eigen taken, en alleen met een bevestigd e-mailadres
-- (`public.is_email_confirmed()`, AGENTS.md §7.6).

drop policy if exists "tasks_select_own" on public.tasks;
drop policy if exists "tasks_insert_own" on public.tasks;
drop policy if exists "tasks_update_own" on public.tasks;
drop policy if exists "tasks_delete_own" on public.tasks;

create policy "tasks_select_own" on public.tasks
  for select to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed());

create policy "tasks_insert_own" on public.tasks
  for insert to authenticated
  with check (owner_id = auth.uid() and public.is_email_confirmed());

create policy "tasks_update_own" on public.tasks
  for update to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed())
  with check (owner_id = auth.uid() and public.is_email_confirmed());

create policy "tasks_delete_own" on public.tasks
  for delete to authenticated
  using (owner_id = auth.uid() and public.is_email_confirmed());

-- ---- Volgorde opslaan in één request (zoals reorder_lists, reorder.sql) ----
-- `security invoker`: de RLS-regels hierboven gelden onverkort. Niet-ingelogde
-- bezoekers (`anon`) mogen de functie niet aanroepen.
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

-- De API (PostgREST) de nieuwe tabel en functie meteen laten zien.
notify pgrst, 'reload schema';
