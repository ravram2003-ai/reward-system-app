# CLAUDE.md — house rules for working on Pointwell

Read this before making changes. These are standing rules so prompts don't have to
repeat them and the app stays consistent.

## What this project is
- **Pointwell** — a static **HTML / CSS / JS** app. No framework, no build step.
- App source lives in `outputs/` (`index.html`, `app.js`, `styles.css`, plus helpers).
- Local tests/scripts live in `work/`. Backend is **Supabase** (Postgres + RLS + edge
  functions in `supabase/functions/`). SQL migrations live in `supabase/*.sql`.

## Engineering rules (apply to every change)
1. **Reuse existing code.** Don't rebuild views or flows or duplicate logic. Find the
   existing function/component and reuse it. Match the existing style (IIFE module,
   `render*` functions, template strings, `escapeHtml` on all user content).
2. **Always-dark theme.** Reuse existing CSS classes. Any hardcoded light color needs a
   dark-mode override (see the dark block in `styles.css`). Verify contrast on a
   near-black surface. The app is always dark — never assume a light background.
3. **Security lives in the database.** Every visibility/permission rule is enforced in
   Supabase **RLS / SECURITY DEFINER**, never only in the client. The anon key must not
   be able to read private data. Don't gate sensitive data in JS alone.
4. **SQL is additive.** New database objects go in a **new** `supabase/*.sql` file that
   is **idempotent** (safe to re-run) and **never modifies existing .sql**. After adding
   one, update `supabase/MIGRATIONS.md`, and remind the user it must be run in the
   Supabase SQL editor (and any storage bucket created) — code that references a
   not-yet-run migration will load but every action fails.
5. **Bump the cache-bust tag.** When changing `app.js` / `index.html` / `styles.css`,
   bump the version/cache tag on the script/style includes so the new files actually
   load for users.
6. **Mobile matters.** Test at ~390px width. Avoid viewport overflow (use `max-width`,
   `calc(100vw - …)`, safe-area insets). Several past bugs were mobile overflow.
7. **Keep diffs focused.** One feature/fix per branch. Remove dead code and leftover
   references. Don't auto-commit or push unless asked. Work on a branch.
8. **Always verify.** Run `npm test` and `node --check outputs/app.js`; fix all errors.
   `npm test` only checks syntax + a few units, so also sanity-check the actual flow.
9. **Always end with a local link + smoke test.** After every change, start the local
   preview (`npm start`, which runs `node work/serve-app.cjs`) and give me the clickable
   local URL it prints (e.g. `http://localhost:<port>`). Then run the smoke test in
   `TESTING.md` — plus the specific flow you just changed — and report what you checked
   and pass/fail. Never finish a task without (a) the local link and (b) smoke-test
   results. If the server is already running, just re-share the link.

## Product decisions (keep consistent with these — don't reintroduce removed things)
- **Words people see:** *community* (you + others), *goal* (just you), *check-in* (one thing you do and count),
  *username*. Never show "world", "system", "rule", "handle" or "Build" in the UI. The code keeps its
  old names (`world`, `system`, `rule`), so don't rename those.
- **Navigation:** bottom tabs = **Today · Feed · (+) · Communities · Profile** (your picture). Header = **Search ·
  Friends · Alerts (bell) · Chats**, each badge its own live count, on every screen. Communities and
  Friends are always two separate pages: places and people. There is no Worlds or Build tab. On desktop
  the same tabs sit in the left column and nothing else does (no sidebar widgets). Profile and Friends swapped places on purpose; don't swap them back.
- **Search** finds people, communities to join, your own communities and goals, and your check-ins (with Log).
- **Page tops are short.** What you came for shows on the first screen: photos on a profile, your check-ins on a community's page, the first thing to do on
  Today. A title and its buttons share one line (Communities, Friends, Chats with **New**, a community's name with Invite / Settings / About). No full-width
  button, tip or count card between the title and the content, and nothing said at the top that's said again right under it.
- **Communities tab:** where your communities and goals live, and the only place they're listed. A switch, **Communities / Goals** (never "Just me"),
  and under it each one as its own little world: its color (or its picture, and then no badge) in a band at the
  top with your ring for today, and every word below it on a plain dark surface, never on the
  picture. Under the name each world shows one thing you pick in Edit (`WORLD_SHOWS`): your place this week,
  how far to the next person, and who checked in last today, a friend before anyone newer (the default;
  `worldLatest`), leaders this week (top three and always you), who's in, your check-ins, or your week. A
  goal, or a community with nobody else yet, shows your week or your check-ins. Tap = its page. One
  hidden from Today is still here. **+ New** sits at the top beside Edit. Others are found under your tiles: "Open to join" with **Find more**
  ("Find a community" when there's nothing to suggest). The small **crossed swords** before Edit open Compete.
- **Arranging the worlds:** Edit there makes the tiles themselves move (`onWorldPick`). Drag one onto another
  and it takes that place; a mouse picks up at once, a finger holds for a moment so a swipe still scrolls, and
  arrow keys work too. A tap opens that one's settings. No list and no handles on this page.
- **Today = a summary, nothing to manage.** Three things (`renderWorldGrid`): **the brief**, **Up next**, **Your week**. It covers your
  communities and goals together. No Edit, no "+ New", no list of cards and no switch there: logging lives in "+" and on a
  community's or goal's page, arranging lives on Communities. Don't add another way to add things to Today.
- **Today is one page, not a stack of boxes.** The greeting, the brief and the race sit on the landscape; under them one dark sheet, edge to edge (`.td-sheet`),
  holds Who's in today, Up next and Your week with a hairline between two. Everything starts on the same left line. No card inside it. On a wide screen
  the sheet has two columns, Up next on the right. The empty page ("What are you working on?") keeps its big landscape.
- **The brief is words, the numbers are apart.** The title says good morning. The brief opens with something short and warm
  about your day ("Keep the momentum up.", "Good start.", "That's everything. Nice work."; `briefYou`, never praise for something
  you haven't done), then one plain line: yesterday until you log something, then what's done, and your days in a row. A counter short of
  its goal is "6,200 steps so far", never "done". Then **the race** (`raceHtml`): whoever is closest to you
  this week in points, on one line: your face and points, one bar shared between you (yours is the mint part), theirs. Tap for that community's Standings; nothing when nobody is close. Then **Who's in today** (`newsHtml`): up to three
  updates, two short lines each (name and when, then what they did, or that they're well ahead of their own last week), each with one tap to cheer and one to message. No rings on
  people there (nobody could tell what they meant), never a points sum, and don't call it "Your people". The app always
  writes it from what's really logged. AI may word your own line better (`wordBrief`: once an hour, five a day, nothing about other people is
  sent) and its words only show while they're still true. There is no separate recap card in Coach.
- **Up next** (`nextUp`, `sayWhy`): "Don't forget **Steps** and 2 more", then three check-ins, picked by what you do most and at this time of day, each
  once however many communities count it, and each with its true reason: a group streak that needs you, days in a row, "Puts you ahead of Priya", who has
  done it already, "Last time was in July". One tap logs it in every place it counts (Undo takes all of it back). **What you finish leaves the list and the
  next thing you still have to do takes its place**; the others stay where they are. "2 done ›" opens today in Your week. Your habits come first, then what
  you've done before, then one thing that's **New for you** (`tryNext`), with a reason. When your habits are done (and at least three things) it says "Your list is
  done", offers **Post your day** (then "Your day is posted") and keeps one bonus under it. It is **always three**: **Swap one for something else** at the bottom trades the least pressing
  (`swapNext`: something new first, then what you do least; never what you've started or what a group or a place is waiting on, unless that's all there is) for the best one not shown, in the same
  spot, with Undo. What you swapped out isn't something you still have to do, and a finished list stays finished. When three show but fewer finish your list, the line names those ("The rest is extra"). The app picks
  (instant, always true); AI may only word the line over the list.
- **"New for you" is never something you've done**, ever, anywhere or under another name (`everLogged`, `aboutWords`, `sameThing`): "Pages read" isn't offered to
  someone who logs "Reading", and a thing done today isn't offered again as its twin.
- **Certain days:** a check-in can be for some days of the week only (`rule.days`, "Which days?" in its editor, `isDueOn`). On the others it isn't in Up next,
  your ring or Coach's reminders, breaks no streak and never counts against your week. You can still log it.
- **Your week** (`weekCardHtml`, `openWeek`): the percent, a bar a day, against last week, then what's **Strongest** and what's **Slipping** or
  **Picking up** (seven days against the seven before; a day still open never counts against you). Tap it for the same Trends as a goal's
  page, over everything you do, and it says so under the title ("Your communities and goals together"). A check-in that counts in two places is one. Nothing is posted from there. A
  community's page has the same week as one slim row (`statsStripHtml`) with your place and streak; a zero is left out.
- **A check-in is a slim row** wherever you log it (Today, a community's or goal's page): its picture with today's progress drawn around it,
  and **one control on the right that logs it**: a round tick for done / not done (tap again to take it back), a "+ amount" pill for amounts.
  A toast with **Post** and **Undo** follows, and stays about 8 seconds after a big moment (you moved up, your list or a community is done,
  everyone is in);
  tapping the name opens the log sheet (other amounts, "Not today", today's entries). Logging never posts by itself: **Post** opens the post page with it already on. A timer check-in has Start there instead (then its running clock), a watch-or-band one Connect or a watch.
  Counters keep a + after the goal is met. A page shows four rows, then "Show all" (more than eight get a "Find a check-in" box).
- **A check-in's picture** (`checkinTile`): a white icon on its own rich color with a soft glow, found from its name; a letter only when nothing
  fits. Whoever sets it up can pick an emoji instead (`rule.icon`, "Picture" in the check-in's editor), and everyone sees that one.
  The tiles on "+" wear the same color (`data-k`). Don't go back to flat, dim icons.
- **Hidden from Today is never a dead end:** when nothing you count on Today has check-ins but hidden ones do, a row says so and
  brings them back in one tap.
- **Check-ins come in the order you do them most** (`arrangeCheckins`, `habitDays`) on a community's page.
  Drag one in Edit and that order is yours; "Put what I do most first" goes back. Today's logging never moves them.
- **What you finish sinks to the bottom** (`sinkDone`) of its list. A counter is finished at its goal. Nothing moves under your finger:
  places hold while you're tapping, then everything glides at once. It is only how today is drawn; your own order isn't changed.
- **Edit is about one community or goal** (`openCustomize(key)`): from Communities → Edit → tap one, or the sliders on its page. Whether it
  counts on Today, what its tile shows, its check-ins (order, and which you see), Invite, Settings / About / Edit check-ins, and Picture.
  No ⋯ menus on cards. The arrangement is yours alone and lives in `profiles.world_layout`. A hidden check-in leaves your count, your
  ring, Up next and Coach's reminders, but stays loggable from "+" and still scores.
- **Every community and goal has a face** (`worldFaceHtml`): its picture, small, or a colored badge with an icon or
  initials from its name. Squares are places, circles are people. Use it wherever one is listed.
- **One picture per place** (`pictureOf`, `worldPicture`): it's the top of its page, its tile and its small face everywhere. There is no second, smaller
  picture to set, and no badge next to the picture on its own page or tile. The owner changes it with the camera on its page ("Add a picture" while there's none), in Edit or in
  its settings: one sheet (`openWorldBgPicker`) with a photo or a color. Without one it has its planet.
- **One post page** (`openPostComposer`) for everything you post. Don't bring back a second screen or sheet. Ways in: "+", **Post** on the toast,
  **Post your day**, the box on Feed (New post on your profile), and a community's message box. Each opens it with the right things on;
  Back and ✕ return you to where you were.
- **Post your day** (`postDay`) shows when you finish Up next or a community's check-ins. Today's check-ins are on it (✕ takes one off, Add progress
  puts it back). For one community its progress card is on top (`dayCard`, a snapshot kept on the feed post). The communities start on, friends off.
  In a community the words and photo go **on your day** in its Activity (`addToMyDay`), never as a second item beside it. Whoever has it already
  isn't offered again: the button stays to add the other side, with your words filled in, and is gone when both have it (`dayIsOut`).
- **When only part of a post goes through** (`sendPost`), the message says who it didn't reach and **Try again** sends only that part. If nothing
  went out, the page stays with your words on it.
- **Group streak** (the flame on a community card) = days in a row with at least two people in, so
  nobody carries it alone. Confetti plays when you finish your Up next list or a community, or everyone is in, never otherwise.
- **The order of your communities is yours.** Only you change it, in Edit on Communities.
- **A community's page** reads top to bottom: one line with what the others just did there (`communityNewsHtml`: "Maya logged Focus time, 75 min · 5m ago", a
  few words they wrote, a photo, or who has a timer running; today and yesterday, six at most, everybody once before anybody twice, never you and nobody you
  blocked). It moves on every few seconds, waits while you're on it, stays put under reduced motion, and a tap opens Activity. Then who's in today and your numbers, your check-ins (always there, whichever tab is open),
  then the tabs **Standings · Activity · Compete · Members**, which stay in view as you scroll. Standings is only the ranking:
  Points or one measure (steps, sleep…), and Today / This week / Month / All time, with Cheer or Nudge and **Message** beside everyone but you. Live matches are in Compete and Trends open
  from your numbers, so don't put either back in Standings. Activity = every member's logs merged per person per day + messages / photos / notes, with
  likes and comments. Members only (RLS). Logging never creates a post; the day "anchor" post is
  created on demand (ensure_activity_post). Its members also see its posts in their Feed (see Feed). Members
  has Add friend. A personal goal opens the same page without the social tabs.
- **Compete** = one board (`competeBoardHtml`), shown as each community's tab and on its own page behind
  the swords on the Communities page, where it covers all of them: what's waiting for an answer, what's live, start one, past.
  Three kinds, always called **Tournament** (3 or more people: win your match to go through), **Teams** (4 or
  more) and **One on one**; never "contest" or "battle". Everyone in the community sees what's on, playing or
  not, and any member can start one. The number on the tab is what you're in or have to answer.
  They run in whole days, so the clock and the counted days always match. One scorer (`contestScore`): points,
  or a check-in's real amount. Winners show in the next round at once for everyone; a tie sends through whoever
  was drawn first. Calling one off asks twice. Before you say yes to a one on one, and on its page and a Teams page after,
  the terms are spelled out (`matchTermsHtml`): what wins, which days count, what the loser does. Under them, **OK** (closes) and
  **Log**, which opens the log sheet at the check-in the match is about. A one on one you asked for can be
  cancelled until they answer (`cancel-challenge.sql`), with Undo. A standalone bracket or duel never gets its own colors or emojis.
- **Trends** (`renderTrends`, on a goal's page, and in a sheet from a community's numbers): one chart and one set of numbers, always
  about the same thing (`trendView`). **Week** (a bar a day), **4 weeks** (a square a day, brighter = more done) or **8 weeks** (a bar a
  week). Tap a day or a week, or slide along the bars, and the big number, the three facts and the list under it become that one's; the
  rest dims. Tap it again (or its ✕) to go back; the arrows go to the one before or after. With nothing tapped, the list has a row per
  check-in, one line each, the ones you do most first: three, then "Show all 12" (`TODAY_ROWS`). A day you tap shows what you did and folds the rest
  ("Show 5 not done"). Tapping a check-in makes everything about just that one, in its own unit, with its goal as a line, and says where it counts. A community starts with
  you, lets you look at one person, and ends with Everyone: how many were in each day, tap for who. Today can lift a week, never
  drag it down. The percent gives part credit for a counter on its way, so a count beside it says "logged", not "done". Never "0 of 0
  days", never a comparison with nothing. Bars on tracks and squares, one color, no line charts.
- **The look: calm, deep, one light.** Everything is a surface, not an outline: near-black page (`--ground`), cards a step up (`--card`), anything
  you can press a step above that (`--lift`), with a hair of light on the top edge (`--edge`). Don't draw boxes with borders. **Mint means done, progress, a small link,
  or the one main button on a screen**, never decoration; other people's bars are grey, so yours is the one you see. A chip you've picked is light with dark words;
  a bigger choice gets a soft mint ground. One button shape (a pill), one switch, one page title size (2rem), cards 24px round, what's inside them 16px.
  Sheets, Coach, Alerts, the message at the bottom and the timer's bar are the same dark glass. Use the tokens at the top of the current look in `styles.css`, never a new color.
- **Places have light.** Today opens on the landscape, lit for the hour (`data-sky`). A community's or goal's page opens on its own planet, in its own
  color, or its picture (`.world-banner`), and a profile on its cover, all running up behind a clear header that turns to glass once you scroll (`is-scrolled`). The other
  pages stay plain, so these stay special. Words never sit on a busy part of a picture.
- **A sheet's title stays put** beside its ✕ while the rest scrolls under it (`.wts-head`). Nothing ever slides behind the ✕.
- **Every icon answers a tap** with one small move of its own, like the crossed swords: the bell swings, + turns, the sun rises
  (`playIcon`; a new icon needs a `data-ic` name, and `svgIcon` adds it).
- **Motion** is short and the same everywhere: a screen rises in, the switch's pill slides, rings move on from where they
  were, sheets slide away (`comeIn`, `leave`, `moveFills`). All of it is off under reduced motion.
- **One Create page for goals and communities** (`renderCreateHome` → `renderDraftEditor`): who's in
  (Only me / Friends / Anyone) → say what you want or start blank → check it over. Editing uses the
  same page. The full scoring editor (bonus levels, penalties, totals) is behind "Advanced scoring".
- **Say it, and it's built** (`renderCreateChat`, edge function `create-chat`): you say what you want in your own
  words and it sets up the check-ins at once, then asks the two or three questions whose answers would change
  them, one at a time, with answers to tap ("You pick" skips). Two rounds of questions at most, always a way
  past them, and you always end on the same check page. Nothing is made until you press Create.
  When AI can't help you get a starter to change by hand, and the page says so, why, and offers **Try again** (`starterNoteHtml`).
  Never pass a starter off as AI's work.
- **A check-in can ask for proof** (`checkinProof`): **Tap it in** (you log it), **Timer** (only time between Start
  and Stop in the app counts) or **Watch or band** (only a tracker's number counts, unless "People can type it
  in too" is on). The database holds everyone to it (`checked-checkins.sql`), so never add a way to type one in.
- **The timer:** one at a time, kept by the server for communities, running on with the app closed. Its bar sits
  over the tabs on every screen. People in the community see who is at it right now. A very long one asks
  before it counts; you can always count less, never more.
- **Friends = its own page (in the header), never mixed with Communities.** Requests, who has checked in today (the count is in that title, "4 of 6"), who hasn't, people you may know.
  Each row says in words what they did today or when they last logged.
  One tap to **Cheer** (checked in) or **Nudge** (not yet), one to message. Friends can nudge each other once a day
  unless you switch "Friends can nudge me" off; anyone else needs "Community members can nudge me" on and you
  behind (`can_nudge`). Nudge only shows on people it works for (`people_i_can_nudge`).
- **Message** (`messageButton`, `messagePerson`) is the same small button wherever people are listed: Friends, Members, Standings, Who's in today. Friends and public
  accounts take messages (the database decides). For someone private who isn't a friend it says so before you've written anything, and offers **Add friend**.
- **Someone's profile** leads with streak and "You and <name> today" (both people's progress in each
  shared community) before photos.
- **Browser history is real:** one entry per screen change, so hardware Back steps back in-app.
- **A community = a shared reward system + members.** Inviting people turns a personal
  system into a community. The Create page makes and edits both.
- **Two ways to connect.** **Add friend** is the main button everywhere (mutual; the other person
  accepts; you can cheer, nudge and see each other's day). **Follow** is the lighter, one-way option
  on public profiles (you see their posts). Private profiles are **fully locked** (name, avatar and
  "Add friend" only) until the owner accepts. Follower/following counts may show on both.
- **The top of a profile is small:** a strip of the cover, then the picture with the name, username and streak beside it, a line about them, and the counts on one
  line ("14 followers  5 following  3 communities"). No box of big numbers. **Posts** there are the words, the photo, then when and what came of it: no name or
  picture again, it's their page. A person's picture is always a circle, on a private profile too.
- **Own profile** (the last tab) shows what others see, plus two small buttons beside your picture: **Edit profile** (photo, name, username, bio, cover, what
  shows under "Working on") and a gear for the separate **Settings** page (privacy, nudges, devices, sign out). Your photo and cover are only changed in
  Edit profile, so no cameras on the profile itself. Follow/Message are hidden on it.
- **"Working on" on a profile** is one line with "See all". You pick what it shows. Until you do: your
  communities, no goals. A private community is only ever shown to its members, and a goal shows its name
  only (`profile_showcase()` decides, not the app).
- **Feed** has two tabs, **For you** and **Discover**. A post needs words or a photo, so a bare log never gets there.
  **For you** = posts from friends and people you follow, and from your communities (`communityFeedItems`): posts, and days someone posted
  with words or a photo. Never plain check-ins, never plain notes from the message box (a note with "Attach today's logs" on is posting your day,
  so it shows). In a community of more than 20 people (`BIG_COMMUNITY`), only friends and people you follow. Nothing from anyone you
  blocked or a community you left. Discover = public shared posts from accounts you don't follow (ranking unchanged). (Onboarding
  suggestions fall back to popular when nothing matches; Discover stays strict.)
- **The box at the top of Feed asks something worth answering** (`renderFeedAsk`, `feedAsks`), about what you've really done: your best in a month, a
  first, one you came back to, how far you are ("Lifting, 40 min. How did it go?", "Add today's progress to your feed?"). Another line each time you open
  Feed, never the same twice in a row. Tap it: the check-ins it's about are already on the post and its question is what the empty box says; nothing is
  typed for you. What you've posted isn't asked about again. The app writes the lines; AI words better ones in the same call as the brief (`asks`),
  shown only while they're still true. Nothing medical is ever named, and AI is told nothing about anybody else.
- **A post is like telling someone, not a form** (`renderFeedPost`): who, what they said, the photo, what they did, then the heart. It sits on the page itself with a
  hairline between two: no box, no colored bar, no name said twice. A few words on their own are said bigger. What they did is a small pill each (`feedDidHtml`),
  four, then "3 more"; for a day in a community, one ring and "All 3 done" first. No rows of green ticks there, and no points.
- **Nothing shows twice in For you.** The same post in several of your communities is one card that names them. Posted to a community and to friends:
  if you can see both, only the friends one shows. A community post says where it's from, "in Dawn Patrol · 24m ago"; the name opens
  it, and the person is a separate button (`feedHeadHtml`, never a button inside a button). Its likes and comments are the same ones as in Activity.
- **A community-only post stays with its members.** Never in Discover, never on your profile for anyone outside it (`can_view_post` decides).
- **Bell vs Chats:** the bell is for social activity ABOUT you (likes, comments, friend
  requests/accepts, kudos). **Direct messages go to Chats only — never the bell.**
- **"+" = say it, snap it or choose it.** One box ("I ran 5 km this morning"): it finds check-ins as you type ("car" finds Cardio), AI reads a sentence
  when you ask, and **Scan with AI** reads a photo. Under it **Choose a check-in** opens every one, each once, saying where it counts; from a
  community's page its own come first. Then **Make it a post** (optional): words and a photo. **No suggestions here**: what's left to do is on Today
  ("Don't forget…"). No Edit, and no communities or goals listed. What you pick shows with its amount and an ✕. The main button appears once there is
  something to do and always says what will happen ("Log Workout", "Post to Dawn Patrol", "Post to friends").
  If what you typed fits several check-ins, all are added and you remove the ones you don't want. The old Add Entry page is gone.
- **Anything you log can become a post:** Post on the toast (your whole day there when it was the last one), Post your day when you're done, or tell Coach.
- **Coach logs only where you say.** Its card has one row per check-in and a chip per place that counts it (all on;
  tap one off, or say "just <name>" / "everywhere"). It uses the ones left on, nothing else. There is no "log everywhere" switch, and
  every card has Cancel and **one main button**: "Log it", or "Log and post" when you asked for a post. Don't bring back a second one.
- **Coach can post when you ask, and never by itself** (`coachPost`). It works out what goes on the post and who you named, and opens the post page
  filled in; you press the button there. "Post that" is the last thing logged in the chat, and what's logged already is never logged again. Your words go in the box exactly as you
  said them; Coach never makes any up. Not logged yet: it offers that first. A community where the check-in doesn't count: it says so and doesn't offer it. A timer or watch
  check-in can be posted once it has counted, never typed in. When it isn't clear, one short question with answers to tap (`coachAsk`).
- **"Want to post it?"** (`coachLogged`) comes after a log in Coach, once a day (`state.coachPostAsked`) and after a big moment (`bigMoment`, the same ones the tick celebrates), never
  with its reminders off. One button per community it counted in, then My friends / Anyone, then Not now; tapping one opens the post page with only that on. The rest of the time
  "Logged…" has a small **Post**.
- **What you ask for is read in the app first** (`readPostAsk` in `insight.js`, with its phrases in `work/insight-tests.cjs`), so "post my day" works with no AI. The AI (`coach-chat`, intent `post`)
  only gets what that can't read, and its `words` and `log` count only if you really wrote them (`coachPostRead`).
- **Coach says where you stand** (`coachRace`): "You're 1 point behind Priya in Dawn Patrol this week. Miles run puts you ahead.", with a button to log it. Once a day
  per person, and off with its other reminders.
- **Who sees a post:** you pick people, not places. Each community it counts in ("Only its 6 members"), then **My friends** ("Shows in
  their Feed"), which says **Anyone** on a public account, because that's the truth (`feedRow`). It's on your profile too. The button, the ticks
  and the message box say the same: "Post to Dawn Patrol", "Post to friends", "Post to everyone" (`feedWho`), never "Post to feed". With a check-in,
  the only communities offered are the ones it counts in, and they start on; friends start off. If you told Coach who, only they start on. Never offer unrelated communities. Words with
  no check-in: you pick. From the Feed's box: friends, with what it asked about already on, and **Add progress** puts something else you did on the post: what you logged
  today, or something new, which is logged when you post. Coach opens this same page. Photos and words live on the post, never on the check-in: a public community's
  check-ins can be read on profiles.
- **What counts as a post:** Logs live in each community's Activity. A post is a deliberate share with words and/or a photo. Posting
  to a community and to friends makes two linked posts (`shared_from`), each with its own thread (Activity
  comments never leak). Activity has no post button of its own, only a "Posted to friends ✓" tick on yours.
  On a profile, Photos = pictures, Posts = everything posted there, words included.
- **Onboarding (5 steps, shown once via `profiles.onboarding_completed`):** Welcome → Your profile (photo, name, username, a line about you, who sees your posts) →
  What do you want to work on? (tiles, or your own) → **Your first goal** → **Do it with others**, then Today.
  The first goal is a short talk about **one** of the things you picked, never all of them at once (`startSetupTalk`): which one first, one question about it (`ONBOARDING_ASKS`),
  then AI's own questions (two at most, "Skip the questions" is always there), and then the goal. You can change it in your own words, start over, or say **Not now**. It's the same talk as Create
  (`chatLogHtml`, `chatSayHtml`, `onChatClick`), so don't build a second one. Nothing is made until **Start with this goal**. Yes or no, the last step offers public communities to join, the ones about your goal first.
  Never ask how far along you are or what keeps you on track: with several things picked there's no one answer.
  **Back** is at the top of every step after the first, the phone's own Back does the same, and nothing you typed, picked or were asked is lost.
  If AI can't help, it says it's a starter and offers Try again.
  **The old "Build my own / Join a community"
  fork is removed — do not bring it back.** To re-test, reset `onboarding_completed`.
- **Errors in plain words.** People read what didn't happen and what to do, never the database's own text;
  that goes to the console (`communityDbError`, and a last check in `showToast`).
- **A page that only half loads** (a file never arrived) loads itself once more, then says nothing will save and offers Reload
  (`halfLoaded`). It must never look fine and quietly save nothing.
- **Removed on purpose:** default daily target (targets are per check-in), dashboard modules and charts,
  sidebar widgets, tile sizes.

## Ideas / backlog
Future ideas (not yet built) are tracked in `IDEAS.md` (e.g. subcommunities). Add new
ones there.
