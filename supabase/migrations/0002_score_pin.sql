-- Score PIN: people with no account can enter results if they know the tournament's PIN.
--
-- * The owner sets or clears the PIN. It lives in tournament_invites, which only the owner can read.
-- * PIN holders can only save scores and fill in the next knockout match. They cannot add
--   players, create rounds, change rules or end the league.
-- * 10 wrong PINs in 10 minutes lock PIN entry for that tournament until the window passes.
--   Logged-in members are not affected by the lock.

alter table public.tournament_invites
  add column score_pin text check (score_pin is null or char_length(score_pin) between 4 and 20);

create policy "owner sets score pin" on public.tournament_invites
  for update to authenticated
  using (exists (select 1 from public.tournaments t where t.id = tournament_id and t.owner_id = auth.uid()))
  with check (exists (select 1 from public.tournaments t where t.id = tournament_id and t.owner_id = auth.uid()));

grant update (score_pin) on public.tournament_invites to authenticated;

-- Only the functions below touch this table (RLS on, no policies, no grants).
create table public.pin_attempts (
  tournament_id uuid primary key references public.tournaments (id) on delete cascade,
  failures      int not null default 0,
  window_start  timestamptz not null default now()
);
alter table public.pin_attempts enable row level security;

-- Returns 'ok', 'bad_pin', 'locked' or 'no_pin'. Never raises, so a failed attempt is still counted.
create or replace function public.check_score_pin(t uuid, pin text) returns text
language plpgsql security definer set search_path = public as $$
declare
  real_pin text;
  attempts public.pin_attempts;
begin
  select score_pin into real_pin from public.tournament_invites where tournament_id = t;
  if real_pin is null then
    return 'no_pin';
  end if;

  insert into public.pin_attempts (tournament_id) values (t) on conflict do nothing;
  select * into attempts from public.pin_attempts where tournament_id = t for update;

  if attempts.window_start < now() - interval '10 minutes' then
    update public.pin_attempts set failures = 0, window_start = now() where tournament_id = t;
    attempts.failures := 0;
  end if;

  if attempts.failures >= 10 then
    return 'locked';
  end if;

  if pin is distinct from real_pin then
    update public.pin_attempts set failures = failures + 1 where tournament_id = t;
    return 'bad_pin';
  end if;

  return 'ok';
end $$;

revoke execute on function public.check_score_pin(uuid, text) from public, anon, authenticated;

-- Lets the page check a PIN before showing score buttons.
create or replace function public.unlock_scores(t uuid, pin text) returns text
language plpgsql security definer set search_path = public as $$
begin
  return public.check_score_pin(t, pin);
end $$;

-- Saves a result with the PIN. Same rules as the app: both scores or neither,
-- penalties only for a drawn knockout match, and only while that stage is running.
create or replace function public.pin_save_score(
  match_id uuid, pin text,
  new_home int, new_away int, new_home_pens int, new_away_pens int
) returns text
language plpgsql security definer set search_path = public as $$
declare
  m public.matches;
  cur_stage text;
  status text;
begin
  select * into m from public.matches where id = match_id;
  if not found then
    return 'not_found';
  end if;

  status := public.check_score_pin(m.tournament_id, pin);
  if status <> 'ok' then
    return status;
  end if;

  select t.stage into cur_stage from public.tournaments t where t.id = m.tournament_id;
  if cur_stage <> m.stage then
    return 'closed';
  end if;

  if (new_home is null) <> (new_away is null)
     or new_home < 0 or new_away < 0 or new_home_pens < 0 or new_away_pens < 0 then
    return 'invalid';
  end if;

  if m.stage = 'league' or new_home is null or new_home <> new_away then
    new_home_pens := null;
    new_away_pens := null;
  elsif new_home_pens is null or new_away_pens is null or new_home_pens = new_away_pens then
    return 'needs_pens';
  end if;

  update public.matches
     set home_score = new_home, away_score = new_away,
         home_pens = new_home_pens, away_pens = new_away_pens
   where id = match_id;
  return 'ok';
end $$;

-- Creates or corrects a later knockout match with the PIN (the app calls this after a result).
-- A match that already has a score is never changed. Sides must be players of this tournament.
create or replace function public.pin_set_knockout_match(
  t uuid, pin text, match_round int, match_slot int, home uuid[], away uuid[]
) returns text
language plpgsql security definer set search_path = public as $$
declare
  status text;
  cur_stage text;
begin
  status := public.check_score_pin(t, pin);
  if status <> 'ok' then
    return status;
  end if;

  select tt.stage into cur_stage from public.tournaments tt where tt.id = t;
  if cur_stage <> 'knockout' or match_round < 2 then
    return 'closed';
  end if;

  if cardinality(home) not between 1 and 2 or cardinality(away) not between 1 and 2
     or exists (
       select 1 from unnest(home || away) as side(pid)
       where not exists (select 1 from public.players p where p.id = side.pid and p.tournament_id = t)
     ) then
    return 'invalid';
  end if;

  insert into public.matches (tournament_id, stage, round, slot, home_ids, away_ids)
  values (t, 'knockout', match_round, match_slot, home, away)
  on conflict (tournament_id, stage, round, slot) do update
     set home_ids = excluded.home_ids, away_ids = excluded.away_ids
   where public.matches.home_score is null;
  return 'ok';
end $$;

grant execute on function public.unlock_scores(uuid, text) to anon, authenticated;
grant execute on function public.pin_save_score(uuid, text, int, int, int, int) to anon, authenticated;
grant execute on function public.pin_set_knockout_match(uuid, text, int, int, uuid[], uuid[]) to anon, authenticated;
