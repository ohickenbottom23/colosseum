# Overnight log

Branch `plus-and-avatars`. Plan in `docs/plus-plan.md`.

## Status

- [x] Phase 1: avatars
- [x] Phase 2: Plus, store, referrals, free Plus call
- [x] Phase 3: over/under
- [x] Phase 4: multiple choice
- [x] Phase 5: repeat calls
- [x] Phase 6: taunts and emotes
- [x] Phase 7: bell

## Notes as I go

- Started from main at f507a58. `npm test` 139 passing, functions build clean, typecheck clean.
- Committed the mockups, the overnight prompt, the full logo files and the `.gitignore` change that were sitting uncommitted, so the branch has everything the plan points at.

### Phase 1: avatars (done)

- `src/lib/avatars.ts` has the look, palettes, gear, `checkAvatar`, `randomAvatar`, `avatarFromUid`, `peakRankAfter`. `Avatar` in `src/app/ui/` is the SVG port of `avatar-reference.py`. `Face` is now `{ uid, name, avatar }`, so every existing face switched over in one go. Nothing shows Google photos anymore (`photoURL` is still saved on users, just never shown).
- `profiles/{uid}` and `previews/{callId}` carry `avatar` instead of `photoURL`.
- **Decision:** existing users get their avatar (and `peakRank` from their current rank) inside `ensureUser` the next time they open the app, instead of a one-off script. Nothing to run by hand, and it can't miss anyone. Until then they show a stand-in drawn from their uid, so nobody is ever faceless.
- **Decision:** someone without a saved avatar shows a stand-in look made from their uid (always the same one), instead of initials.
- `saveAvatar` checks every field and gear piece on the server. The rules already blocked all client writes to user docs, so `avatar` was locked down without a rules change.
- `peakRank` is raised in `finishCall` and `finishVote` (where rank can change).
- One thing on your head at a time (headband, beanie, cap, helmet), so hats don't stack in weird ways.
- Builder at `/avatar`, "Edit avatar" on Record (next to the gear icon) and in the account sheet.
- **Not done:** open call previews don't rebuild when someone changes their avatar. They catch up on the next pick or reaction.
- Tested: `npm test` (148), rules tests (66), functions tests (52, 4 new for avatars), and in the browser at 390px: builder tabs, gear sections, saving, Record, Home, Arenas, Chat all show the cartoon faces.

**Emulator ports:** your other project's emulators (chaptr, `pike-staging`) were running on 8080/9099/4000/4500 all night, so I didn't touch them and ran Colosseum's on other ports instead. To make that possible:
- `src/firebase.ts` reads `NEXT_PUBLIC_EMULATOR_PORTS` ("auth,firestore,functions"), defaulting to the usual 9099,8080,5001. Nothing changes unless you set it.
- The two emulator test files read the hosts `emulators:exec` sets (`FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`) and `FUNCTIONS_EMULATOR_PORT`, again defaulting to the usual ports. `npm run test:rules` / `test:functions` work exactly as before.
- Added a `dev-alt-ports` entry to `.claude/launch.json` (dev server on 3100 pointed at 9199/8180/5101). The firebase config files I used for the other ports (`firebase.overnight*.json`) are kept out of git.

### Phase 2: Plus, store, referrals, free Plus call (done)

- `plusOwned`, `freePlusCall`, `referredBy`, `referralCount` on users. Users still can't write their own doc at all, so these were already locked in the rules.
- `buyPlus({ on })`: prototype only. Off also strips Plus gear from the avatar (so nobody keeps wearing gear they don't have) and stops their repeat calls.
- `/plus` store matches mockup 03. **Decision:** the referral box says "Friends count once they sign up from your invite link." instead of the mockup's "once they join one of your arenas", since that's when it's counted.
- **Decision (referrals):** arena and call links are shared by everyone in the arena, so they don't say who sent them. Share links now carry `r={your uid}` (`callInviteUrl` / `arenaInviteUrl` take an optional `from`). The app keeps `r` in localStorage through sign in and hands it to `ensureUser`, which only counts it when it's making a brand new account. Links shared before tonight don't have `r`, so they never count.
- The store shows faces for referred friends it can see (people who share an arena with you). Anyone it can't see shows as a filled circle.
- Home card "You have 1 free Plus call" with "Try it" (opens `/new?kind=overUnder`, built in phase 3).
- Giving the free call back is in `finishCall`: voided, not `not_resolved`, the call has `usedFreePlusCall`, and the creator's `freePlusCall` is still this call's id (so it can't come back twice). Notification type `plus_back`. Using it happens in `createCall`, phase 3.
- Account sheet on Record: "Colosseum Plus" link for free players, "Turn Plus off (testing)" for Plus players.
- Tested: `npm test` (153), functions tests for Plus (buy on/off and gear stripping, referrals counted once, not for existing accounts, not for yourself or a made up uid). In the browser: Home card, store, Get Plus turns it on.

### Phase 3: over/under (done)

- `src/lib/kinds.ts` holds everything per kind (`sidesOf`, `sideName`, `sideHint`, `settleLabel`, `sideColor`, `validateKind`, the .5 number). `SidePill` draws a side. `Side` is now a plain string, since multiple choice uses option ids.
- `createCall` takes `kind` and `number`, checks Plus or the free call on the server, and spends the free call (`freePlusCall = callId`, `usedFreePlusCall` on the call) in the same transaction. A failed post doesn't spend it.
- `takeSide`, `resolveCall`, `disputeCall`, `voteOnDispute` now check sides against the call's own sides instead of hardcoded yes/no.
- Disputes now save `disputeSide` (what the disputer says happened). On yes/no and over/under that's always the other side, so nothing changes there. Older disputes without it fall back to the other side.
- Make a call: kind chips (Yes or no / Over/under PLUS), "Using your 1 free Plus call..." note, "What are you counting?", THE NUMBER with − and +, OVER / UNDER with "6 or more" / "5 or fewer".
- **Decision:** the free-call note says "If the call doesn't count, you get it back." (the prompt's words) rather than the mockup's "If nobody takes the other side", since it also comes back when it's taken down or someone leaves.
- **Decision:** over/under keeps the "Who's it about?" picker (mockup 08's call page says "About Squid", and calls about yourself are still blocked).
- Every YES / NO on screen now goes through `sideName`: cards, call page, ring legend, chat cards (posted, settled, dispute votes), Record rows, Arena history, settle buttons, result screen, Waiting on results, dispute box, status line.
- Tested: `npm test` (161), all functions tests (61, 6 new: free call spent once, Plus owners never spend it, number and side checks, UNDER wins the pot, free call back after a takedown with a bell note, not back after a missed settle), rules (66). In the browser: free user picks Over/under from Home's "Try it", posts, call page and chat card say OVER / UNDER.
- **Not done here:** the signed-out shared link preview still says YES / NO for over/under. Fixed in phase 4 with options.

### Phase 4: multiple choice (in progress, stopped here: usage limit)

Already done (in earlier phase commits, server side is basically finished):
- Types: `kind: "multi"`, `options: [{ id: "a".."d", uid, label }]`, `disputeSide`, void reason `didnt_happen`.
- `createCall` validates 2 to 4 options, person options must be arena members, text options up to 30 characters, creator can't be an option, and saves each option's label (first name or text). `takeSide` / `resolveCall` check sides against the options. `resolveCall` with `outcome: "none"` voids as `didnt_happen` (free Plus call comes back).
- Disputes: `disputeCall` takes `side` on multiple choice (`disputeSideFor`), votes must be the creator's result or the disputer's (`isValidVote`), `finishVote` uses `flippedSide`. `redoResult` is unchanged and works off `settle(positions, disputeSide)`.
- `isAbout(call, uid)`: a person option counts like the subject (can take it down, their own pick is `onSelf`, tokens only).
- `DisputeBox`, `SettleItCard`, chat cards, and the call page already draw any number of sides through `sidesOf` / `sideName`.
- New and not wired in yet: `src/app/ui/OptionBars.tsx` (the option rows with bars, for cards and the call page). Not committed with CSS.

Left to do for phase 4:
1. CSS for `.option-bars`, `.option-row`, `.option-track`, `.option-fill` (mockups 04 and 09).
2. `CallRing` in `SplitRing.tsx`: when `kindOf(call) === "multi"`, render `OptionBars` instead (add an optional `faceFor` prop). Hide `SideFaces` on multi.
3. Make a call: "Multiple" chip, "What's your question?", options editor (person from the arena or own text, 2 to 4, x to remove, "+ Add option"), "Your pick" chips per option, no "Who's it about?", send `kind: "multi", options: [{ uid } | { text }]`.
4. Call page: big `OptionBars` with `onPick`, "Back {label} with 25", line "Everyone who picks the winner splits the pot by stake.", "Pot 65".
5. Settle sheet (mockup 10) in `SettleItCard` and the call page: radio list of options plus "It didn't happen (refund everyone)" (sends `outcome: "none"`), then the confirm step.
6. Public preview (`buildPreview`, `SharedCallInvite`): add `kind`, `number`, `options` so signed-out links say OVER / UNDER and show options.
7. Lib tests for multi pot, returns, Glory contrarian, voiding, and dispute redo; emulator tests for create checks, settle, `none`, dispute with `side`.

Phases 5, 6, 7 not started (the `repeating` / `repeatNextAt` fields, `stopRepeatsBy`, `plus_back` and `gear_unlocked` notification types and `gearUnlockedText` already exist).

How to test on other ports (your other project's emulators were on the usual ones): `firebase.overnight.json` / `firebase.overnight-test.json` in the repo root (git-ignored), `dev-alt-ports` in `.claude/launch.json`.

### Phase 4: multiple choice (done, finished in the morning session)

- `OptionBars` draws options with bars on cards, chat, the waiting sheet (small) and the call page (big, tappable, gold border on your pick). `CallRing` hands multiple choice calls to it.
- Make a call: "Multiple" chip, "What's your question?", the options editor (arena members or your own text, 2 to 4, remove with x), "Your pick". No "Who's it about?".
- Call page: PICK ONE with the pot, "Back Jake with 25", "Everyone who picks the winner splits the pot by stake." With a stake typed in, every option's return counts it (same as yes/no).
- Settle sheet (`MultiSettleSheet`) on Home's Settle it card and the call page, with "It didn't happen (refund everyone)" and the confirm step. **Decision:** the sheet is the app's usual dark BottomSheet, not cream like mockup 10, so it matches the other sheets.
- Public preview has `kind`, `number`, `options`, so a signed-out link says OVER / UNDER or shows the options.
- Tested: `npm test` (175, 14 new for multiple choice: pot split, returns, settle match, empty winner, contrarian, no takers, option checks, labels, disputes, redo), functions (67, 6 new: options saved and free call spent, server checks, option ids and pot, person option is onSelf, It didn't happen refunds and gives the free call back, dispute with an option overturned by vote), rules (66). In the browser: Home card bars, settle sheet to the result screen, call page pick and estimate, posting one from Make a call with the free Plus call.

### Phase 5: repeat calls (done)

- `src/lib/repeats.ts`: `noonOn` (noon in a timezone, handles daylight saving through Intl), `nextPostAt`, `copyTimes`, `repeatStops`, `repeatDay`.
- **Decision (when the copy posts):** noon in the creator's timezone on the weekday the call was first posted, one week later. If the copy's picks would close before that (a call posted early in the morning that closes in an hour), it posts an hour before its picks close instead, so a copy is never born closed.
- **Decision:** repeat calls need real Plus. The free Plus call doesn't cover them (they'd post forever).
- Server: `createCall` takes `repeat: true`. `postRepeat` (one transaction per call) makes the copy, the creator's 0-token pick, the chat card, and hands the chain to the copy. Hourly `repeatCalls`, `runRepeats` for the emulator, `stopRepeat` for the creator. Leaving or being removed stops repeats made by them or about them in that arena. `buyPlus` off stops all of theirs. Taking a call down stops it. Added a `repeating + repeatNextAt` index to `firestore.indexes.json` (not deployed).
- UI: the REPEAT row on Make a call (mockups 05 and 07), "↻ Every Wednesday" chip on the call page, "Stop posting this every week" for the creator.
- Tested: `npm test` (180, 5 new), functions (71, 4 new: needs real Plus, copy a week later with the same pick at 0 and the chain handed over, stops on losing Plus, creator-only stop and stop when the subject leaves). Browser: the toggle and its line.

### Phase 6: taunts and emotes (done)

- `src/lib/taunts.ts` with the six taunts and six emotes. Messages `kind: "taunt"` / `"emote"`, `text` = the id.
- Rules: same keys, member, 500 character and server-time checks as text, plus `plusOwned` on your own user doc and the id in the fixed list. You can delete your own taunts and emotes.
- Chat: a 🙂 button on the input opens the tray (mockup 14). **Decision:** the Reactions tab just shows the set and says to long press a message, since reacting is already on every message.
- Taunt cards render like mockup 13, on the sender's side of the chat.
- Tested: rules (71, 5 new: Plus can send from the lists, nothing outside the lists, free players can't, nobody can give themselves Plus, delete your own). Browser: tray, sending BOW DOWN.
- **Small gap:** person options on a multiple choice chat card show the stand-in face instead of the person's saved avatar (the chat card doesn't get the players list). Everything else on that card is right.

### Phase 7: bell (done)

- `gear_unlocked` is written in `recordResult` the first time `peakRank` passes Champion (laurel) or Legend (gold ring), once per tier, so dropping and climbing back never repeats it. `plus_back` was done in phase 2.
- The bell shows the PLUS tile next to "Your free Plus call is back" and your avatar next to unlocked gear (mockup 16). Tapping the gear note opens `/avatar`.
- Also fixed: person options on multiple choice chat cards now show people's saved avatars.
- Tested: functions test (reaching Champion unlocks the laurel once, not again after a drop and climb back).

## Wrap up

Everything from the prompt is built and committed on `plus-and-avatars`. Not merged, not deployed, no Firebase or Cloud settings touched.

Final run: `npm test` 180 passed, functions tests 72 passed, rules tests 71 passed, functions build clean, `next build` compiles.

What's not done or worth knowing:
- Open call previews (signed-out links) don't rebuild when someone changes their avatar. They catch up on the next pick or reaction.
- The new `repeating + repeatNextAt` index is in `firestore.indexes.json` but not deployed. Deploy it with the functions or the hourly repeat job's query will fail in production.
- I didn't do one last click-through of every screen as both a free and a Plus user at the very end. Each phase was checked in the browser as it was built (free: Home card, free over/under and multiple choice posts, locked repeat; Plus: store, repeat toggle, taunts).

What to test first:
1. Free user: Home "Try it", post an over/under, check the free call is used. Have the person it's about take it down, and the bell should say it's back.
2. Multiple choice: post one, pick an option from another account, settle with the sheet, then dispute naming another option and vote.
3. Plus: Get Plus, put on shades, turn on "Post this call every week", send BOW DOWN in chat. Then "Turn Plus off (testing)" and check the shades come off.
4. Run `npm run test:functions` and `npm run test:rules` on your normal ports.
