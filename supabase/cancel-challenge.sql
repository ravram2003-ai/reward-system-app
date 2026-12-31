-- ═══════════════════════════════════════════════════════════════════════════
-- Take back a one on one you asked for.
--
-- challenges.sql has no DELETE policy, so with RLS on nobody can remove a row. This adds the one
-- case that should be possible: the person who asked, and only while the other one hasn't answered.
-- Once it's accepted it's a match between two people, and it stays.
--
-- Safe to re-run. Adds one policy and changes nothing that is already there.
-- Run in: Supabase Dashboard > SQL Editor. Depends on: challenges.sql.
-- ═══════════════════════════════════════════════════════════════════════════
drop policy if exists "challenges cancel by challenger" on public.challenges;
create policy "challenges cancel by challenger" on public.challenges
  for delete to authenticated
  using (challenger_user = auth.uid() and status = 'pending');

-- VERIFY:
--   select policyname, cmd, roles, qual from pg_policies
--    where schemaname = 'public' and tablename = 'challenges' order by cmd, policyname;
--   -- expect 5 policies: 1 DELETE, 1 INSERT, 1 SELECT, 2 UPDATE.
