import { Position, Side, User } from "./types";
import {
  WIN_BASE,
  LOSS_BASE,
  CROWD_MIN,
  DAILY_TOKENS,
  MAX_STAKE_FACTOR,
  SMOOTH_WINS,
  SMOOTH_CALLS,
} from "./constants";

// staking a full day of tokens = 1, capped so huge stakes don't run away
export function stakeFactor(stake: number): number {
  return Math.min(stake / DAILY_TOKENS, MAX_STAKE_FACTOR);
}

// how much of your stake counts for Glory when you win: only what the other side actually put in.
// otherwise 100 tokens against someone's 10 would win twice the Glory of an even 50 vs 50
// (losses still go by your own stake, so being wrong always costs something)
export function matchedStake(uid: string, side: Side, stake: number, positions: Position[]): number {
  const against = positions.filter((p) => p.uid !== uid && p.side !== side).reduce((sum, p) => sum + p.stake, 0);
  return Math.min(stake, against);
}

// 0 if everyone else agreed with you, 1 if everyone else was on the other side
export function contrarianScore(uid: string, side: Side, positions: Position[]): number {
  const others = positions.filter((p) => p.uid !== uid);
  if (others.length === 0) return 0;

  const against = others.filter((p) => p.side !== side).length;
  return against / others.length;
}

// keep one decimal so small stakes still win and lose a little
// (rounding to whole numbers let stakes under 5 lose nothing)
function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

export function gloryForWin(stake: number, contrarian: number): number {
  return round1(WIN_BASE * (CROWD_MIN + contrarian) * stakeFactor(stake));
}

export function gloryForLoss(stake: number): number {
  return round1(LOSS_BASE * stakeFactor(stake));
}

// no floor: Glory can go below 0 (the secret Peasant rank)
export function applyGlory(current: number, change: number): number {
  return round1(current + change);
}

export function leaderboardScore(user: Pick<User, "glory" | "wins" | "calls">): number {
  const accuracy = (user.wins + SMOOTH_WINS) / (user.calls + SMOOTH_CALLS);
  return Math.round(user.glory * accuracy);
}

export interface Ranked {
  user: User;
  score: number;
  rank: number; // tied players share a rank, like 1, 2, 2, 4
}

// everyone who has played, in leaderboard order, plus everyone who hasn't yet.
// people with no resolved calls go at the bottom so trying the app and losing
// never ranks you below someone who never played.
// ties go to more glory, then more calls played
export function rankPlayers(users: User[]): { ranked: Ranked[]; notPlayed: User[] } {
  const played = users.filter((u) => u.calls > 0);
  const notPlayed = users.filter((u) => u.calls === 0);

  const scored = played.map((user) => ({ user, score: leaderboardScore(user) }));
  scored.sort((a, b) => b.score - a.score || b.user.glory - a.user.glory || b.user.calls - a.user.calls);

  const ranked = scored.map((row) => {
    // same score as someone above you means you share their rank
    const first = scored.findIndex((other) => other.score === row.score);
    return { ...row, rank: first + 1 };
  });

  return { ranked, notPlayed };
}
