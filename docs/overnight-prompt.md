# Overnight build: avatars and Colosseum Plus

Read CLAUDE.md and docs/product.md first. Then look at every picture in docs/mockups/ (open each png). They show what I want the app to look like when you're done. Match the layouts, colors, spacing and wording in them, except where this prompt says something different.

I'm asleep while you do this, so don't wait for me to approve anything. Work through it on your own using these rules:

**How to work tonight**
- Make a new branch called `plus-and-avatars` off main and do everything there. Never touch main.
- First write your plan to `docs/plus-plan.md`, then start building right away.
- Go phase by phase, in the order below. After each phase: run `npm test`, run the functions build, check it in the emulators at phone width (390px), then commit with a short message like "Phase 2: Plus ownership and free Plus call".
- Keep `docs/overnight-log.md` updated as you go: what's done, what you tested, anything that broke, and any decision you had to make for me. If you run out of context, a new session should be able to read that file and keep going.
- Don't deploy anything. Don't change any Firebase or Google Cloud settings. Emulators only.
- No real payments anywhere. No Stripe, no App Store, no ad networks, no new libraries.
- If you get stuck on something for a long time, write down what's wrong in the log, leave it, and move on to the next phase. A finished phase 1 to 5 is better than a half done everything.
- Keep the code style from CLAUDE.md: simple, studenty, short comments. Follow the wording rules too (see the note on "line" below).
- Keep CLAUDE.md and docs/product.md updated with the new rules when you finish each phase.

**Things to ignore in the mockups**
- Hidden picks aren't part of tonight. Don't build them.
- No ads in the app at all. No banner, no full screen ads, no "remove ads" text.
- The mockups say "THE LINE" for over/under. CLAUDE.md says never to use "line" in the UI, so call it "THE NUMBER" instead.
- Names in the mockups (Chad, Squid, Aron, Jake, Ben) are sample data. Don't hardcode them.

---

## Phase 1: Avatars for everyone (mockups 01, and the avatars in every other screen)

Profile pictures go away. Every user has a simple cartoon avatar instead, like GamePigeon avatars. It shows up everywhere a face shows up now: call cards, call pages, pick lists, the podium and standings, chat bubbles, the rank strip area, Record, the bell, the signed out call preview, everywhere. Stop showing Google profile photos anywhere.

**Drawing it**
- `docs/mockups/avatar-reference.py` is the Python I used to draw the mockup avatars as SVG. Port it to one React component, `Avatar`, that draws an inline SVG from an avatar object and a size. Keep the same shapes and colors so it looks like the mockups.
- The avatar object, saved on the user doc as `avatar`:
  - `skin`: fair, light, tan, brown, deep
  - `hair`: short, messy, buzz, curly, long, plus a `hairColor`
  - `eyes`: dot, happy, sly
  - `mouth`: smile, grin, smirk
  - `shirt` color and `bg` (background) color, from a small fixed palette
  - `items`: a list of gear ids
- Gear:
  - Free for everyone: headband, beanie
  - Plus only: backwards cap, shades, gold chain, gladiator helmet
  - Earned by rank: laurel (once you've reached Champion), gold ring around the avatar (once you've reached Legend). These can never be bought.
- Add a `peakRank` field on users that only goes up, so rank gear stays unlocked if they drop a rank later. Set it from their current rank for existing users.
- New users get a random free avatar when their account is made. Existing users get one too (a small one time script or a function, your call, log what you did).

**Avatar builder (mockup 01)**
- A new page, opened from an "Edit avatar" button on Record (mockup 15) and from account settings.
- Big preview at the top, tabs for Skin, Hair, Face, Gear, Colors, and a grid of options.
- Gear is split into FREE, PLUS and EARNED BY RANK sections. Locked Plus gear shows the PLUS tag and opens the Plus store (phase 2) when tapped. Locked rank gear shows the rank you need.
- Save it with a Cloud Function `saveAvatar` that checks on the server that every item is allowed (Plus items need `plusOwned`, rank items need `peakRank`). Block clients from writing `avatar` directly in the Firestore rules.

## Phase 2: Plus ownership, the store, and the free Plus call (mockups 02, 03, 16)

**Owning Plus**
- `plusOwned` on the user doc. Only Cloud Functions can set it (lock it in the rules).
- Plus store page (mockup 03): perks list, $4.99 once, the referral box, the free Plus call status, and a "Get Plus · $4.99" button.
- This is a prototype, so "Get Plus" calls a function `buyPlus` that just sets `plusOwned: true`. Show the small line under the button: "Prototype: no real payment. Tapping this turns Plus on for testing."
- Add a "Turn Plus off (testing)" option in account settings that calls `buyPlus` with off, so I can test both sides.
- Anywhere a Plus feature is locked, tapping it opens the store.

**Referrals**
- When a brand new user signs up through someone's invite link (arena or call link), save `referredBy` on the new user and add 1 to the inviter's `referralCount`. Only count each new user once, and only real new accounts.
- The store shows "Bring 5 friends, get Plus for $1.99" with the progress (3/5 and avatar circles like the mockup). At 5 or more, the button says "Get Plus · $1.99" instead.

**The free Plus call**
- Every user gets one free Plus call: one over/under or multiple choice call they can post without owning Plus. Track it with `freePlusCall` on the user: `unused`, or the call id it was used on.
- Home shows the "You have 1 free Plus call" card for free users who haven't used it (mockup 02). "Try it" opens Make a call with Over/under picked.
- On Make a call, when a free user picks Over/under or Multiple, show "Using your 1 free Plus call. If the call doesn't count, you get it back." (mockup 06). If they already used it, picking those types opens the store.
- If that call is voided for any reason except the creator missing the settle window, give the free Plus call back and send a bell notification: "Your free Plus call is back" (mockup 16). Do this on the server where calls get voided.
- Plus owners never use up the free call.

## Phase 3: Over/under calls (mockups 06, 08)

- New call type `overUnder`. The creator writes what's being counted ("Flags Squid pulls in Thursday's flag football game") and sets a number with − and + buttons. The number always ends in .5 so there are no ties.
- Under the hood it works exactly like yes/no: OVER is YES and UNDER is NO. Same pot, same multipliers, same Glory, same settling, same disputes. Save `kind: "overUnder"` and the number on the call, and show OVER / UNDER with "5 or more" / "4 or fewer" everywhere YES / NO shows for these calls (cards, call page, pie legend, chat cards, Record rows, Arena history, settle buttons, result screen).
- Settle buttons for these say "It went over" / "It went under".
- Needs Plus or the free Plus call. Check that on the server when the call is created, not just in the UI.
- Add tests in the game tests for anything new in `src/lib`.

## Phase 4: Multiple choice calls (mockups 07, 09, 10, 04)

- New call type `multi`. A question plus 2 to 4 options. An option is either a person in the arena (shows their avatar) or short custom text (warm #8C6A2E circle, like the "Something else" avatar).
- Picking: you choose one option and a stake, same as now. Sides are locked once picked.
- Pot math: everyone who picked the winning option splits the losers' tokens by stake, same rule as yes/no. Each option's return is pot ÷ that option's total, one decimal. An option nobody picked shows "be first". If nobody picked the winning option, the pot disappears, same as now.
- Glory: same formula. contrarian = share of other players who picked a different option than you.
- It's voided if nobody besides the creator joins, same as now.
- Call page (mockup 09): option rows with avatar, people and tokens, return on the right, and a bar for each option's share. The picked one gets a gold border. Then the stake chips, the "If you're right" box, and "Back Ben with 25".
- Cards on Home and in chat (mockup 04): the compact version with a bar per option.
- Settling (mockup 10): the creator picks which option happened, or "It didn't happen (refund everyone)". Then the normal confirm step and the 24 hour dispute window.
- Disputes: a dispute on a multiple choice call lets the disputer say which option they think won. The arena votes between the creator's result and the disputer's. Same majority and tie rules as now. Make sure `redoResult` works for this.
- Record rows, Arena history, chat settled cards, and the result screen all need to handle options instead of YES/NO.
- Server checks: needs Plus or the free Plus call, 2 to 4 options, person options must be arena members, option text capped at 30 characters.
- Add tests for the multiple choice pot, returns, Glory, voiding, and dispute redo.

## Phase 5: Repeat calls (mockups 05, 07, 09)

- On Make a call, Plus users get a "Post this call every week" toggle (mockup 05 shows it off, 07 shows it on, with the line "A fresh copy posts every [day] at noon. Each week settles on its own."). Free users see it locked with the PLUS tag.
- A scheduled Cloud Function runs every hour. When a repeating call's next post time comes, it posts a brand new copy of the call in the same arena with the same text, type, options or number, and subject, with the settle time and picks close time moved forward by one week. The creator's pick on the copy is the same side or option at 0 tokens.
- Each copy settles on its own. Show a "↻ Every Friday" chip on repeating calls (mockup 09).
- The creator can turn repeating off from the call page. It also stops if the creator loses Plus, leaves the arena, or the subject leaves the arena.

## Phase 6: Taunts and emotes in chat (mockups 13, 14)

- The chat input gets a tray (mockup 14) with three tabs: Taunts (PLUS), Emotes (PLUS), Reactions.
- Taunts: a fixed set of six big cards: BOW DOWN, TOLD YOU, SIT DOWN, RUN IT BACK, EASY, GG. Each card shows the sender's avatar and the word in gold Anton on garnet. Sending one posts a taunt message that shows as the card in chat with a small "PLUS taunt" label (mockup 13).
- Emotes: a fixed set of big emoji (👑 🏛️ ⚔️ 🛡️ 🏆 🐐) sent as a large emoji message.
- Free users can open the tray and see them, but they're locked and tapping one opens the store.
- Firestore rules: only users with `plusOwned` can write taunt or emote messages, and only from the fixed lists. Same 500 character cap and member checks as normal messages.

## Phase 7: Bell notifications for the new stuff (mockup 16)

Add these to the bell (and only these new ones):
- "Your free Plus call is back" when it's returned
- "You made Champion · The laurel is unlocked for your avatar" (and the same for Legend and the gold ring) the first time `peakRank` reaches those ranks

---

## Before you stop

- Run `npm test` and the functions build one last time, and run through the whole app in the emulators as a free user and as a Plus user.
- Finish `docs/overnight-log.md` with: what got done, what didn't, anything that's half done, decisions you made for me, and a short list of what I should test first in the morning.
- Leave everything committed on `plus-and-avatars`. Don't merge it and don't deploy.
