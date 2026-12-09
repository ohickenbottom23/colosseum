# Colosseum

Social prediction game for college students. Friends in an arena (their friend group) make calls about each other's real lives (or anything else), pick a side, and stake tokens. Being right earns Glory, a permanent score. No real money anywhere, and tokens can't be bought.

## Stack and layout

- Next.js + Firebase (Auth, Firestore, Cloud Functions, Hosting), same setup as my other project
- `src/` for the app, `functions/` for Cloud Functions, Firebase emulators for local dev, config in `.env.local`
- Web app first, set up as a PWA so it installs to the home screen. No native app for now.
- Game rules live in `src/lib` as plain functions with tests in `src/lib/game.test.ts`. Run `npm test` after touching anything in there.

## Code style

- Keep it simple. Write it the way a student would, not like a senior engineer showing off.
- Short basic comments, only where something isn't obvious
- No clever abstractions, no extra libraries unless we talk about it first
- Small steps. Build one piece, get it working, then move on.

## Wording in the UI

Never use gambling words in anything a user sees. Say "call" or "prediction", not "bet" or "line". Say "back it" or "pick a side", not "wager". Glory is the reward, not "payout".

- Multipliers say "return": "3.0x return", "1.1x return". Never "payout", "pays", or "odds". (The ring's legend shows just "1.8x".)
- Info lines use these exact words, on one line (cut off with "..." rather than wrapping), with short times (45m, 13h, 1d): "Picks close in 13h", "Picks closed · settles in 1d", "Waiting on Maya to settle", "Settled · NO", and "Called it" / "Missed" for results. Never "Got it wrong", "resolves", or "deadline passed".
- Groups are called "arenas" everywhere a user can see.

## Game rules

Calls
- Free text plus a yes/no side. Tagged with a subject, either a person or a plain label like "the weather".
- You can't make a call about yourself (checked on the server too), but you can pick a side on a call about you, either side.
  - That pick is marked `onSelf` by the server. By default it counts like anyone's: tokens, Glory, rank, wins and calls (`selfGlory` on the call, on for every new call).
  - Make a call has a checkbox, "No Glory for picks on yourself", shown when the call is about a person. Ticked (`selfGlory: false`), the subject's pick only wins or loses tokens (its tokens are in the pot): 0 Glory both ways, no rank change, and it doesn't count toward their wins, calls, streak, or leaderboard score. Calls from before this was a choice don't have `selfGlory` and work that way too. `tokensOnly` in `src/lib/resolve.ts` says which it is, and a tokens-only result has `onSelf` on its payout.
  - Everyone else is settled exactly like normal. The subject's tokens are still in the pot, so they count toward what the other side wins.
  - Wherever picks are listed, an "On yourself" tag sits next to it. When Glory is off for it, the called-out card and the pick box say "Picks on yourself win tokens, not Glory, on this call."
- The subject of a call can delete it.
- Deadline presets: tonight, this week, this month, or a custom date and time (the time starts at 11:59pm, like the presets).
- When picks close is chosen on Make a call: Halfway (the default), Right before (at the settle time), or a time they pick. It's saved on the call as `closesAt` when it's posted and never changes. It can't be after the settle time, and picks stay open at least 5 minutes. Calls from before this was a choice close halfway.
- Posted to exactly one arena. Only its members can see it, pick a side, or react. A call about a person needs that person to be in the arena.

Kinds of calls (`src/lib/kinds.ts`, `kind` on the call, missing means yes/no)
- Yes or no: the normal one.
- Over/under (Plus): what's being counted, plus a number that always ends in .5 (set with − and +) so there's no tie. OVER is saved as "yes" and UNDER as "no", so the pot, multipliers, Glory, settling, and disputes are exactly yes/no. Everywhere a side shows it says OVER / UNDER, with "5 or more" / "4 or fewer" where there's room. The number is labeled "THE NUMBER" (never "line"). Settle buttons say "It went over" / "It went under".
- Multiple choice (Plus): a question plus 2 to 4 options. An option is a person in the arena (their face) or short text up to 30 characters (the warm #8C6A2E circle). Each option is saved with an id ("a" to "d") and a label, and a pick's side is the option id. It's not about one subject, so cards show who made it. You can't be an option on your own call, and a person who's an option counts like a subject: they can take it down, and their own pick is `onSelf` (counts for Glory unless the creator turned that off).
  - Pot math is the same rule: everyone on the winning option splits the losers' tokens by stake, each option's return is pot ÷ that option's total, an empty option says "be first", and if nobody picked the winner the pot disappears. Glory counts every other option's tokens as the other side.
  - Settling is a sheet: pick which option happened, or "Push (none of them, refund everyone)", then the normal confirm step. (Older calls were voided as `didnt_happen` for this. The app now sends a push, and the server still treats the old `"none"` as a push.)
  - A dispute names the option the disputer thinks won (`disputeSide` on the call). The arena votes between the creator's result and that one, same majority and tie rules. On yes/no and over/under `disputeSide` is always the other side.
  - Cards, chat, and the call page show a bar per option (`OptionBars`) instead of the ring.
- Repeat calls (Plus, `src/lib/repeats.ts`): "Post this call every week" on Make a call (locked with the PLUS tag for free players, and the free Plus call doesn't cover it). A fresh copy posts every week at noon in the creator's timezone, on the weekday it was first posted (never later than an hour before the copy's picks close). The copy has the same text, kind, number or options, and subject, with the settle and picks close times a week later, and the creator's same side or option at 0 tokens. Each copy settles on its own. Only the newest copy has `repeating` on, with `repeatNextAt`. `repeatCalls` runs every hour (`runRepeats` in the emulator). It stops when the creator turns it off on the call page (`stopRepeat`), loses Plus, leaves the arena, or the person it's about leaves or takes it down. Repeating calls show "↻ Every Friday".
- Punishments (Plus): Make a call has an optional "Punishment (optional)" field, locked with the PLUS tag for free players (tapping opens the store). It's what whoever gets it wrong has to do, up to 80 characters (`MAX_PUNISHMENT`), checked in `validateNewCall`, and `createCall` turns it down without Plus (the free Plus call doesn't cover it). Saved as `punishment` on the call, kept on repeat copies, and shown with a small PUNISHMENT label (`Punishment` in `src/app/ui/`) on the call page, the chat's call and settled cards (not on a push), the result screen, and the shared link preview (`previews/{callId}` has it). Only Cloud Functions write calls, so the rules already block anyone setting it from the app, and a rules test checks that.
- Every label for a side goes through `sideName`, `sideHint`, and `settleLabel`, and `SidePill` draws one, so new kinds only need changes there.
- Plus kinds need Plus or the free Plus call, checked in `createCall` on the server.

Playing
- Stake any whole number of tokens you have. The stake comes out of your balance right away.
- The creator backs their own call when posting, and that one pick can be 0 tokens, so running out never stops anyone making a call. Everyone else puts in at least 1. A 0 stake wins and loses no tokens and no Glory.
- Sides are locked once picked, and nobody can pick after picks close.
- The creator can pick a side too. If nobody besides the creator joins, the call is voided.

Resolution
- The creator resolves it within 48 hours of the deadline. If they don't, it's voided, everyone gets their stake back, and the creator's `missedResolves` goes up.
- The creator can also settle early, any time before the deadline: a quiet "Settle early" button on the call page opens the same settle step, and the confirm says "Settle early as YES? Picks close now, so nobody else can pick a side." Settling changes the status in the same transaction, so picks close at that moment (a pick in flight is turned down with "This call isn't open anymore", and nobody who hadn't picked loses anything). The call gets `settledEarly`, which shows as "Settled early · NO" and "Settled early by Maya" on the chat card. Disputes and voting work the same.
- Before saving, settling shows a confirm step saying what it does to tokens ("Settle as YES? Riley loses 10 tokens, you get 15 back.")
- Push (`PUSH` in `src/lib/kinds.ts`, any kind of call): "Push (refund everyone)" under the settle buttons. Nobody wins or loses: everyone gets their stake back, no Glory or rank moves, and it doesn't count as a played call (no `rankResult`). It's saved as `status: "resolved"` with `outcome: "push"`, so it shows as "Settled · PUSH", goes in the bell ("Push: … · your tokens are back") and the chat (a settled card that says it was a push), and gives a free Plus call back.
  - A push can be disputed like any result: the disputer names the side they say really won, and the arena votes between Push and that side. If the vote changes it, `redoResult` takes the refund back and applies that side's result as if it had been settled that way (the creator gets `overruled`).
- Any participant can dispute a result, within 24 hours of it being settled, once per call (`disputeCall`). Then the whole arena votes, one vote per member, whether or not they picked a side (`voteOnDispute`).
  - The vote starts with the creator's vote (the result they settled) and the disputer's (the other side). Members get 24 hours, and it ends early once everyone in the arena has voted. After that the sweep decides it with the votes it has.
  - It takes a majority to overturn the creator. A tie keeps the creator's result, with no refunds.
  - If the vote overturns it, the creator's `overruled` count goes up (separate from `missedResolves`), and `redoResult` in `src/lib/disputes.ts` takes back what the first result did (tokens can't go below 0, rank only goes back if nothing else moved it since) and applies the other side's result. Glory and tokens move when the call is settled, not after the dispute window.

Arenas
- An arena has a name, members (max 50), and an invite link. Any member can invite. A player can be in up to 30 arenas.
- Arena membership replaces the friends list. There's no "all friends" posting.
- Glory and rank are per arena: winning in one arena never moves your Glory or rank in another. They live on `arenas/{arenaId}/members/{uid}` (`ArenaMember`: glory, rankTier, onTheLine, wins, calls, bestWin, streak, joinedAt, left), with that arena's Glory chart under it (`glory/{callId}`, plus `glory/start`). Tokens, `peakRank`, `missedResolves`, and `overruled` stay on the user. Each arena's leaderboard ranks its members by their numbers there.
  - Making or joining an arena starts you there at 100 as a Recruit. Leaving or being removed keeps your stats there (`left: true`, off the leaderboard), your picks there still settle into them, and rejoining brings them back, so leaving can't wipe a bad record.
  - `migrateArenaGlory` (`functions/src/migrate.ts`) is the one-time move from Glory on the user: it replays every arena's settled calls with today's rules (`replayArena` in `src/lib/arenaStats.ts`) and is safe to run twice. `runMigration` runs it on the emulator; `functions/src/scripts/migrateArenaGlory.ts` runs it for real.
- A shared call link (`/call/{id}?i={inviteCode}`) is also an invite: signing in from it joins the arena and lands on that call. `/join/{inviteCode}` is a plain arena invite.
- Making and joining arenas happens in Cloud Functions (`createArena`, `joinArena`). A signed-out arena invite shows the arena through `previewInvite`, which needs the invite code.
- A signed-out call link shows the call from its public preview, `previews/{callId}`: arena name, call text, the punishment if there is one, when it settles, the subject's first name and avatar (or the label), each side's faces (first names), total and multiplier, and how many reactions. Nothing else: no stakes, creator, invite code, or what anyone said. Cloud Functions (`previewOnCall`, `previewOnSide`, `previewOnReaction`) rebuild it whenever the call, its sides, or its reactions change, and remove it once the call isn't open (settled, disputed, voided, or taken down). Anyone can read one by id, nobody can list them, and the call itself stays members-only.
- Link previews: texting a call link (iMessage, Discord, ...) shows a card of the call. `src/app/call/[id]/page.tsx` is a small server page whose `generateMetadata` gives the title (the call) and a line like "About Jake · YES 2 · NO 1 · Pot 60 · Settles Mon, Dec 7 · Third Floor on Colosseum" (`previewSummary` in `src/lib/previews.ts`), and `opengraph-image.tsx` next to it draws the picture with `next/og`. Both read only `previews/{callId}` (through `src/serverPreview.ts`, Firestore Lite), so they never show more than the signed-out screen. A call that's over or taken down has no preview and gets a plain Colosseum card. The page itself is `CallView.tsx`. Image links need `NEXT_PUBLIC_SITE_URL` (in `apphosting.yaml`).
- Anyone can leave (`leaveArena`). Only the owner (who made it) can remove people (`removeMember`), and removed people can't rejoin with the invite link (`removedIds`). If the owner leaves, whoever's been in longest becomes owner.
- When someone leaves or is removed, open calls in that arena they made, or that are about them, are voided with everyone refunded (`member_left`, no missed resolve). Calls about them also get their text wiped. Their picks on other people's calls stay and settle normally.

Tokens
- 50 tokens a day, collected by hand: they wait on Home ("Today's tokens", Collect +50) until the player taps Collect. `collectTokens` gives them at most once per local day (their `timeZone`, kept up to date by `ensureUser`), and missed days don't add up. Opening the app doesn't give tokens anymore, and nothing goes in the bell for them.
- Watch an ad for tokens (`AdTokens` on Home, under Collect): +10 tokens (`AD_TOKENS`) once a day in the player's own day (`lastAdDate`, `canWatchAd`), not capped at 200. It's a prototype: there are no real ads. The sheet shows a placeholder ("An ad would play here") with a 15 second countdown, then Collect calls `watchAd`, which gives the tokens. Nothing can check an ad really played, which is why it's only once a day. The only ads are ones people choose to watch for tokens. Never ads in the way of using the app.
- The daily tokens only go up to 200 (180 collects 20, 200 or more collects nothing until they spend some). Winning isn't capped, so tokens can go past 200 that way
- Winners get their stake back plus a share of the losers' pot, split by how much they staked. If nobody won, the pot disappears.

Glory
- Start at 100. There's no floor: Glory can go below 0 (the secret Peasant rank).
- Win: min(1.2 x min(tokens won off the other side, your stake), 120) (`gloryForWin` in `src/lib/glory.ts`). "Tokens won off the other side" is your share of the losers' tokens, exactly what `splitPot` pays on top of your stake coming back. So 100 tokens against someone's 10 wins +12, joining 4 others at 50 against one person's 50 wins +12, and 50 alone against four 50s wins +60 (capped at your stake). On multiple choice every other option counts as the other side. Nobody on the other side yet means nothing to win so far, and the estimate says so
- Loss: 0.3 x your own stake (15 per 50), matched or not, capped at 30. A 1 vs 1 win is 4x a loss (60 vs 15). Any stake of 1 or more always loses something
- The numbers are `WIN_GLORY_PER_TOKEN`, `MAX_WIN_GLORY`, `LOSS_GLORY_PER_TOKEN` and `MAX_LOSS_GLORY` in `src/lib/constants.ts`
- Kept to one decimal place, so tiny stakes still win and lose a little
- A pick on a call about yourself counts for Glory like anyone's, unless the creator turned that off for the call (then 0 either way, see Calls)
- Leaderboard score = glory x (wins + 5) / (calls + 10), all time

Colosseum Plus (`src/lib/plus.ts`)
- A one-time $4.99 unlock (`plusOwned` on the user, only Cloud Functions set it). Plus never helps anyone win a call. It unlocks over/under and multiple choice calls, repeat calls, punishments, Plus avatar gear, GIFs in chat, and taunts and emotes in chat. Free players keep everything else.
- It's a prototype: there's no payment anywhere. The store (`/plus`) calls `buyPlus`, which just turns it on, and says so under the button. "Turn Plus off (testing)" in the account sheet calls `buyPlus` with `{ on: false }`, which also takes off Plus gear and stops repeat calls.
- Anywhere a Plus feature is locked, tapping it opens the store.
- Referrals: invite links carry who shared them (`r=uid`). A brand new account made from one saves `referredBy` and adds 1 to the sharer's `referralCount` (only in `ensureUser` when the account is first made, never for yourself). At 5 or more the store's button says "Get Plus · $1.99".
- The free Plus call: everyone gets one over/under or multiple choice call without Plus (`freePlusCall`: `"unused"`, or the call id it went on; missing means unused). Plus owners never use it. Home shows "You have 1 free Plus call" until it's used. If that call is voided for any reason except the creator missing the settle window, it comes back (`finishCall`) with a bell notification.

Avatars (`src/lib/avatars.ts`)
- Every player has a simple cartoon avatar (GamePigeon style) instead of a profile photo. It's everywhere a face shows up.
- Saved on the user as `avatar`: `skin` (fair, light, tan, brown, deep), `hair` (short, messy, buzz, curly, long) and `hairColor`, `eyes` (dot, happy, sly), `mouth` (smile, grin, smirk), `shirt` and `bg` from small fixed palettes, and `items` (gear ids).
- Gear: free (headband, beanie), Plus (backwards cap, shades, gold chain, gladiator helmet), and earned by rank (laurel at Champion, gold ring at Legend). Rank gear can never be bought. One thing on your head at a time.
- `peakRank` on the user is their best rank ever, in any arena. It only goes up, so rank gear stays unlocked after a drop. The settle and vote paths raise it.
- New players get a random free avatar in `ensureUser`. Players from before avatars get one (and `peakRank` from their rank) the next time they open the app.
- The builder is `/avatar` (Skin, Hair, Face, Gear, Colors), opened from "Edit avatar" on Record and the account sheet. It saves through `saveAvatar`, which checks every piece on the server (`checkAvatar`). Locked Plus gear opens the store.

Ranks (logic in `src/lib/ranks.ts`, tiers in `RANKS` in `src/lib/constants.ts`)
- I Recruit 100, II Gladiator 150, III Centurion 250, IV Champion 400, V Legend 600 (the number is the Glory floor)
- Crossing a higher rank's floor ranks you up right away (it can skip ranks)
- A settled loss that leaves you under your rank's floor puts you "on the line". You keep the rank.
- Your next settled loss while on the line drops you to the rank your Glory is in (can be more than one rank down)
- A win clears the line, even if you're still under the floor. Recruits can be on the line too, since Glory can go under 100.
- Peasant (tier 0, `PEASANT` in `src/lib/constants.ts`) is a secret rank for Glory below 0. It's never listed anywhere, you only see it when you're in it (a plain outlined shield with a "P"). You drop into it like any other rank (on the line first, then the next loss), it can't be on the line, and you're back to Recruit at 0 Glory.
- Voided calls never move rank
- `rankTier` and `onTheLine` live on the arena member doc (per arena) and only the settle Cloud Functions change them. Each settled position gets a `rankResult` (before, after, onTheLine, gloryAfter) for the result screen.

Screens and navigation
- Bottom nav: Home · Record · + · Arenas · Chat. The + is the raised gold button in the middle, and the active tab gets a small gold bar under it. Chat is a placeholder for now. `/leaderboard` redirects to `/arenas`.
- Home, Record, and Arenas share a header (`AppHeader`): the logo, the tokens pill, and the bell.
- Home is what's going on right now, in this order, with empty sections hidden: the rank strip (your rank in the arena you used last, `defaultArena`, with its name; opens Record), Settle it (your calls past their deadline, "It happened" / "It didn't" with the confirm step on the card), Called out, Open calls (with "Pick a side"), Vote, and Waiting on results (compact rows of open calls you picked; tapping one opens a bottom sheet). Finished results live on Record, not Home.
- Record (`/record`, someone else's at `/record/{uid}`): one arena at a time (a switcher when there's more than one, starting on the one you used last): rank, Glory over time (a chart with a dashed line at the next rank), wins–losses with % right, best win, streak, and the settled list. Tokens-only picks on yourself never count in the stats. Tapping any avatar or name in the app opens that person's Record.
  - You see someone's picks only in arenas you share with them, enforced by the rules on positions (`arenaId` has to be one of your arenas). That query (`uid ==` them, `arenaId in` your shared arenas) needs the positions (uid, arenaId) collection group index in `firestore.indexes.json`. The emulator doesn't check indexes, so a test in `game.test.ts` makes sure it's there. With no arena in common you only see their public profile: name, avatar, and best rank.
  - `profiles/{uid}` (public profile: uid, first name, avatar, `peakRank`, nothing from any arena) is written only by Cloud Functions.
- Arenas: the arena switcher, members and call count, a Settings sheet (rename and remove people for whoever made it, leave, new arena), the podium and standings, and the arena's history (every call, with your Glory change, "Sat out", or "Refunded", and nothing for tokens-only picks on yourself).
- The bell: `users/{uid}/notifications`, written only by Cloud Functions, for a call you were in settling (or a vote changing it), rank up or down and the on-the-line warning (they name the arena, have `arenaId`, and open that arena's board), "Your free Plus call is back" (`plus_back`), and "You made Champion · The laurel is unlocked for your avatar" (`gear_unlocked`, the first time `peakRank` reaches Champion or Legend, which opens the avatar builder), and "Maya mentioned you in Third Floor: …" (`mention`, with `arenaId`, which opens that arena's chat). Nothing else goes in it. `announcements` are written by hand in the console and everyone signed in can read them. Players can only mark their own notifications read and save when they last read announcements (`users/{uid}/bell/state`).

Result moment
- The first time someone opens the app after a call they were in settles, home sends them to the full result screen (`/result/{id}`): Called it or Not this time, Glory change, rank bar moving up or down, who was right and who missed, Share to the group chat.
- The settled call page shows a smaller version of the same (`ResultSummary`), and Recent results cards have a "View result" link back to the full screen.

Chat
- One live group chat per arena (`arenas/{arenaId}/messages`). Only members read or send, enforced in the rules. People send text (up to 500 characters) as themselves, and can delete their own with a long press or right click. Nobody edits.
- The input bar is like iMessage: a round + on the left opens a little menu (Photos, GIFs), the rounded box takes the rest, and the gold send arrow sits inside it once there's text.
- Photos: the phone's photo picker, shrunk to a JPEG that fits in 1600px before sending (`src/lib/photos.ts`, `src/app/ChatPhotos.tsx`). The file goes in Storage at `chat/{arenaId}/{uid}/{id}.jpg` and the message (`kind: "photo"`) points to it. `storage.rules` lets only the arena's members see them and only you upload or delete yours. Tap one to see it full screen. Deleting the message deletes the file.
- GIFs are Plus only (photos stay free). Free players see GIFs in the + menu with the PLUS tag, and tapping it opens the store. The rules only let `plusOwned` members send `kind: "gif"` messages, and `searchGifs` turns away anyone without Plus. GIFs already sent stay visible to everyone.
- Plus players send GIFs from GIPHY: GIFs in the + menu opens a sheet with trending and search (rated R, "Powered by GIPHY" at the bottom). Tapping one sends it as a `kind: "gif"` message (helpers in `src/lib/gifs.ts`), and the rules only accept GIPHY image links. Search goes through the `searchGifs` Cloud Function (arena members only, results cached 10 minutes) so the key (`GIPHY_API_KEY` in Secret Manager, `functions/.secret.local` on the emulators) never reaches the app. Under reduced motion GIFs show their still frame.
- The Chat tab: a garnet header (arena switcher, "Maya, Jake, Sam and you", member faces), a white message area (others' bubbles #F2ECE4 with face and name, mine garnet on the right, day labels), and a white input bar with a gold send button. The newest 50 load live, older ones load 50 at a time when you scroll up.
- @ mentions: typing @ in the chat input pops up the arena's members (first names starting with what's typed, never you) over the input bar, and picking one puts "@Maya " in. The text message saves `mentions` (their uids, only the people whose "@Name" is still in the text, helpers in `src/lib/chat.ts`). The rules allow up to 10, all members of that arena, never yourself. `notifyMentions` (a Cloud Function that runs only when a message is created, so deleting does nothing and nobody edits) checks the list again and gives each person one bell notice, `mention_{messageId}` so it can't come twice, that opens that arena's chat. Mentions are bold in the bubble.
- The Chat tab shows an unread count: messages from other people newer than when you last had that arena's chat open (`users/{uid}/chatReads/{arenaId}`, only you write yours).
- The app posts three kinds of cards, only ever from Cloud Functions (people can't write them): a call was posted (gold border, ring, picks close, big YES / NO that open the pick), a call settled (the result, who settled it or "Changed by a vote", and "Riley called it +30 GLORY" / "Sam missed −5" for everyone who picked, or "It was a push" for a push), and a dispute to vote on (vote YES / NO right from the card, with a confirm). Refunds from voiding post nothing.

- Plus taunts and emotes (`src/lib/taunts.ts`): the 🙂 button on the chat input opens a tray with Taunts (PLUS), Emotes (PLUS), and Reactions. Taunts are six big cards (BOW DOWN, TOLD YOU, SIT DOWN, RUN IT BACK, EASY, GG) with the sender's avatar and the word in gold Anton on garnet, shown in chat with a small "PLUS taunt" label. Emotes are big emoji (👑 🏛️ ⚔️ 🛡️ 🏆 🐐). They're messages with `kind: "taunt"` or `"emote"` and the id as `text`. The rules only let `plusOwned` members send them, only from the lists. Free players see them locked, and tapping one opens the store. You can delete your own like any message.

Reactions
- The set, in order: ❤️ 😭 😂 🔥 💀 🧢 👀 No shot, Lock it, Cap (`src/lib/reactions.ts`). On calls (call page, home cards, the Waiting on results sheet) and on every chat message and card.
- One doc per person per reaction (`{uid}_{type}`) under the call or message's `reactions`. Anyone in the arena can add more than one kind. The rules only let you add or remove your own, from that set.
- Chips with counts under the thing, yours outlined in gold. Tapping a chip toggles yours. + (or a long press on a chat message) pops up the set in a white rounded bar (150ms scale and fade, off under reduced motion).
- There's no trash talk thread anymore: reactions are the only commentary on a call, and conversation happens in Chat. The old comments stay in the database, closed to new writes and not shown.

Multipliers
- A side's multiplier = the whole pot / total staked on that side. When previewing a pick, include the player's own stake in both.
- Shown as "1.1x return" on the pick buttons and "1.8x" in the ring's legend, always one decimal. It matches `settle` give or take a token of rounding, and there's a test for that.
- A side with nobody on it shows "be first" while picks are open and "—" once they close, never "1.0x". Settled calls show "Called it" / "Missed" instead of multipliers.

All the numbers are in `src/lib/constants.ts` and will get tuned after real people play.

## Security (important)

Friends will try to cheat. Clients must never write glory, tokens, wins, calls, or arena membership directly.
- Taking a side (deducting tokens and writing the position) happens in one transaction
- Settling, voiding, and collecting the daily tokens happen in Cloud Functions
- Firestore rules block clients from editing those fields
- `avatar`, `peakRank`, and every Plus field on the user are written only by Cloud Functions (users can't write their own doc at all)
- Membership lives in two places that change together, only in Cloud Functions: `arenas/{id}.memberIds` and `users/{uid}.arenaIds`. The rules check `arenaIds` on your own user doc.
- Arena stats (`arenas/{arenaId}/members/{uid}` and their `glory` charts) are readable only by that arena's current members and written only by Cloud Functions.
- Players: you can read your own record and the records of people who share an arena with you, nobody else's. The app asks for exactly those (`usePlayers`: `arenaIds array-contains-any` your arenas), since the rules turn down any wider query.
- Firestore rules: only members of a call's arena can read the call, its sides, and its reactions. Only an arena's members can read or send in its chat. Queries must filter by `arenaId` (home uses `arenaId in [your arenas]`), or the rules turn them down.
- `npm run test:rules` and `npm run test:functions` run against the emulators. Add cases there when touching rules or functions.

## V1 scope

In: Google sign-in, arenas and invite links, create a call, pick a side, resolve, Glory updates, leaderboard tab. The home screen shows open calls that still need your side.

Not yet: activity feed, seasons, real payments, real ads (the ad for tokens is a placeholder).

## Open questions

- Exact Glory numbers, to tune after playtesting
- What brings people back every day, to figure out after V1 works

## Brand

- Name is Colosseum (two s's, "eu")
- Mobile first. Almost everyone will use this on a phone.

Colors (CSS variables in `src/app/globals.css`, use the variables, not raw hex)
- Garnet #73000A page background, deep garnet #5A0008 for panels and the nav, panel border #8A2A2F
- Cream #F7F0E3 for cards, ink #2A0A0C for card text, muted #6B4E4A for quiet card text
- Quiet text on the garnet background is #E6CFC9. Never the dark gray there, it disappears.
- Gold #C9A227 ONLY for Glory, ranks, the logo, the one main button on a screen (`button.main` or `a.button`), the PLUS tag and the Plus store's title and border, the number on Make an over/under, the share toggle when on, the active tab's bar, the words on taunt cards, the chat's send button, the border on a call card in chat, the outline on your own reactions, and wins on garnet. Nothing else: not headings, labels, chips, links, banners, or tabs.
- Wins and losses look different. On cream cards, wins are green #2E7D32 and losses garnet #73000A. On garnet, wins are gold and losses #E6CFC9. Keep the + and − signs and the words "Called it" / "Missed".
- Disabled buttons are an outline, never a faded fill.
- The "?" avatar for calls about a thing is a warm #8C6A2E circle.
- On cream cards Glory is garnet instead of gold, because gold on cream is too faint to read
- YES is #5B8FC7 and NO is #F2A65A everywhere, with #1B1410 text on both

Type
- Anton for the logo, rank names, and big numbers. Inter for everything else.
- The logo (`Logo` in `src/app/ui/`) is the gold arena icon (`public/brand/colosseum-logo/svg/colosseum-icon-gold.svg`) next to COLOSSEUM in Anton, gold. Small in headers, full size on the sign in and signed-out shared link pages. Not the serif wordmark files. The favicon, apple touch icon and install icons are the files in `public/brand/colosseum-logo/app-icons/`.
- Section labels (`h2`, `.label`, form field labels) are Inter 800, 12px, letterspaced, all caps

Pieces (in `src/app/ui/`, reuse these instead of rebuilding them)
- `Avatar`: the person's cartoon avatar, drawn as an inline SVG from `avatar` on their user (`AvatarArt` is just the drawing). Someone without one saved gets a stand-in made from their uid. Google photos are never shown
- `AvatarStack`: overlapping faces with "+N"
- `SplitRing`: YES vs NO as a ring (YES #5B8FC7, NO #F2A65A, a small gap between), the pot in the middle with "POT" under it, and a legend row per side: dot, YES/NO, "4 people · 80", and the multiplier. About 76px on cards, 150px on the call page. `CallRing` builds it from a call's picks, and `SelfTag` is the "On yourself" tag
- `RankShield`: shield with a Roman numeral, dashed when on the line
- `RankBar`: 5 segments, one per rank, the next one filling up
- `Reactions` / `CallReactions`: the reaction chips and the pop-up set
- `BottomSheet`: a panel that slides up (the Waiting on results sheet, Settings, the bell)

Motion (CSS only, no animation library)
- The ring slides (300ms) when someone picks, the rank bar fills (500ms) when Glory changes, the shield flips (600ms) on a rank up
- Keep motion quick, and turn it off under `@media (prefers-reduced-motion: reduce)`

## More background

Read `docs/product.md` when working on anything user facing, or when a decision isn't covered here.
