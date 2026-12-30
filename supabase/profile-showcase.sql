-- Pointwell — "Working on" on a profile: you choose which communities and goals show there.
-- Run ONCE in the Supabase SQL editor, AFTER profile-view.sql, friends.sql and communities.sql.
-- Idempotent (safe to re-run). Does NOT modify any existing .sql.
--
-- profiles.showcase  — your choice, in order: [{ "type": "community", "id": "<uuid>" },
--                      { "type": "personal", "id": "<goal id>", "name": "<goal name>" }].
--                      NULL = never chosen. Only you can read or write the column itself
--                      (the existing self-only "profiles" RLS).
-- profile_showcase() — what someone else is allowed to see of it.
--
-- SECURITY (all enforced here, not in the app):
--   * The whole list follows can_view_profile: a private account's list is for its friends only,
--     and a blocked person gets nothing.
--   * A PRIVATE community is never revealed to someone who isn't in it, even if you picked it.
--   * A community shows only while you're still a member, under its current name.
--   * A goal is private until you pick it, and then only its name shows.
--   * Never chosen → your communities (same rule about private ones) and no goals.
--
-- Depends on: profiles, can_view_profile, communities, community_members, is_community_member.

alter table public.profiles add column if not exists showcase jsonb;

alter table public.profiles drop constraint if exists profiles_showcase_check;
alter table public.profiles add constraint profiles_showcase_check check (
  showcase is null
  or case when jsonb_typeof(showcase) = 'array'
       then jsonb_array_length(showcase) <= 60 and octet_length(showcase::text) <= 16000
       else false end
);

create or replace function public.profile_showcase(target uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select p.showcase from public.profiles p
    where p.id = target and auth.uid() is not null and public.can_view_profile(target)
  ),
  mine as (   -- the target's communities that THIS viewer may know about
    select c.id, c.name, public.is_community_member(c.id, auth.uid()) as is_member
    from public.community_members m
      join public.communities c on c.id = m.community_id
    where m.user_id = target
      and exists (select 1 from me)
      and (c.visibility in ('public', 'request_to_join') or public.is_community_member(c.id, auth.uid()))
  ),
  picked as (
    select i.item, i.ord
    from me, lateral jsonb_array_elements(case when jsonb_typeof(me.showcase) = 'array' then me.showcase else '[]'::jsonb end)
      with ordinality as i(item, ord)
    where jsonb_typeof(i.item) = 'object'
  ),
  shown as (
    select p.ord, jsonb_build_object('type', 'community', 'id', m.id, 'name', m.name, 'is_member', m.is_member) as item
    from picked p join mine m on m.id::text = p.item ->> 'id'
    where p.item ->> 'type' = 'community'
    union all
    select p.ord, jsonb_build_object('type', 'personal', 'name', left(btrim(p.item ->> 'name'), 60))
    from picked p
    where p.item ->> 'type' = 'personal' and nullif(btrim(coalesce(p.item ->> 'name', '')), '') is not null
    union all
    select row_number() over (order by m.name), jsonb_build_object('type', 'community', 'id', m.id, 'name', m.name, 'is_member', m.is_member)
    from mine m
    where (select showcase from me) is null
  )
  select coalesce((select jsonb_agg(s.item order by s.ord) from shown s), '[]'::jsonb);
$$;
revoke all on function public.profile_showcase(uuid) from public, anon;
grant execute on function public.profile_showcase(uuid) to authenticated;

notify pgrst, 'reload schema';

-- VERIFY (as a signed-in person): select public.profile_showcase('<someone you can see>');
--   a private account you aren't friends with → []; a private community you aren't in → not listed.
