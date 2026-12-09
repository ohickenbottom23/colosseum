import { WIN_GLORY_PER_TOKEN, MAX_WIN_GLORY, LOSS_GLORY_PER_TOKEN, MAX_LOSS_GLORY, SMOOTH_WINS, SMOOTH_CALLS } from "./constants";

// keep one decimal so small stakes still win and lose a little
// (rounding to whole numbers let stakes under 5 lose nothing)
function round1(x: number): number {
  return Math.round(x * 10) / 10;
}

// a win is worth the tokens you won off the other side (your share of their tokens, the same
// number splitPot pays you on top of your stake), but never more than you put in yourself.
// so 100 tokens against someone's 10 only wins like 10 vs 10, and piling onto a side
// everyone's already on wins a little, since you only get a small share of the losers' tokens
export function gloryForWin(tokensWon: number, stake: number): number {
  return round1(Math.min(WIN_GLORY_PER_TOKEN * Math.min(tokensWon, stake), MAX_WIN_GLORY));
}

// a loss goes by your own stake, matched or not, so being wrong always costs something
export function gloryForLoss(stake: number): number {
  return round1(Math.min(LOSS_GLORY_PER_TOKEN * stake, MAX_LOSS_GLORY));
}

// no floor: Glory can go below 0 (the secret Peasant rank)
export function applyGlory(current: number, change: number): number {
  return round1(current + change);
}

// what the leaderboard needs about someone: their numbers in that arena
export interface Scored {
  uid: string;
  glory: number;
  wins: number;
  calls: number;
}

export function leaderboardScore(user: Pick<Scored, "glory" | "wins" | "calls">): number {
  const accuracy = (user.wins + SMOOTH_WINS) / (user.calls + SMOOTH_CALLS);
  return Math.round(user.glory * accuracy);
}

export interface Ranked<T extends Scored = Scored> {
  user: T;
  score: number;
  rank: number; // tied players share a rank, like 1, 2, 2, 4
}

// everyone who has played, in leaderboard order, plus everyone who hasn't yet.
// people with no resolved calls go at the bottom so trying the app and losing
// never ranks you below someone who never played.
// ties go to more glory, then more calls played
export function rankPlayers<T extends Scored>(users: T[]): { ranked: Ranked<T>[]; notPlayed: T[] } {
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
