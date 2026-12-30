--
-- Pointwell — friends can nudge each other.
--
-- Until now a nudge only went through if the other person had switched nudges on AND was behind on
-- points right then, so almost every tap on Nudge was refused.
--
-- SECURITY MODEL
--   * A friend (both of you said yes) can nudge you, unless you switch it off:
--     profiles.allow_friend_nudges, on by default.
--   * Anyone else still needs what is_member_nudgeable() asks: you switched it on and you're behind.
--   * Blocked either way = never. One nudge per person per day stays enforced by the unique index
--     signals_one_per_type_per_day.
--   * people_i_can_nudge() tells the app whom to show the button for. It answers only for the person
--     asking, only about their friends and people they share a community with, and never says why
--     somebody isn't on it.
--
-- Idempotent: safe to re-run. Depends on signals.sql, messaging.sql, friends.sql, communities.sql.

alter table public.profiles
  add column if not exists allow_friend_nudges boolean not null default true;

create or replace function public.can_nudge(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select auth.uid() is not null
    and target <> auth.uid()
    and not public.is_blocked_between(auth.uid(), target)
    and (
      (public.are_friends(auth.uid(), target)
        and coalesce((select allow_friend_nudges from public.profiles where id = target), false))
      or public.is_member_nudgeable(target)
    );
$$;
revoke all on function public.can_nudge(uuid) from public, anon;
grant execute on function public.can_nudge(uuid) to authenticated;

create or replace function public.people_i_can_nudge()
returns table (user_id uuid)
language sql stable security definer set search_path = public
as $$
  select p.id
  from (
    select case when f.requester_user = auth.uid() then f.addressee_user else f.requester_user end as id
    from public.friend_requests f
    where f.status = 'accepted' and auth.uid() in (f.requester_user, f.addressee_user)
    union
    select other.user_id
    from public.community_members mine
    join public.community_members other on other.community_id = mine.community_id
    where mine.user_id = auth.uid()
  ) p
  where public.can_nudge(p.id);
$$;
revoke all on function public.people_i_can_nudge() from public, anon;
grant execute on function public.people_i_can_nudge() to authenticated;

-- The same rule as in friends.sql, except that a nudge now asks can_nudge().
drop policy if exists "signals insert as self" on public.signals;
create policy "signals insert as self" on public.signals
  for insert with check (
    auth.uid() = from_user
    and from_user <> to_user
    and not public.is_blocked_between(from_user, to_user)
    and (
      type = 'kudos'
      or (type = 'motivation' and public.can_nudge(to_user))
      or (type = 'text' and (public.profile_is_public(to_user) or public.are_friends(from_user, to_user)))
    )
  );
