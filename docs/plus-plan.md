# Plan: avatars and Colosseum Plus

Branch: `plus-and-avatars`. Emulators only, nothing deployed. Phases in order, each one tested and committed before the next. Progress and decisions go in `docs/overnight-log.md`.

## Phase 1: Avatars

- `src/lib/avatars.ts`: the avatar object (`skin`, `hair`, `hairColor`, `eyes`, `mouth`, `shirt`, `bg`, `items`), the option lists and palettes, the gear list (free / plus / rank), `randomAvatar()`, `avatarFromUid()` (a stand-in look for anyone not saved yet), and `checkAvatar(avatar, { plusOwned, peakRank })` which the server uses.
- `peakRank` on users: only goes up. `peakRankAfter(peak, tier)`.
- `Avatar` in `src/app/ui/` draws the SVG ported from `docs/mockups/avatar-reference.py`. `Face` becomes `{ uid, name, avatar }`, so every place that already uses `Avatar` / `AvatarStack` / `faceOf` switches over at once. Google photos stop showing anywhere.
- `profiles/{uid}` and `previews/{callId}` carry `avatar` instead of `photoURL`.
- `ensureUser` gives new users a random free avatar and fills in `avatar` and `peakRank` for existing users the next time they open the app (decided: do it in the function instead of a one-off script, so nothing has to be run by hand).
- `saveAvatar` callable: checks every field and item on the server. The rules already block clients from writing user docs.
- `/avatar` page (mockup 01): preview, tabs Skin / Hair / Face / Gear / Colors, gear split into FREE / PLUS / EARNED BY RANK. "Edit avatar" on Record.

## Phase 2: Plus, store, referrals, free Plus call

- User fields: `plusOwned`, `freePlusCall` (`"unused"` or a call id), `referredBy`, `referralCount`. Only functions write them (rules already block user writes).
- `buyPlus({ on })` callable, prototype only, no payment.
- `/plus` store page (mockup 03). "Turn Plus off (testing)" in account settings (a sheet off Record).
- Referrals: the invite code is passed to `ensureUser` when a brand new account is made from an invite link; the inviter's `referralCount` goes up once.
- Free Plus call card on Home (mockup 02), "Try it" opens `/new?kind=overUnder`.
- Giving the free call back lives in `finishCall` when a call is voided for any reason but `not_resolved`, with a bell notification.

## Phase 3: Over/under

- `kind: "overUnder"`, `number` (always x.5). OVER is stored as "yes", UNDER as "no", so all the math is unchanged.
- `src/lib/kinds.ts`: `sideName(call, side)`, `sideHint`, `sidesOf(call)`, so every YES / NO label goes through one place.
- `createCall` checks Plus or the free call on the server.

## Phase 4: Multiple choice

- `kind: "multi"`, `options: [{ id, uid?, text? }]` (2 to 4). A pick's `side` is the option id. `Side` becomes a plain string. `splitPot`, `settle`, `contrarianScore`, `sideMultiplier` already compare sides with `===`, so they work as is; tests prove it.
- Settling picks an option, or "It didn't happen" which voids and refunds (`didnt_happen`).
- Disputes: the disputer names the option they think won (`disputeSide`). Votes are between the creator's result and that. `redoResult` stays the same, the payouts come from `settle(positions, disputeSide)`.
- UI: option rows with bars on the call page and cards, settle sheet, chat and Record handle options.

## Phase 5: Repeat calls

- `repeat: { on, nextPostAt, day }` on the call (Plus only). A scheduled function every hour (`repeatCalls`, plus a `runRepeats` emulator helper) posts the copy one week later with the creator's same pick at 0 tokens and moves the schedule onto the new copy.
- Stops when turned off, the creator loses Plus, the creator or subject leaves.

## Phase 6: Taunts and emotes

- `src/lib/taunts.ts` with the fixed lists. Message kinds `taunt` and `emote`, allowed by the rules only for `plusOwned` members, only from the lists.
- A tray on the chat input (mockup 14). Locked items open the store for free users.

## Phase 7: Bell

- `plus_back`, `gear_unlocked` notification types. Rank gear unlocks when `peakRank` first reaches Champion / Legend (in the settle path).

## Wording notes

- "THE NUMBER" instead of "THE LINE". No ads anywhere. The mockups' "best payout" and "bets" on Record are not used (CLAUDE.md wording wins).
