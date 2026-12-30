-- Pointwell — check-ins you can't just type in: the timer, and trackers.
--
-- A check-in in a community can ask for proof (set on the check-in itself, in communities.system):
--   * timer    `timed: true`: only minutes between Start and Stop in the app count.
--   * tracker  `dataSources: [...]` with `allowManualOverride: false`: only a number that came from a
--              connected tracker counts.
--
-- SECURITY MODEL
--   * The server keeps the time. Start and Stop are functions here, both stamped with now(); the
--     browser can neither write checkin_timers nor say how long it ran (it can only ask for less).
--   * The server reads the tracker. sync_tracker_checkins() copies the number the wearables function
--     stored in wearable_connections, which the browser can't write or even read.
--   * A trigger on community_entries turns away any client write that raises the amount of such a
--     check-in, however it is sent. Taking some off (Undo) is always allowed.
--   * community_entries.verified = the part of `amount` the server measured itself. Clients can't raise it.
--   * Members of a community see who has a timer running in it, and nobody else does.
--
-- It also fixes tracker numbers in communities in general: they were only ever added up on your own
-- screen, so the people you share a community with never saw them. Now they are saved like any log.
--
-- Idempotent: safe to re-run. Depends on communities.sql, community-device-autosync.sql, wearables.sql.

alter table public.community_entries
  add column if not exists verified numeric not null default 0;

-- One row per person while their timer runs; Stop removes it. One timer at a time, so the same
-- hour can't count twice.
create table if not exists public.checkin_timers (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  community_id uuid not null references public.communities(id) on delete cascade,
  rule_id      text not null,
  entry_date   date not null,                       -- your day when you pressed Start
  started_at   timestamptz not null default now()
);
create index if not exists checkin_timers_community_idx on public.checkin_timers (community_id);

alter table public.checkin_timers enable row level security;
revoke all on table public.checkin_timers from public, anon, authenticated;
grant select on table public.checkin_timers to authenticated;

drop policy if exists "timers read in my communities" on public.checkin_timers;
create policy "timers read in my communities" on public.checkin_timers
  for select to authenticated using (public.is_community_member(community_id, auth.uid()));

-- The check-in as the community has it now, or null.
create or replace function public.checkin_rule(p_community uuid, p_rule text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select r
  from public.communities c,
       jsonb_array_elements(case when jsonb_typeof(c.system -> 'rules') = 'array' then c.system -> 'rules' else '[]'::jsonb end) r
  where c.id = p_community and r ->> 'id' = p_rule
  limit 1;
$$;
revoke all on function public.checkin_rule(uuid, text) from public, anon, authenticated;

-- 'timer', 'tracker', or '' when anyone may just log it.
create or replace function public.checkin_proof(p_community uuid, p_rule text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((
    select case
      when r ->> 'timed' = 'true' then 'timer'
      when r ->> 'allowManualOverride' = 'false'
       and case when jsonb_typeof(r -> 'dataSources') = 'array' then jsonb_array_length(r -> 'dataSources') > 0 else false end then 'tracker'
      else '' end
    from public.checkin_rule(p_community, p_rule) r
  ), '');
$$;
revoke all on function public.checkin_proof(uuid, text) from public, anon;
grant execute on function public.checkin_proof(uuid, text) to authenticated;

-- Runs as whoever is writing: 'authenticated' for the browser, the owner for the functions below.
create or replace function public.community_entries_guard_checked()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_amount   numeric;
  v_verified numeric;
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;

  -- An upsert arrives here as an insert first, so compare with the saved row either way.
  select e.amount, e.verified into v_amount, v_verified
  from public.community_entries e
  where e.community_id = new.community_id and e.user_id = new.user_id
    and e.rule_id = new.rule_id and e.entry_date = new.entry_date;

  if new.amount > coalesce(v_amount, 0) and public.checkin_proof(new.community_id, new.rule_id) <> '' then
    raise exception 'This check-in only counts from its timer or a tracker' using errcode = 'check_violation';
  end if;
  new.verified := greatest(0, least(coalesce(v_verified, 0), new.amount));
  return new;
end;
$$;

drop trigger if exists community_entries_guard_checked_trg on public.community_entries;
create trigger community_entries_guard_checked_trg
  before insert or update on public.community_entries
  for each row execute function public.community_entries_guard_checked();

-- Start. If your timer is already running, that one keeps running and is returned.
create or replace function public.start_checkin_timer(p_community uuid, p_rule text, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  uuid := auth.uid();
  v_utc date := (now() at time zone 'utc')::date;
  v_row public.checkin_timers;
begin
  if v_me is null or not public.is_community_member(p_community, v_me) then
    raise exception 'You are not in this community' using errcode = 'insufficient_privilege';
  end if;
  if public.checkin_proof(p_community, p_rule) <> 'timer' then
    raise exception 'This check-in has no timer' using errcode = 'check_violation';
  end if;
  -- Your own calendar day is never more than one away from UTC's.
  if p_day is null or p_day not between v_utc - 1 and v_utc + 1 then
    raise exception 'That is not today' using errcode = 'check_violation';
  end if;

  insert into public.checkin_timers (user_id, community_id, rule_id, entry_date)
  values (v_me, p_community, p_rule, p_day)
  on conflict (user_id) do nothing;

  select * into v_row from public.checkin_timers where user_id = v_me;
  return to_jsonb(v_row) || jsonb_build_object('seconds', floor(extract(epoch from now() - v_row.started_at)));
end;
$$;
revoke all on function public.start_checkin_timer(uuid, text, date) from public, anon;
grant execute on function public.start_checkin_timer(uuid, text, date) to authenticated;

-- Stop, and count it. p_seconds can only make it less ("I forgot to stop"). One go counts four
-- hours at most. Returns null when no timer was running.
create or replace function public.stop_checkin_timer(p_seconds integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := auth.uid();
  v_timer public.checkin_timers;
  v_unit  text;
  v_secs  numeric;
  v_add   numeric := 0;
  v_total numeric;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = 'insufficient_privilege'; end if;

  delete from public.checkin_timers where user_id = v_me returning * into v_timer;
  if not found then return null; end if;

  v_secs := least(extract(epoch from now() - v_timer.started_at), 4 * 3600);
  if p_seconds is not null then v_secs := least(v_secs, greatest(p_seconds, 0)); end if;

  -- Still a member, and still a timer check-in? Otherwise the time counts for nothing.
  if public.is_community_member(v_timer.community_id, v_me)
     and public.checkin_proof(v_timer.community_id, v_timer.rule_id) = 'timer' then
    v_unit := lower(btrim(public.checkin_rule(v_timer.community_id, v_timer.rule_id) ->> 'unit'));
    v_add := case when v_unit in ('h', 'hr', 'hrs', 'hour', 'hours') then round(floor(v_secs / 60) / 60, 2)
                  else floor(v_secs / 60) end;
  end if;

  if v_add > 0 then
    insert into public.community_entries as e (community_id, user_id, rule_id, entry_date, amount, verified)
    values (v_timer.community_id, v_me, v_timer.rule_id, v_timer.entry_date, v_add, v_add)
    on conflict (community_id, user_id, rule_id, entry_date) do update
      set amount = e.amount + excluded.amount, verified = e.verified + excluded.verified, updated_at = now()
    returning e.amount into v_total;
  end if;

  return jsonb_build_object('community_id', v_timer.community_id, 'rule_id', v_timer.rule_id,
    'entry_date', v_timer.entry_date, 'counted', v_add, 'total', v_total, 'seconds', floor(v_secs));
end;
$$;
revoke all on function public.stop_checkin_timer(integer) from public, anon;
grant execute on function public.stop_checkin_timer(integer) to authenticated;

-- Copy your tracker's latest numbers into every community check-in that uses them. Called by the app
-- right after a sync. A tracker-only check-in gets exactly the tracker's number; one you can also type
-- in keeps whichever is higher, unless the community's owner turned off counting trackers.
create or replace function public.sync_tracker_checkins(p_day date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := auth.uid();
  v_utc   date := (now() at time zone 'utc')::date;
  v_daykey text := to_char(p_day, 'YYYYMMDD');
  v_rows  jsonb;
begin
  if v_me is null then raise exception 'Sign in first' using errcode = 'insufficient_privilege'; end if;
  if p_day is null or p_day not between v_utc - 1 and v_utc + 1 then
    raise exception 'That is not today' using errcode = 'check_violation';
  end if;

  with rules as (
    select c.id as community_id, r ->> 'id' as rule_id, r ->> 'sourceMetric' as metric,
           lower(btrim(coalesce(r ->> 'unit', ''))) as unit, r ->> 'simpleStyle' as style,
           r -> 'dataSources' as sources, r ->> 'allowManualOverride' = 'false' as only_tracker
    from public.community_members m
    join public.communities c on c.id = m.community_id,
    jsonb_array_elements(case when jsonb_typeof(c.system -> 'rules') = 'array' then c.system -> 'rules' else '[]'::jsonb end) r
    where m.user_id = v_me
      and jsonb_typeof(r -> 'dataSources') = 'array'
      and coalesce(r ->> 'timed', '') <> 'true'
      and coalesce(r ->> 'simpleStyle', '') <> 'penalty'
      and (c.allow_device_autosync is not false or r ->> 'allowManualOverride' = 'false')
  ), readings as (
    -- The highest of your trackers, never their sum. `<metric>-day` says which day a number belongs
    -- to, so last night can't count again tomorrow.
    select x.community_id, x.rule_id, x.only_tracker,
           max(case when x.style = 'yesNo' then 1
                    when x.metric = 'sleep-hours' and x.unit like 'min%' then round((w.last_metrics ->> x.metric)::numeric * 60)
                    else (w.last_metrics ->> x.metric)::numeric end) as value
    from rules x
    join public.wearable_connections w
      on w.user_id = v_me and x.sources ? w.provider and w.last_synced_at > now() - interval '1 hour'
    where jsonb_typeof(w.last_metrics -> x.metric) = 'number'
      and (w.last_metrics ->> x.metric)::numeric > 0
      and coalesce(w.last_metrics ->> (case when x.metric like 'sleep-%' then 'sleep' else x.metric end || '-day'), v_daykey) = v_daykey
    group by x.community_id, x.rule_id, x.only_tracker
  ), saved as (
    insert into public.community_entries as e (community_id, user_id, rule_id, entry_date, amount, verified)
    select community_id, v_me, rule_id, p_day, value, value from readings
    on conflict (community_id, user_id, rule_id, entry_date) do update
      set amount = case when public.checkin_proof(e.community_id, e.rule_id) = 'tracker' then excluded.amount
                        else greatest(e.amount, excluded.amount) end,
          verified = excluded.verified, updated_at = now()
      where e.verified is distinct from excluded.verified
    returning e.*
  )
  select coalesce(jsonb_agg(to_jsonb(saved)), '[]'::jsonb) into v_rows from saved;
  return v_rows;
end;
$$;
revoke all on function public.sync_tracker_checkins(date) from public, anon;
grant execute on function public.sync_tracker_checkins(date) to authenticated;

-- VERIFY (after applying):
--   select tgname from pg_trigger where tgrelid = 'public.community_entries'::regclass and not tgisinternal;
--   select grantee, privilege_type from information_schema.role_table_grants where table_name = 'checkin_timers';
