# TESTING.md — 2-minute smoke test

Run this after every merge / before promoting to the live site. `npm test` only checks
syntax + a few units, so these manual checks catch the UI/runtime bugs that slip through.
Do it once at desktop width and once at ~390px (phone).

## Setup
- [ ] `npm test` passes and `node --check outputs/app.js` is clean.
- [ ] Migrations in `supabase/MIGRATIONS.md` are all applied to the env you're testing.

## Onboarding (reset `profiles.onboarding_completed = false` to re-trigger)
- [ ] New account sees 5 steps: Welcome → Your profile → What do you want to work on? → Your first goal → Do it with others (NOT the old "Build my own / Join a community" fork). Nothing asks how far along you are or what keeps you on track.
- [ ] Your profile takes a photo, name, username and "About you", and all of it is on your profile afterwards.
- [ ] Back (at the top, and the phone's own) goes one step back from every step but the first, and what you typed, picked and answered is still there.
- [ ] Pick Running and Reading: it asks which one first, then one question about that one, then AI's own. Tap or type an answer. The goal is about that one, with your numbers. Pick just one thing: it goes straight to the question. Pick nothing: it asks what you'd like to do more of.
- [ ] "Skip the questions" makes the goal right away. "Tell me what to change" changes it. "Start over" starts the talk again, even while it's thinking, and the old answer never turns up.
- [ ] With AI down: "AI didn't set this one up" and why, a starter, and Try again, which goes back to AI's questions.
- [ ] "Start with this goal" or "Not now" both lead to communities to join, the ones about your goal first. Join says Joined. Back from there shows your goal as already yours and doesn't make it twice.
- [ ] After Go to Today, Back doesn't bring setup up again.
- [ ] Skip works at every step; finishing lands on Today and only shows once.

## Getting around
- [ ] Bottom tabs: Today, Feed, +, Communities, Profile (your picture). Header on every screen: Search, Friends, Alerts, Chats, each with its own count. Friends is lit in the header while you're there.
- [ ] Your profile: the name, buttons, numbers and "Working on" share one left edge at phone, tablet and desktop width.

## Core daily loop
- [ ] Today has three parts and nothing to manage: the brief, Up next, Your week. No Edit, no "+ New", no switch.
- [ ] The brief: a short warm headline, then one plain line: yesterday until you log something, then what's done and what's next; "That's everything" (or similar) only when it is. A counter short of its goal says "so far". No numbers badge in it.
- [ ] The brief shows who you're closest to this week in points (one bar shared between your face and theirs; tap opens that community's Standings) and up to three updates of two short lines: who and when, then what they did, with a cheer and a message button (opens the chat; Back returns to Today). No rings on people. With you in and nobody else it says so.
- [ ] Up next: "Don't forget …" names one you haven't started, then three check-ins with a true reason each (days in a row, who did it, puts you ahead of someone, a group streak, "Last time was in July"). One tap logs it everywhere it counts and Undo takes all of it back. A finished one gets its tick, leaves, and the next thing you still have to do takes its place; the other two don't move. When your habits are done: "Your list is done", Post your day, and one bonus below.
- [ ] Up next is never more than three. "Swap one for something else" trades the least pressing one for the best one not shown, in the same place, says which for which, and Undo puts it back. Keep going: always three, none twice, nothing already done, and it comes round again. After the list is done, "Something else" changes the bonus and the list stays done.
- [ ] When three show but two finish your list, the line names those two and says the rest is extra.
- [ ] "New for you" is never something you've done: log "Reading", and a "Pages read" elsewhere isn't suggested; one you last did months ago says when, not "New for you".
- [ ] Edit a check-in → Which days? → pick some: on other days it isn't in Up next, breaks no streak and doesn't lower your week, and it can still be logged. It survives a reload.
- [ ] After a log, the toast has Post and Undo. Post opens the post page with that check-in on and its community chosen; nothing posts until you press the button.
- [ ] Your week: percent, bars, against last week, Strongest and Slipping / Picking up. Tap opens the trends, with no post button in them; Back, Escape and ✕ close it. Logging one thing never lowers another's "of the last 7 days".
- [ ] Turn "Count it on Today" off for everything: a row says how many check-ins are hidden, and one tap brings them back (Undo works).
- [ ] On a community's page, check-ins start with what you do most. Drag one in Edit and it stays where you put it; "Put what I do most first" undoes that.
- [ ] Check-in icons have their own color and glow. Edit a check-in → Picture: an emoji you pick shows on Today, "+", its page and for the other members, and survives a reload; the first choice goes back to automatic.
- [ ] Tap the bottom tabs, bell, chat, search and Edit: each icon makes its own small move, and none do with reduced motion on.
- [ ] A community that's only you never says "1 of 1 in" or "#1".
- [ ] Finish a check-in: it stays put while you tap, then slides below the unfinished ones. Undo brings it back.
- [ ] A brand-new account (no communities, no goals) sees "What are you working on?", not an empty box.
- [ ] Tapping a check-in's button logs it; Undo reverts it. Finishing Up next or a community plays confetti once.
- [ ] "+": type part of a name → it shows at once, Enter picks it; type "ran 5 km" → the right check-in with 5. Scan with AI takes a photo. Choose a check-in lists every one once, with where it counts; tapping one adds it with its amount, ✕ takes it off. From a community's page, its own come first.
- [ ] Tapping a check-in's name opens the log sheet; another amount, "Not today" and removing an entry all work.
- [ ] "+" → pick a check-in → "Log <check-in>" logs it.
- [ ] "+" with only words or a photo (no check-in) asks who sees it: nothing is chosen for you and nothing posts until you choose.
- [ ] A log updates the standings and shows in that community's Activity. On its own it never reaches anyone's Feed.
- [ ] A done / not done check-in has a round tick: tap fills it, tap again takes it back (toast: Removed …). An amount shows a bar and a "+ amount" button.
- [ ] "+" → pick a community check-in → type words: "Who sees it?" lists only that community (on), then My friends (off; "Anyone" on a public account); the button names who. A goal offers only friends, and says only you can see the note.
- [ ] Coach: say something that counts in several places → each is a chip, all on. Tap some off (or type "just <name>", "everywhere") → only the ones left on are logged; none on → can't log. ✕ takes a check-in out.
- [ ] Coach's cards (check-ins, a photo, a watch number) have Cancel and one main button, "Log it". There is no standing "Log & post".
- [ ] Coach: "I ran 5 km" → Log it → "Want to post it?" with the communities it counted in, My friends (Anyone if you're public) and Not now. Tap one → the post page with only that on. Log again the same day → no question unless it was a big moment (you moved up, your list or a community is done, everyone is in), just a small Post. Reload, or switch its reminders off → still no question.
- [ ] Coach: "I ran 5 km, post it" → the button says "Log and post"; it logs once, then the post page opens. Nothing is posted until you press the button there.
- [ ] Coach, once it's logged: "post that", "post my workout", "post my day" → the post page with it on, and nothing is logged again.
- [ ] Coach: "Post to Dawn Patrol: legs are gone" → only Dawn Patrol on, "legs are gone" in the box, nothing else added to your words. "Post it to my friends" → only friends on.
- [ ] Coach: name something you haven't logged → it offers to log it first. Name a community where it doesn't count → it says so and offers only where it does. Name a goal or a community you don't have → it says so.
- [ ] Coach: post a timer or watch check-in → fine once it has counted; before that it says so, with nothing to type in.
- [ ] Coach: "Did I post today?" is answered, not posted. "I ran 5 km, don't post it" → a plain Log it, and no question after.
- [ ] Send Coach a photo of a workout, change a number, say "post it" → your number is kept, and the photo is on the post.
- [ ] With AI unavailable, "post my day" and "post that" still work in Coach.
- [ ] Coach says who you're just behind or ahead of, once a day per person, and never with its reminders off.

## Edit and post your day
- [ ] Communities → Edit → tap one (or the sliders on its page): "Count it on Today", its check-ins (drag, tap the handle, arrow keys; a switch hides one). **It survives a reload.**
- [ ] In it, Invite, Settings (About if you don't run it; Edit check-ins for a goal) and Picture all work, and Back from there returns to where you were.
- [ ] A hidden check-in is gone from Today and the community page but can still be logged from "+".
- [ ] "+" has no Edit and no suggestions: the box, Choose a check-in, then Make it a post (optional).
- [ ] Every community and goal shows its picture or a colored badge on "+", Edit and "Who sees it?". There is one picture: set it from the camera on its page, Edit → Picture or Settings, and it's at the top of its page, on its tile and in its small face. No badge beside it on its page or tile. A color works too, and Remove brings its planet back. Someone who doesn't own it sees no camera.
- [ ] The name on a page is easy to read over a very bright picture.
- [ ] Finish a community's check-ins on its page → "Post your day" opens the post page: its progress card on top, today's check-ins from there, community on, friends off. Nothing posts without words or a photo. Back and ✕ return to the same spot on its page.
- [ ] Post it to the community only → "Posted here ✓" and "Post your day" is still there. Tap it: only friends are offered, on, with your words. Then both ticks, no button. One item in Activity (your day, with the words on it), one post for friends.
- [ ] The other way round (friends first, then the community) works the same.
- [ ] A check-in you took off isn't on the post for friends. Add progress puts it back.
- [ ] Finish Up next → "Post your day": every community today's check-ins count in is on, friends off. Check-ins that are on another of today's day posts there aren't sent again.
- [ ] Make one part fail (block `share_to_feed` in DevTools) and post to both → "Posted to Dawn Patrol. Posting to friends didn't work." with Try again, which sends only that part. Fail everything → you stay on the page with your words.
- [ ] The message after a log stays about 8 seconds when you moved up, finished your list or a community, or everyone is in. Post on it opens your day there when you just finished, else that one check-in.

## Timer, and watch or band
- [ ] A timer check-in shows Start. Start → the clock runs on the row and in the bar over the tabs, on every screen and after a reload. Stop → the minutes count, Undo takes them off. Under a minute counts nothing.
- [ ] Tap the bar: big clock, who else is at it, "I wasn't at it the whole time" counts less. After 3 hours Stop asks first. No connection → it keeps running.
- [ ] A friend in the same community sees "<name> is at it now". The minutes can't be typed anywhere ("+", the log sheet, Coach).
- [ ] A watch-or-band check-in shows Connect (opens Devices in Settings), then fills itself in after a sync; the others in the community see the number.

## Create and edit
- [ ] Say what you want with Friends chosen → it sets up check-ins and asks up to three questions, one at a time. Tap, type or "You pick". After the last one the check-ins change to fit. Check it over → Create.
- [ ] In the talk and on the check page, "make it easier" changes only that. Back from the check page returns to the talk. Leave halfway → Create shows the unfinished draft, and it opens at the same question.
- [ ] No AI (signed out, offline, or today's limit reached): a starter to change by hand. The page says "AI didn't set this one up", why, and **Try again** asks once more (keeping anything you changed).
- [ ] Block `signals.js` in the browser's network tools and open the app: it reloads once by itself, then says nothing will save, with **Reload**.
- [ ] A check-in you count → "How does it count?": Tap it in, Timer, or Watch or band.
- [ ] Communities → "+ New" → who's in → "Start blank" → name + one check-in → Create opens it.
- [ ] Editing a community changes its name, description and who can join, **and it survives a reload**.
- [ ] Advanced scoring opens from Edit check-ins and Back returns to the same page.

## Feed
- [ ] For you shows posts from you, friends, people you follow, and your communities; like + comment work inline. No bare logs, no plain notes from a community's message box. A note with "Attach today's logs" on does show.
- [ ] A community post says "in <community> · 24m ago". The name opens the community; the picture or name opens the person. With two communities it names both and is one card.
- [ ] Three accounts: A and B in the same small community, not friends; C is A's friend and not in it. (1) A posts to the community: B sees it in For you, C sees it nowhere (For you, Discover, A's profile). (2) A posts to friends, private account: C sees it, B doesn't. (3) A posts to both: B and C each see it once. Make A and B friends: B still sees it once.
- [ ] B comments and likes from the Feed → the same comment and like are in the community's Activity, and the other way round.
- [ ] A community of more than 20 people: a post from someone who isn't your friend (and you don't follow) stays out of For you but is in its Activity.
- [ ] Block someone, or leave a community → their or its posts are gone from For you.
- [ ] Deleting your community post from the Feed takes it out of Activity too (all of them when it went to several). Your logs and points stay.
- [ ] A community's Activity has no post button on your items. Your day there shows "Posted to friends ✓" once friends have it, and a tap opens that post. Older posts with a progress card still show it.
- [ ] For you includes posts from friends you don't follow, right after a fresh load.
- [ ] Discover tab loads with public shared posts (may be empty if none, that's expected). A community-only post never shows there.
- [ ] The box at the top opens the post page with friends already chosen; the button says "Post to friends" ("Post to everyone" on a public account). A post with only words shows under Posts on your profile.
- [ ] The box asks about your own day and says something else each time you open Feed. Log something, open Feed a few times → it names it or offers to add today's progress; tap it → that check-in is on the post and the question is in the empty box. Post it → it stops asking about it. It never names anything medical.
- [ ] Posts sit on the page (no boxes): name, words, photo, what they did as small pills, then the heart. A few words on their own are bigger. More than five check-ins → four and "3 more", which opens the rest. An older post with a progress card shows a ring and "All 3 done". Same in the pop-up from a profile or Alerts.
- [ ] An empty Feed: one line and two buttons with space between them, no dashed box.
- [ ] Add progress there: pick something from today or type something new → it shows on the post, and the new one is logged once.
- [ ] Tapping a post author opens their profile.

## Friends and profiles
- [ ] Friends: accept/decline a request, Cheer someone who's in, Nudge a friend who isn't (a second time that day says you already did), Message opens the chat. With their "Friends can nudge me" off there is no Nudge button.
- [ ] A public profile shows Add friend + Follow; a private one is locked with Add friend only.
- [ ] "You and <name> today" shows both people's progress; tapping a card opens the community.
- [ ] Your own profile has a small Edit (Edit profile on a wider screen) and a gear (Settings) beside your picture (Follow/Message hidden); Back returns. Followers, following and communities are on one line; the first two open their lists.
- [ ] Posts on a profile: words, photo, then when; no name or picture again. A tap opens the post.
- [ ] No cameras there: your photo and cover change in Edit profile.
- [ ] "Working on" is one line; See all opens it. Edit profile → Working on: switches choose what shows (goals start off); Cancel keeps the old choice. A private community never shows to someone who isn't in it.

## Search
- [ ] Finds people, communities, goals to copy, and your own communities and goals. An invite code finds its community.

## Communities
- [ ] Communities tab: a tile per community (also ones hidden from Today) with your place this week, how far you are from the next person, and who checked in last (a friend before someone newer; "now" while their timer runs); tap opens its page, Back returns here; + New at the top makes one; under the tiles, "Find more" beside "Open to join" opens search.
- [ ] A community's page starts with one line about what someone else did there and when. It moves on by itself through up to six, shows messages and photos too, never you or anyone you blocked, and a tap opens Activity. Someone with a timer on comes first. Leave for a minute and come back: what's new is first, and half a message you were typing is still there. A goal has no such line.
- [ ] Communities → Edit: drag one onto another and it takes that place (mouse: at once; phone: hold, then drag; a swipe still scrolls). It survives a reload. Tap one → its settings only. Done ends it.
- [ ] Edit → tap one → What it shows: each choice changes the tile. It starts on My rank. Leaders this week has the top three and always you, with the same points as its page's weekly standings.
- [ ] Communities → Goals: a tile per goal with your week; New goal makes one, and Back from its page returns here, not to Create.
- [ ] Open a community: who's in and your numbers, then your check-ins, then Standings · Activity · Compete · Members, which stay in view while you scroll. Your check-ins stay on every tab. Standings is only the ranking; its chips re-rank by one measure. Everyone but you has Cheer or Nudge and Message, and the numbers line up.
- [ ] Message from Standings: a friend or a public account opens the chat, and Back returns to Standings. Someone private who isn't a friend: it says so and offers Add friend.
- [ ] A community with more than eight check-ins: Show all → "Find a check-in" narrows the list, and logging from there works.
- [ ] Search finds your own check-ins too, and Log there opens the log sheet.
- [ ] Trends on a goal's page, and from Your week on Today or the numbers on a community: tap a day and the percent, the facts and the list are that day's (same count as the list under it); tap it again for the whole week. Slide along the bars; use the arrows; switch Week, 4 weeks, 8 weeks. Tap a check-in for just that one, then All check-ins. In a community, pick someone else, and tap a day under Everyone for who was in. A new goal says "Day one".
- [ ] The same sheet with many check-ins: it says what it covers under the title; the list is three rows and "Show all"; a tapped day lists what you did, then "Show 5 not done"; a tapped check-in says "Counts in…". Scroll it: the title and ✕ stay, and nothing shows through them. The same in the log sheet.
- [ ] A one on one you're asked for shows the terms before you accept; its page, and a Teams page, list **To win**, **Days** and **Loser** (left out when there's none), with **OK** and **Log** side by side. OK closes it. Log opens the log sheet at the check-in the match is about, and the score changes at once.
- [ ] Compete (the community's tab, and the crossed swords at the top of Communities; Back returns): start a tournament, look at your match, each round and the whole bracket; start teams (shuffle, I'll pick, captains pick); challenge one person and accept from the other account; call one off (asks twice).
- [ ] Ask someone for a one on one → Compete shows "Waiting for …" with **Cancel request**. It goes away for both of you, and Undo sends it again. If they answered first it says so. (Needs `cancel-challenge.sql`.)
- [ ] Activity shows logs per person per day + the message box; Settings has a working Leave (member) / Delete (owner).

## Notifications
- [ ] Bell shows likes/comments on your posts + friend requests — NOT direct messages.
- [ ] Direct messages appear only in Chats (with the unread badge).

## Mobile (~390px) — overflow has bitten us repeatedly
- [ ] No element runs off the left/right edge (also check ~320px).
- [ ] The notification dropdown stays within the viewport (text not cut off).
- [ ] Bottom nav + top-right cluster fit without overlap, and no tab's name is cut off (375, 360 and 320px too).

## The look
- [ ] Today is one page: the landscape behind the greeting, the brief and the race, then one dark sheet, edge to edge, with Who's in today, Up next and Your week. No boxes inside it, and everything starts on the same left line. On desktop the sheet has two columns.
- [ ] Tops are short: photos show on a profile's first screen, all four check-ins on a community's page, and the first thing to do on Today, without scrolling. Try 340, 390, 820 and a desktop window.
- [ ] A busy photo as your cover or a community's picture: the header's icons still read, and its bottom edge fades with no line.
- [ ] Today: the landscape is lit for the time of day at any width, never repeats, and every word on it reads easily. The header is clear at the top and turns to glass once you scroll.
- [ ] A community's page and a goal's page open on their own planet in their own color (or their picture), up behind the header; a profile opens on its cover. On desktop the sides fade out, with no hard edge.
- [ ] Mint only on what's done, on progress, on small links, and on the one main button. In a race or a ranking your bar is mint and the others are grey.
- [ ] Buttons, switches and chips look the same on every screen: pills; a picked chip is light with dark words. No outlined boxes.
- [ ] Sheets, Coach, Alerts, the message after you log and the timer's bar are the same dark glass, and you can read them over a bright photo.
- [ ] Edit profile on a phone: Cancel and Save sit where the tabs were, with no tab showing around them.
- [ ] With "Reduce motion" on, nothing slides, glows or bounces, and everything still works.

## Regressions to watch
- [ ] No feed card is leaking the Today markup.
- [ ] Keyboard: Tab shows a visible focus ring, Escape closes sheets and Alerts, N opens "+", / opens Search.
- [ ] Desktop (~1280px): the page never slides under the left column.
- [ ] Cache-bust tag was bumped so new app.js/styles.css actually load.
