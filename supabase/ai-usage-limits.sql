-- Pointwell — a daily limit per person on AI calls.
--
-- The four AI Edge Functions (parse-log, coach-chat, food-estimate, and generate-rules, which
-- is deployed as "bright-api") spend the owner's AI credits. Before each AI call they ask
-- use_ai_call() whether this person may make one more today
-- (supabase/functions/_shared/ai-guard.ts).
--
-- SECURITY MODEL
--   * ai_usage has RLS ENABLED with NO policies and no grants: the browser can't read or
--     change it, not even a person's own rows.
--   * use_ai_call() is SECURITY DEFINER with an empty search_path, and only the service role
--     (the Edge Functions) may run it. The limits live here, so no client can raise them.
--
-- Idempotent: safe to re-run. To change a limit, edit the numbers below and run it again.

create table if not exists public.ai_usage (
  user_id  uuid    not null references auth.users(id) on delete cascade,
  day      date    not null,             -- UTC day
  feature  text    not null,             -- the function's deployed name
  calls    integer not null default 0,
  primary key (user_id, day, feature)
);

alter table public.ai_usage enable row level security;
revoke all on table public.ai_usage from public, anon, authenticated;

-- Counts one call and returns true, or returns false (and counts nothing) at the limit.
-- One statement does the check and the count, so parallel calls can't slip past the limit.
create or replace function public.use_ai_call(p_user uuid, p_feature text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day   date := (now() at time zone 'utc')::date;
  v_calls integer;
  v_limit integer := case p_feature
    when 'parse-log'     then 150   -- reading what you type in "+" and in Coach
    when 'coach-chat'    then 150   -- Coach messages
    when 'food-estimate' then 50    -- photos
    when 'bright-api'    then 50    -- making and changing goals, the daily recap
  end;
begin
  if v_limit is null then
    raise exception 'use_ai_call: unknown feature %', p_feature;
  end if;

  insert into public.ai_usage as u (user_id, day, feature, calls)
  values (p_user, v_day, p_feature, 1)
  on conflict (user_id, day, feature) do update
    set calls = u.calls + 1
    where u.calls < v_limit
  returning u.calls into v_calls;

  -- First call of the day: drop this person's old rows, so the table stays small.
  if v_calls = 1 then
    delete from public.ai_usage where user_id = p_user and day < v_day - 30;
  end if;

  return v_calls is not null;
end;
$$;

-- Supabase grants EXECUTE on new functions to anon and authenticated by default; take it back.
revoke all on function public.use_ai_call(uuid, text) from public, anon, authenticated;
grant execute on function public.use_ai_call(uuid, text) to service_role;
