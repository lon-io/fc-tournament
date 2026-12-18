-- FC Tournament schema.
-- Run this once in the Supabase SQL editor (or with `supabase db push`).
--
-- Access model:
--   * Anyone with the link can view a tournament, its players and matches.
--   * Members can add players and enter results. The creator is a member.
--   * Other people become members through the invite link (join_tournament).
--   * Only the owner can change tournament settings and stage.

create table public.tournaments (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  format      text not null check (format in ('1v1', '2v2')),
  legs        int  not null default 1 check (legs between 1 and 4),
  points_win  int  not null default 3,
  points_draw int  not null default 1,
  points_loss int  not null default 0,
  stage       text not null default 'setup'
              check (stage in ('setup', 'league', 'knockout', 'finished')),
  created_at  timestamptz not null default now()
);

-- Kept apart from tournaments, because tournaments are publicly readable.
create table public.tournament_invites (
  tournament_id uuid primary key references public.tournaments (id) on delete cascade,
  code          text not null default replace(gen_random_uuid()::text, '-', '')
);

create table public.tournament_members (
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  user_id       uuid not null references auth.users (id) on delete cascade,
  joined_at     timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

create table public.players (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  created_at    timestamptz not null default now()
);
create unique index players_unique_name on public.players (tournament_id, lower(name));

-- One row per game. A side is an array of player ids: one id for 1v1, two for 2v2.
create table public.matches (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  stage         text not null check (stage in ('league', 'knockout')),
  round         int  not null check (round >= 1),
  slot          int  not null check (slot >= 0),
  home_ids      uuid[] not null check (cardinality(home_ids) between 1 and 2),
  away_ids      uuid[] not null check (cardinality(away_ids) between 1 and 2),
  home_score    int check (home_score >= 0),
  away_score    int check (away_score >= 0),
  home_pens     int check (home_pens >= 0),
  away_pens     int check (away_pens >= 0),
  updated_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid(),
  unique (tournament_id, stage, round, slot),
  check ((home_score is null) = (away_score is null))
);
create index matches_tournament on public.matches (tournament_id);

create or replace function public.touch_match() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

create trigger matches_touch before update on public.matches
  for each row execute function public.touch_match();

-- The creator becomes a member, and the tournament gets an invite code.
create or replace function public.on_tournament_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.tournament_members (tournament_id, user_id) values (new.id, new.owner_id);
  insert into public.tournament_invites (tournament_id) values (new.id);
  return new;
end $$;

create trigger tournaments_created after insert on public.tournaments
  for each row execute function public.on_tournament_created();

create or replace function public.is_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.tournament_members
    where tournament_id = t and user_id = auth.uid()
  );
$$;

create or replace function public.join_tournament(t uuid, invite_code text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'You must log in to join';
  end if;
  if not exists (
    select 1 from public.tournament_invites where tournament_id = t and code = invite_code
  ) then
    return false;
  end if;
  insert into public.tournament_members (tournament_id, user_id)
  values (t, auth.uid())
  on conflict do nothing;
  return true;
end $$;

revoke execute on function public.join_tournament(uuid, text) from anon;

-- Row level security ---------------------------------------------------------

alter table public.tournaments        enable row level security;
alter table public.tournament_invites enable row level security;
alter table public.tournament_members enable row level security;
alter table public.players            enable row level security;
alter table public.matches            enable row level security;

create policy "tournaments are public" on public.tournaments
  for select using (true);
create policy "logged-in users create tournaments" on public.tournaments
  for insert to authenticated with check (owner_id = auth.uid());
create policy "owner updates tournament" on public.tournaments
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "owner deletes tournament" on public.tournaments
  for delete to authenticated using (owner_id = auth.uid());

create policy "owner reads invite" on public.tournament_invites
  for select to authenticated using (
    exists (select 1 from public.tournaments t where t.id = tournament_id and t.owner_id = auth.uid())
  );

create policy "members see members" on public.tournament_members
  for select to authenticated using (public.is_member(tournament_id));
create policy "members can leave" on public.tournament_members
  for delete to authenticated using (user_id = auth.uid());

create policy "players are public" on public.players
  for select using (true);
create policy "members add players" on public.players
  for insert to authenticated with check (public.is_member(tournament_id));
create policy "members rename players" on public.players
  for update to authenticated using (public.is_member(tournament_id));
create policy "members remove players" on public.players
  for delete to authenticated using (public.is_member(tournament_id));

create policy "matches are public" on public.matches
  for select using (true);
create policy "members add matches" on public.matches
  for insert to authenticated with check (public.is_member(tournament_id));
create policy "members enter results" on public.matches
  for update to authenticated using (public.is_member(tournament_id));
create policy "members remove matches" on public.matches
  for delete to authenticated using (public.is_member(tournament_id));

-- Explicit grants, so this works when "Grant API access to new tables automatically" is off.
grant usage on schema public to anon, authenticated;
grant execute on function public.is_member(uuid) to anon, authenticated;
grant execute on function public.join_tournament(uuid, text) to authenticated;
grant select on public.tournaments, public.players, public.matches to anon, authenticated;
grant insert, update, delete on public.tournaments, public.players, public.matches to authenticated;
grant select on public.tournament_invites to authenticated;
grant select, delete on public.tournament_members to authenticated;

-- Live updates ---------------------------------------------------------------
alter publication supabase_realtime add table public.tournaments, public.players, public.matches;
