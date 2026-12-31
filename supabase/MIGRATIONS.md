# Supabase migrations — run order & status

All `.sql` files are idempotent (safe to re-run). Run each **in the Supabase SQL editor**,
in the order below — each depends on the ones above it. After running one, tick its box so
you know what's live in production.

> Common failure: a feature loads in the app but every action fails → the matching
> migration below hasn't been run yet. Check this list first.

## Run order

- [ ] **1. signals.sql** — base: creates `profiles`, the `signals` table (kudos/messages
  + in-app notifications), and the new-user trigger. *(no deps)*
- [ ] **2. search-onboarding.sql** — adds profile columns (`visibility`,
  `onboarding_completed`) + `search_profiles`. *(after signals)*
- [ ] **3. profile-pictures.sql** — profile avatar support (`avatar_url`). **Also create
  the `avatars` storage bucket** if not present. *(after signals)*
- [ ] **4. messaging.sql** — direct messages, blocks, reports. *(after signals)*
- [ ] **5. friends.sql** — friend requests/graph + `are_friends`, `profile_is_public`.
  *(after messaging + search-onboarding)*
- [ ] **6. communities.sql** — communities, memberships, community entries, RLS. *(base
  for everything community)*
- [ ] **7. community-discovery.sql** — name search, request-to-join tier, secret tier.
  *(after communities)*
- [ ] **8. friends-activity.sql** — friends' today activity helpers. *(after communities +
  search-onboarding + friends)*
- [ ] **9. feed-social.sql** — likes + comments on entries (`entry_likes`,
  `entry_comments`). *(after communities)*
- [ ] **10. discover-feed.sql** — `follows` table + the Discover feed function. *(after
  feed-social + friends + messaging)*
- [ ] **11. follower-count.sql** — follower/following counts. *(after discover-feed —
  needs `follows`)*
- [ ] **12. public-systems.sql** — public reward-system discovery/copy. *(after friends —
  needs `profile_is_public`)*
- [ ] **13. profile-view.sql** — profile page data (public communities + systems + recent
  posts) gated by `can_view_profile`. *(after feed-social + communities + follows)*
- [ ] **14. notifications.sql** — notifications table + triggers on likes/comments/friend
  requests (bell). *(after feed-social + friends)*
- [ ] **15. wearables.sql** — wearables (Fitbit/Whoop) tokens + RLS. *(independent — run
  anytime; pairs with the `wearables` edge function)*
- [x] **16. world-media.sql** — world cover photo + app icon: adds `cover_url`/`icon_url` to
  `communities` + `public_systems`, and a PRIVATE **`world-media` storage bucket** with
  owner-only write + visibility-gated read (`can_read_world_media`). *(after communities +
  community-discovery + public-systems + friends — needs `is_community_member`,
  `profile_is_public`, and the `request_to_join` visibility tier)*. **The upcoming world-detail
  cover/icon UI won't work until this is run and the bucket exists.**
- [x] **17. popular-communities.sql** — (re)creates the `popular_communities(lim)` SECURITY
  DEFINER function (public-only, ranked by member count) that onboarding's "Communities to
  join" fallback calls. It's defined in community-discovery.sql §3b but the live DB predates
  that block, so the RPC is missing and the fallback always renders empty. *(after
  community-discovery — needs `join_requests`, `community_members`, `is_community_member`)*.
  **Until this runs, `sb.rpc("popular_communities", …)` errors and the fallback stays empty.**
  ⚠ Re-running #7 community-discovery.sql later silently revokes anon's EXECUTE on this
  function (its §3b grants authenticated only) — re-run #17 afterward to restore it.
- [x] **18. profile-bio-connections.sql** — profile-redesign foundation: adds `profiles.bio`
  (text, ≤280 via CHECK) + SECURITY DEFINER `profile_followers(target)` / `profile_following(target)`
  returning `{id, display_name, handle, avatar_url, viewer_follows}`, privacy-gated by the existing
  `can_view_profile` (public/self/approved-follower; private → 0 rows; anon can't enumerate private
  connections). Granted anon + authenticated, read-only. *(after profile-view — needs
  `can_view_profile`; also `follows`, `profiles`, `profile_is_public`, `are_friends`)*.
- [x] **19. profile-bio-rpc.sql** — privacy-gated read of another profile's `bio`:
  SECURITY DEFINER `profile_bio(target)` returning the bio when `can_view_profile` (public/self/
  approved-follower), else NULL. Granted anon + authenticated, read-only. Powers the redesigned
  profile header. *(after #18 — needs `profiles.bio`; and profile-view's `can_view_profile`)*.
- [x] **20. profile-cover.sql** — adds `profiles.cover_url` (text, nullable) for the profile cover
  banner. Own-profile field governed by the existing self-only `profiles` RLS (updateProfile path);
  intentionally NOT exposed via `get_profile_overview` (others see the default gradient). Storage
  REUSES the existing public **avatars** bucket + its path-based owner-only-write policies (from
  profile-pictures.sql) — no new bucket, no policy change. *(after #1 profile-pictures — reuses the
  avatars bucket)*.
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-07-28 — it had been MISSED, and
  because `getMyFlags` selects every profile column in ONE query, the absent column failed that
  whole select (42703). The error is swallowed → `flags` came back null → handle, visibility
  (privacy!), avatar_url, bio and the motivation opt-in all silently fell back to local defaults on
  every sign-in. Verified after applying: the column exists (text, nullable), the exact getMyFlags
  select now succeeds, and `profiles` RLS (3 policies) covers the new column unchanged.
- [x] **21. community-device-autosync.sql** — adds `communities.allow_device_autosync` (boolean,
  not null, default false). Owner opt-in to let members' connected-device totals auto-count toward
  the community leaderboard on login/sync. Owner-only write via the existing "communities update by
  owner" RLS (no new policy). *(after #N communities — adds a column to `communities`)*.
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-06-25; verified column present
  (boolean / not null / default false).
- [x] **22. community-entry-delete.sql** — adds the author-only DELETE policy "entries delete own"
  on `community_entries` (`for delete using (user_id = auth.uid())`) so a member can delete only
  their own post via the feed ⋯ menu; anon + non-authors are blocked. Mirrors "members leave self".
  No schema change. *(after #6 communities — needs `community_entries`)*.
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-06-25; verified policy present
  (`entries delete own` | DELETE | `(user_id = auth.uid())`).
- [x] **23. challenges.sql** — head-to-head (1v1) community challenges: a `challenges` table
  (community_id, challenger/opponent, metric, duration + start_at/end_at window, status, winner,
  forfeit) + a `is_community_owner` SECURITY DEFINER helper + RLS — a member INSERTs as the
  challenger in a community they belong to; the two participants + the community owner SELECT; the
  OPPONENT updates pending→active/declined; the OWNER (or service role) finalizes →done. anon can't
  read/write. Scores are computed in the app from `community_entries` over the window — NOT stored.
  *(after #6 communities — needs `communities`, `community_members`, `is_community_member`)*.
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-06-26; verified 4 policies present
  (1 INSERT, 1 SELECT, 2 UPDATE) + `challenges` table.
- [ ] **24. profile-posts.sql** — PROFILE posts (personal posts on your profile + your followers'
  feed, independent of any community): a `profile_posts` table (`user_id`, `photo_path`, `message`,
  `created_at`; CHECK needs a photo OR message) + **parallel** `profile_post_likes` /
  `profile_post_comments` (same shape as the community like/comment tables, so the SAME feed UI is
  reused) + read RPCs `get_profile_posts_social` / `get_profile_post_comments`. RLS reuses the
  canonical profile gate: author-only write; SELECT is follow-gated — PUBLIC author readable by
  anyone incl. **signed-out/anon** (Discover), PRIVATE author readable only by the author +
  approved followers (`are_friends`); the anon key can't read a private author's posts or their
  likes/comments. Chose parallel tables over a polymorphic target because generalizing the live
  `entry_likes`/`entry_comments` (FK + PK + RLS hard-wired to community membership, authenticated-only)
  would be a risky rewrite of tables holding data. *(after #13 profile-view — needs `can_view_profile`;
  also friends.sql `profile_is_public`/`are_friends`, messaging.sql `is_blocked_between`, profiles)*.
  ⚠ This migration `grant execute ... to anon` on `profile_is_public(uuid)` (needed so the anon read
  policy can evaluate public-ness). Re-running **#5 friends.sql** later re-REVOKES that anon grant —
  re-run #24 afterward to restore signed-out reads of public profile posts. Profile-post photos reuse
  the existing **entry-photo** storage bucket (no new bucket). **Until this runs, profile-posts code
  loads but every read/write fails.**
- [ ] **25. autosync-default-on.sql** — make community device auto-count ON by default: flips
  `communities.allow_device_autosync` column DEFAULT to true and backfills existing rows that are
  null OR false to true (the old false was the wrong default, not a deliberate opt-out). The owner
  opt-OUT is preserved (client reads `allow_device_autosync !== false`; Settings can set it false).
  Idempotent. *(after #21 community-device-autosync — alters the same column)*. **Run this so THE
  BOYS' Steps (and every synced community rule) auto-fills instead of showing 0 with a manual + Log.**
- [x] **26. post-first-feed.sql** — "one post, many feeds" (post-first composer, Phase 1: schema+RLS):
  `posts` (caption/photo/`activity` jsonb/`is_shared`) + `post_targets` (target_type profile|community,
  target_id, per-target points) + `post_likes`/`post_comments` (engagement on the POST → shared thread
  across every feed it appears in) + a nullable `community_entries.post_id` (links the per-rule scoring
  rows to their post; ON DELETE CASCADE so deleting a post removes its points; leaderboard sum
  unchanged). RLS: author-only write; a post is visible to the author, else only when SHARED and it has
  a target the viewer may see — a COMMUNITY target they're a member of, or a PROFILE target they may
  view (`can_view_profile`). ANON may read a shared post ONLY via a PUBLIC profile target (never a
  community target, never a private post) — `can_view_post` / `post_is_public_anon` helpers + read RPCs
  `get_posts_social` / `get_post_comments`. *(after #6 communities, #13 profile-view, #24 profile-posts
  — reuses is_community_member / can_view_profile / profile_is_public)*. Post photos reuse the existing
  **entry-photo** bucket. **Phases 2–4 (composer, read paths, delete) are app-only — no further SQL.**
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-06-30; verified 4 tables +
  `community_entries.post_id` column + 17 policies + the 4 helper/read functions present, anon read
  limited to public-profile posts, advisor clean (no RLS gaps).
- [x] **27. compete-contests.sql** — Compete: generalized **contests** (Phase 2 = TEAM battles; Phase 3
  adds tournaments). Three tables — `contests` (community_id, creator_user, format team|tournament, metric,
  scoring_mode total|avg_active, start_at/end_at, status pending/active/done), `contest_teams`
  (contest_id, name, color), `contest_participants` (contest_id, user_id, team_id, seed, eliminated;
  unique per contest+user) — + `can_read_contest`/`can_manage_contest` SECURITY DEFINER helpers + RLS.
  RLS: any **member** of the contest's community reads it; the **creator** starts it (as themselves); the
  **creator or community owner** manages/cancels (teams + participants follow the same gate; an inserted
  participant must be a community member). Scores are NOT stored — team totals compute in the app from
  `community_entries` over the window. anon (null auth.uid()) is denied by every policy. Idempotent.
  *(after #6 communities + #23 challenges — reuses is_community_member / is_community_owner)*. 1v1 duels
  keep using `challenges`; the Compete hub shows both. **Until this runs, team contests can't be created/read.**
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-06-30; verified 3 tables + 12 policies
  (4 each) present, `can_read_contest`/`can_manage_contest` granted to authenticated only, anon denied.
- [x] **28. compete-tournaments.sql** — Compete Phase 3: single-elimination **tournament** matches.
  `contest_matches` (contest_id, round, slot, a_user/b_user, a_score/b_score, winner_user, window_start/end,
  status pending|active|done; unique per contest+round+slot) + RLS reusing the **#27** helpers — any
  community member reads (`can_read_contest`), the contest creator or community owner manages
  (`can_manage_contest`); anon denied. Each round has its own window; when a round's clock ends the app
  computes both scores from `community_entries` and persists the winner here, then advances. Idempotent.
  *(after #27 compete-contests — needs `contests` + can_read_contest/can_manage_contest)*. **Until this runs,
  tournaments can't be created/read.**
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-06-30; verified `contest_matches` table +
  4 policies (1 each) present, anon denied.
- [x] **29. compete-team-draft.sql** — Compete: **captains draft** (a third way to form team-battle teams,
  alongside auto-draft and pick-myself, which need no SQL). Additive: adds `'drafting'` to the
  `contests.status` CHECK, `contest_participants.is_captain` (boolean), and `contests.draft_deadline`
  (timestamptz per-pick clock). Server-validated picks via SECURITY DEFINER functions — `contest_on_clock_team`
  (snake order over the 2 captain teams), `draft_pick(contest, player)` (the ON-CLOCK captain assigns an
  available pool player to their team; validates drafting status + member + captain + turn + player-available;
  seeds pick order; empties pool → status `active`), and `draft_autopick(contest)` (any member may flush a
  TIMEOUT pick once `draft_deadline` passes, so an idle captain can't stall). Both lock the contest row to
  serialize concurrent picks; anon (null auth.uid()) denied by every function. *(after #27 compete-contests —
  needs `contests` / `contest_participants` / `is_community_member`)*. **Until this runs, captains draft can't
  start (auto-draft + pick-myself still work).**
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-06-30; verified the CHECK includes
  `'drafting'`, `is_captain` + `draft_deadline` columns present, 3 functions present, snake order test passed.

- [x] **30. world-layout.sql** — adds `profiles.world_layout` (jsonb, nullable): the user's Worlds
  pager arrangement — `{ entries: [{worldId, size, page, index}], archived: [worldId] }`. Own-profile
  preference governed by the EXISTING self-only `profiles` RLS (no new policy, and deliberately NOT
  exposed via `get_profile_overview`, so nobody else can read your layout). `archived` only hides a
  world from the pager — the community/system, its rules and every entry are untouched, so removing
  a tile is non-destructive and reversible. *(after #1 — needs the `profiles` table)*.
  Since 2026-12-29 the app also keeps `noRing: [worldId]` and `checkins: { worldId: { order: [ruleId],
  hidden: [ruleId] } }` and `picks` (your shortcuts on "+") in the same column. Nothing to run.
  **Until this runs, the layout still works but stays LOCAL** (localStorage only): the client's
  read/write degrade to null, so drag-order/size/archive won't follow you to another device.
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-07-29 via MCP. Verified after
  applying: column present (jsonb / nullable), `profiles` RLS still enabled with its 3 existing
  policies (no new policy added), the client's `select world_layout` read succeeds, the exact
  written payload round-trips (entries + archived), and `get_profile_overview` does NOT reference
  `world_layout` — so another viewer can never read your arrangement.

- [x] **31. world-tile-bg.sql** — adds `communities.tile_bg` (jsonb, nullable): how that world's
  Worlds-page tile paints its background — `{kind:"photo"|"preset", preset, opacity}`. The photo
  itself is NOT stored here: a photo background reuses the world's existing `cover_url` path in the
  private `world-media` bucket (#see world-media.sql), so it's the same upload, the same resized
  asset and the same cached signed URL the cover already uses — no new bucket, no extra egress.
  **No new policy**: `communities` RLS already restricts UPDATE to `owner_user = auth.uid()`, so
  only the owner can set a background, and reads follow the existing member-visibility policy.
  *(after the base schema — needs the `communities` table)*.
  **Until this runs, backgrounds still work but stay LOCAL** (localStorage only): the client's
  save degrades to local state, so a community background won't follow you to another device or
  show for other members. Personal systems are local by design and unaffected either way.

- [ ] **32. community-activity.sql** — the members-only world **Activity** tab. Adds `posts.kind`
  (`'post' | 'activity' | 'message'` — `message` = a note posted inside a world with "Attach today's
  logs" OFF; both non-`post` kinds live only in that world's Activity), `posts.activity_community`,
  `posts.activity_date` + a unique partial index
  (one "day anchor" per author · world · day); `ensure_activity_post(p_community, p_author, p_date)`
  (SECURITY DEFINER, authenticated only: caller AND author must be members; another member's day only
  if they logged that day; returns the existing anchor or creates it + its ONE community target,
  race-safe); guards (no profile target on an activity or message post, kind/world/day immutable, and
  `community_entries.post_id` can never point at an anchor — that FK cascades and deleting a note must
  never delete points); `posts_has_content` re-declared so an EMPTY anchor is allowed (`kind =
  'activity'` only — plain posts keep the original rule). Bell: `notifications.post_id` + triggers on
  `post_likes` / `post_comments` (post likes/comments never notified before — only entry ones did) and
  `get_notifications()` gains `post_id / post_kind / world_id / world_name` + the comment `body`.
  Storage: the five dashboard-made `entry-photos` policies are now DECLARED here with the same names
  — read "<world>/<uid>/…" = that world's current members, PLUS the uploader (new); `::uuid` casts
  regex-guarded so a non-uuid path denies instead of throwing. *(after #26 post-first-feed, #14
  notifications, #9 feed-social)*.
  **Until this runs:** logging is untouched (quiet logs never touch `posts`); the Activity tab still
  lists everyone's logs from `community_entries` and shows ONE notice — "Comments and photos need a
  database update" — in place of the message box; likes/comments/photos are disabled, never silent.
  The client probes `posts.kind` once per session and only then selects the new columns.
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-10-29 via MCP. Verified live: 3 columns,
  `ensure_activity_post` + the 3 guards + 2 bell triggers present, `posts_has_content` relaxed for
  anchors, the 5 entry-photos policies re-declared; a non-member and anon read nothing of an anchor
  (posts / targets / likes / comments / social RPCs / storage), `ensure_activity_post` rejects a
  non-member caller and a non-member author, a profile target on an anchor / a kind flip / an
  entry→anchor link all raise 23514, world photos read only by current members (+ uploader).

- [ ] **33. share-to-feed.sql** — the main Feed becomes deliberate posts only. Adds
  `posts.shared_from` (→ posts, on delete set null) + a unique partial index (one share per source
  per author) and `share_to_feed(p_src, p_caption, p_photo_path, p_snapshot)` (SECURITY DEFINER,
  authenticated only: caller must be the source's author; requires a caption and/or photo — a stat
  card alone is not a post; inserts a NEW `kind = 'post'` row with ONE profile target and
  `activity` = the source's items + the stat-card snapshot; a repeat returns the existing post; the
  source can't itself be on the Feed; the photo must be the author's own `personal/<uid>/…` copy) and
  a `post_targets` guard: a profile target needs a caption and/or photo (a bare log can never reach the
  Feed, by any client).
  Storage: `can_read_photo_via_post()` + policy "entry photos read via post" — an entry-photos object
  referenced by a post the caller `can_view_post` is readable (the Feed post's photo is a CLIENT-MADE
  COPY under `personal/<uid>/…`; the members-only Activity original stays private). This also fixes
  "+" composer photos (always under `personal/<uid>`) for followers. Discover: `discover_posts()` —
  public SHARED posts from accounts you don't follow (same gates + ranking shape as `discover_feed`);
  the client falls back to the entries-based `discover_feed` until this runs. *(after #32 community-activity —
  run that first; it adds `posts.kind`)*.
  **Until this runs:** "Share to Feed" shows "Sharing needs a database update"; the Feed's new rules
  (shared posts only) apply regardless. The client probes `posts.shared_from` once per session.
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-10-29 via MCP. Verified live:
  `share_to_feed` rejects a stat card alone, a whitespace caption, a world-original photo path, a
  non-author, and a share of a Feed post; a valid share returns one profile-target post and a repeat
  returns the same id; Activity comments stay off the Feed post; a real photo share copied the
  original to `personal/<me>/…` — a non-member of the world reads the copy (public profile) but not
  the original, anon reads neither object. Not run live: the private-profile case (my profile
  visibility change was blocked by the tool's permission layer; the gate is `can_view_post` →
  `can_view_profile`, unchanged) and the bell for a post comment (needs a second account).

- [x] **34. ai-usage-limits.sql** — a daily limit per person on AI calls. Adds `ai_usage` (one row per
  person, UTC day and function; RLS on with NO policies and no grants, so the browser can't read or
  change it) and `use_ai_call(p_user, p_feature)` (SECURITY DEFINER, empty search_path, **service role
  only**): counts one call and returns true, or returns false at the limit. Limits per person per day:
  parse-log 150, coach-chat 150, food-estimate 50, bright-api 50. To change one, edit the numbers in the
  file and run it again; no deploy needed. *(independent — run anytime; pairs with
  `functions/_shared/ai-guard.ts`)*.
  **Run this BEFORE deploying the four AI functions:** they refuse every call (503) when they can't count
  it, and the app then uses its non-AI fallbacks.
  Applied to the live project (ref `ejoccpqbozgzixrejlhd`) on 2026-12-29 via MCP. Verified live: RLS on with
  0 policies, anon and authenticated can use neither the table nor the function, each signed-in call counts
  once, and at the limit all four functions answer 429.

- [x] **35. profile-showcase.sql** — "Working on" on a profile. Adds `profiles.showcase` (jsonb, nullable: the
  communities and goals you chose to show; self-only like the rest of the row) and `profile_showcase(target)`
  (SECURITY DEFINER, signed-in people only): follows `can_view_profile`, never names a private community to
  someone who isn't in it, and shows a goal's name only if it was picked. *(depends on profile-view,
  friends, communities)*. **Applied 2026-12-29** via MCP, after a rolled-back trial over every pair of
  people. Not run yet → the app still works: your own list shows, other people's is empty.

- [x] **36. checked-checkins.sql** — check-ins you can't just type in. Adds `community_entries.verified` (the part
  of the amount the server measured), `checkin_timers` (one running timer per person; members of that community
  can read it, nobody can write it directly), `start_checkin_timer` / `stop_checkin_timer` (the server keeps
  the time; four hours a go at most), `sync_tracker_checkins` (copies your tracker's numbers from
  `wearable_connections` into the check-ins that use them, so everyone in the community sees them) and a guard
  trigger: no client can raise the amount of a timer or tracker-only check-in. *(depends on communities,
  community-device-autosync, wearables)*. Deploy `wearables` again with it: it now says which day a number
  belongs to. **Applied 2026-12-29** via MCP, after a rolled-back trial of who can read, start, stop and type
  what (24 checks), then one real timer started, stopped and undone. Not run → the app still works, but Start
  says it couldn't start the timer and tracker numbers in a community only show on your own screen.

- [x] **37. friend-nudges.sql** — friends can nudge each other. Adds `profiles.allow_friend_nudges` (on by default),
  `can_nudge(target)` (a friend who allows it, or `is_member_nudgeable`; never across a block) and
  `people_i_can_nudge()` (signed-in people only; who gets a Nudge button), and replaces the policy "signals insert
  as self" with the same one using `can_nudge`. Still one nudge per person per day. *(depends on signals, messaging,
  friends, communities)*. Tried on the live database on 2026-12-29 and rolled back: friend ok, second one that
  day refused, switched off refused, not a friend refused, in someone else's name refused, anon refused.
  **Applied 2026-12-30** via MCP. Not run → the app still works, but nobody gets a Nudge button and the "Friends can
  nudge me" switch is hidden.

- [x] **38. cancel-challenge.sql** — take back a one on one you asked for. Adds one policy, "challenges cancel by
  challenger": you can delete your own challenge while it's unanswered, nobody else's and nothing that has started.
  *(depends on challenges)*. **Applied 2026-12-31** via MCP and tried live in a transaction that was rolled back:
  signed out refused, the one who was asked refused, already started refused, your own unanswered one removed.
  Not run → the app still works, but Cancel request says it couldn't cancel it.

## Edge functions (deploy separately, not via SQL editor)
- **AI functions are for signed-in people only.** `parse-log`, `coach-chat`, `food-estimate` and
  `generate-rules` (`bright-api`) all call `_shared/ai-guard.ts` first: no real person behind the token →
  401 (the public anon key is a valid JWT, so `verify_jwt` alone lets it in), over the daily limit → 429,
  can't check → 503. Deploy each one together with that shared file. A new AI function must call it too,
  and needs its own line in `use_ai_call` (#34).
  **Deployed 2026-12-29** via MCP (`verify_jwt` ON): parse-log v7, coach-chat v4, food-estimate v5,
  bright-api v13. Verified live: the anon key gets 401 from all four, a signed-in person gets real answers.
- `supabase functions deploy coach-chat` — reads what you say to Coach: a log, a question, a post or a chat. **Changed 2026-12-31, not deployed
  yet:** it now knows `post` (what goes on it, who sees it, your own words). Until it is, Coach reads simple requests itself
  ("post my day", "post that to Dawn Patrol") and only unusual wordings miss.
- `supabase functions deploy generate-rules` — AI rule generation (onboarding + Build).
  Deployed slug is **`bright-api`** (NOT `generate-rules` — the slug and the folder differ).
  One function serves four additive `mode` branches: *(default)* generate · `refine` ·
  `recap` (Yesterday-recapped card) · `checkin` (Quick check-in card copy). Each has a client-side
  fallback, so a stale deploy degrades to locally-composed text rather than erroring — which is
  exactly how `recap` sat undeployed for weeks without anyone noticing.
  **Deployed v12 on 2026-07-28** (was v11, June 23 — missing BOTH `recap` and `checkin`).
  Verified live after deploying: `checkin` → `{"copy":{"intro":"It's around your usual protein
  time.","q":{...}}}`; `recap` → a warm 1-sentence recap; and the original generate path still
  returns a full system (no regression). `verify_jwt` left ON.
  **v15 on 2026-12-31** via MCP: the brief also returns `asks`, four lines for the box at the top of Feed.
- `supabase functions deploy create-chat` — the chat that sets up a community or goal. Needs
  `ANTHROPIC_API_KEY`, uses `_shared/ai-guard.ts` and shares the `bright-api` daily limit. Not deployed →
  Create falls back to a ready-made starter. **Deployed v1 on 2026-12-29** via MCP (`verify_jwt` ON): the anon
  key gets 401.
- `supabase functions deploy wearables` — Fitbit/Whoop sync. Since #36 it also returns `<metric>-day` /
  `sleep-day` (the day a number is for), skips naps and typed-in entries, and never adds two devices together.
  **Deployed v19 on 2026-12-29** via MCP (`verify_jwt` ON).
- `supabase functions deploy parse-log` — reads what you type in "+" and in Coach into check-ins.
  **Deployed v6 on 2026-12-29** via MCP (`verify_jwt` ON). Each check-in in the request may carry
  `usual` (what you normally log), used when you name no amount; "did everything in X" gives one entry
  per check-in in X; a named community is the only one used. The old request shape still works.
- Each needs its LLM/provider secret set in Supabase project settings.

## Notes
- Storage buckets needed: **avatars** (profile pictures, public), an entry-photo bucket for
  post images, and **world-media** (world covers/icons, PRIVATE — created by world-media.sql)
  — confirm all exist with correct policies.
- When you add a new `.sql` file, append it here in dependency order with an unchecked box.
