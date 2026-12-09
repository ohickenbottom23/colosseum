import { Payout, Position, Prediction, RankResult, Side, User, VoidReason } from "./types";
import { RESOLVE_WINDOW_MS } from "./constants";
import { gloryForWin, gloryForLoss, applyGlory } from "./glory";
import { splitPot } from "./tokens";
import { nextRankState, sideMultiplier, tierForGlory } from "./ranks";

// ---------- checks for creating and joining ----------

export function canCreate(creatorId: string, subjectId: string | null): boolean {
  // you can't make a call about yourself
  return subjectId !== creatorId;
}

// when picks close: the time chosen when the call was posted. calls from before that was a
// choice close halfway between when they were posted and their deadline
export function picksCloseAt(prediction: Prediction): number {
  if (typeof prediction.closesAt === "number") return prediction.closesAt;
  return prediction.createdAt + Math.floor((prediction.deadline - prediction.createdAt) / 2);
}

// creatorsOwnPick: the creator's pick when posting. it can be 0 tokens, so running out of
// tokens never stops you from making a call. everyone else puts in at least 1
export function canTakeSide(
  prediction: Prediction,
  user: User,
  stake: number,
  alreadyHasPosition: boolean,
  now: number,
  creatorsOwnPick = false
): string | null {
  if (prediction.status !== "open") return "This call isn't open anymore";
  if (now >= picksCloseAt(prediction)) return "Picks are closed for this call";
  if (alreadyHasPosition) return "You already picked a side";
  if (creatorsOwnPick) {
    if (!Number.isInteger(stake) || stake < 0) return "Stake has to be a whole number of tokens";
  } else if (!Number.isInteger(stake) || stake < 1) {
    return "Stake has to be at least 1 token";
  }
  if (stake > user.tokens) return "You don't have enough tokens";
  return null; // null means it's fine
}

// ---------- void rules ----------

// if nobody besides the creator joined, the call doesn't count
export function hasNoTakers(prediction: Prediction, positions: Position[]): boolean {
  return positions.every((p) => p.uid === prediction.creatorId);
}

export function resolveWindowExpired(prediction: Prediction, now: number): boolean {
  if (prediction.status === "resolved" || prediction.status === "void") return false;
  return now > prediction.deadline + RESOLVE_WINDOW_MS;
}

// what should happen to an open call nobody has settled. null means leave it alone
export function sweepDecision(prediction: Prediction, positions: Position[], now: number): VoidReason | null {
  if (prediction.status !== "open") return null;
  if (now < prediction.deadline) return null;
  // nothing to settle if nobody else joined, so void it right at the deadline
  if (hasNoTakers(prediction, positions)) return "no_takers";
  if (resolveWindowExpired(prediction, now)) return "not_resolved";
  return null;
}

// ---------- settling ----------

// the creator can settle any time it's open, even before the deadline (settling early).
// settling closes picks right away, since a pick needs the call to still be open
export function canResolve(prediction: Prediction, uid: string, now: number): string | null {
  if (uid !== prediction.creatorId) return "Only the person who made the call can settle it";
  if (prediction.status !== "open") return "This call is already settled";
  if (resolveWindowExpired(prediction, now)) return "Too late, the 48 hours to settle this are up";
  return null;
}

// settling before the deadline. the call gets settledEarly so cards can say so
export function isEarly(prediction: Pick<Prediction, "deadline">, now: number): boolean {
  return now < prediction.deadline;
}

// tokens come from the player, everything else from their stats in the call's arena
type Stats = { tokens: number; glory: number; wins: number; calls: number };

// a player's numbers after a call ends. refunds give tokens back but don't count as a played call
export function applyPayout(user: Stats, payout: Payout, counted = true): Stats {
  return {
    tokens: user.tokens + payout.tokenChange,
    glory: applyGlory(user.glory, payout.gloryChange),
    wins: user.wins + (counted && payout.won ? 1 : 0),
    calls: user.calls + (counted ? 1 : 0),
  };
}

export type Player = Stats & { rankTier: number; onTheLine: boolean };

// a player's numbers and rank after a call ends, plus the rankResult for the result screen.
// voided calls (counted = false) never move rank, so there's no rankResult for them
export function playerAfter(user: Player, payout: Payout, counted: boolean): { player: Player; rankResult: RankResult | null } {
  // older players might not have a rank saved yet
  const before = { rankTier: user.rankTier ?? tierForGlory(user.glory), onTheLine: user.onTheLine ?? false };
  const stats = applyPayout(user, payout, counted);
  if (!counted) return { player: { ...stats, ...before }, rankResult: null };

  // a pick on yourself: just the tokens. glory, wins, calls, and rank stay where they were
  if (payout.onSelf) {
    return {
      player: { tokens: user.tokens + payout.tokenChange, glory: user.glory, wins: user.wins, calls: user.calls, ...before },
      rankResult: {
        before: before.rankTier,
        after: before.rankTier,
        onTheLine: before.onTheLine,
        onTheLineBefore: before.onTheLine,
        gloryBefore: user.glory,
        gloryAfter: user.glory,
      },
    };
  }

  const rank = nextRankState(before, stats.glory, payout.won);
  return {
    player: { ...stats, rankTier: rank.rankTier, onTheLine: rank.onTheLine },
    rankResult: {
      before: before.rankTier,
      after: rank.rankTier,
      onTheLine: rank.onTheLine,
      onTheLineBefore: before.onTheLine,
      gloryBefore: user.glory,
      gloryAfter: stats.glory,
    },
  };
}

export function refundAll(positions: Position[]): Payout[] {
  return positions.map((p) => ({
    uid: p.uid,
    tokenChange: p.stake,
    gloryChange: 0,
    won: false,
  }));
}

// does this pick on yourself only win or lose tokens? only when the creator turned off Glory for
// picks on yourself (selfGlory false, or a call from before it was a choice)
export function tokensOnly(call: Pick<Prediction, "selfGlory">, position: Pick<Position, "onSelf">): boolean {
  return !!position.onSelf && !call.selfGlory;
}

// selfGlory: picks on yourself settle like anyone's. off (the old way), they only move tokens
export function settle(positions: Position[], outcome: Side, selfGlory = false): Payout[] {
  const tokenReturns = splitPot(positions, outcome);

  return positions.map((p) => {
    const won = p.side === outcome;
    // the side's multiplier when it settled, so a record can say "1.8x" later
    const multiplier = sideMultiplier(positions, p.side);
    let gloryChange;

    // a pick on yourself with Glory turned off wins or loses tokens like anyone's, but never Glory
    if (p.onSelf && !selfGlory) {
      return { uid: p.uid, tokenChange: tokenReturns.get(p.uid) ?? 0, gloryChange: 0, won, multiplier, onSelf: true };
    }

    if (won) {
      // what you won off the other side is everything coming back minus your own stake
      const tokensWon = (tokenReturns.get(p.uid) ?? 0) - p.stake;
      gloryChange = gloryForWin(tokensWon, p.stake);
    } else {
      gloryChange = -gloryForLoss(p.stake);
    }

    return {
      uid: p.uid,
      tokenChange: tokenReturns.get(p.uid) ?? 0,
      gloryChange,
      won,
      multiplier,
    };
  });
}

// what you'd get if you picked this side and turned out right, given everyone's picks so far.
// it runs the real settle() so the estimate always matches the real payout math.
// it's only an estimate because more people can still pick a side
export function previewIfRight(positions: Position[], uid: string, side: Side, stake: number, onSelf = false, selfGlory = false): Payout {
  const mine: Position = { uid, predictionId: "", arenaId: "", side, stake, onSelf, createdAt: 0 };
  const withMine = [...positions.filter((p) => p.uid !== uid), mine];
  return settle(withMine, side, selfGlory).find((p) => p.uid === uid)!;
}

// ---------- the subject taking a call down ----------

// is this call about them: they're its subject, or one of its options on a multiple choice call.
// they can take it down, and their own pick on it only ever moves tokens
export function isAbout(prediction: Pick<Prediction, "subjectId" | "options">, uid: string): boolean {
  return prediction.subjectId === uid || (prediction.options ?? []).some((o) => o.uid === uid);
}

// only the person a call is about can take it down, and only before it's settled
export function canDelete(prediction: Prediction, uid: string): string | null {
  if (!isAbout(prediction, uid)) return "Only the person this call is about can take it down";
  if (prediction.status !== "open") return "This call is already over";
  return null;
}

// everyone gets their stake back except the subject. otherwise you could back a side
// on a call about yourself, see you're losing, and take it down to get out free
export function deletePayouts(positions: Position[], subjectId: string): Payout[] {
  return refundAll(positions).map((p) => (p.uid === subjectId ? { ...p, tokenChange: 0 } : p));
}

// ---------- disputes ----------

// participants vote on what actually happened. tie = void
export function tallyVotes(votes: Side[]): Side | "void" {
  const yes = votes.filter((v) => v === "yes").length;
  const no = votes.length - yes;
  if (yes > no) return "yes";
  if (no > yes) return "no";
  return "void";
}
