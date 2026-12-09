import { Payout, Profile, User } from "./types";
import { rankName } from "./ranks";

// what anyone signed in can see about a player (profiles/{uid}): who they are and their best rank.
// never their picks, tokens, or anything from an arena (Glory and rank live in each arena)
export function profileOf(user: Pick<User, "uid" | "displayName" | "avatar" | "peakRank">): Profile {
  return {
    uid: user.uid,
    name: user.displayName.split(" ")[0],
    avatar: user.avatar ?? null,
    peakRank: user.peakRank ?? 1,
  };
}

// ---------- stats on someone's record ----------
// picks on a call about yourself never count here, and calls that didn't count are skipped

export interface RecordStats {
  bestWin: number; // most tokens come out ahead on one call
  streak: number; // called it this many times in a row
}

// the stats after one more settled pick
export function statsAfter(stats: RecordStats, payout: Pick<Payout, "won" | "tokenChange" | "onSelf">, stake: number): RecordStats {
  if (payout.onSelf) return stats;
  if (!payout.won) return { bestWin: stats.bestWin, streak: 0 };
  return { bestWin: Math.max(stats.bestWin, payout.tokenChange - stake), streak: stats.streak + 1 };
}

// working the stats out from someone's whole history, oldest first (for players from before
// the stats were saved)
export function statsFromHistory(picks: { won: boolean; tokenChange: number; stake: number; onSelf?: boolean }[]): RecordStats {
  return picks.reduce((stats, p) => statsAfter(stats, p, p.stake), { bestWin: 0, streak: 0 });
}

// a dispute flipped one of their results. the streak and best win can't be rewound exactly,
// so this keeps it simple: a win that turns into a miss ends the streak, a miss that turns
// into a win adds one, and the best win only ever goes up
export function statsAfterFlip(
  stats: RecordStats,
  before: Pick<Payout, "won" | "onSelf">,
  after: Pick<Payout, "won" | "tokenChange" | "onSelf">,
  stake: number
): RecordStats {
  if (after.onSelf || before.won === after.won) return stats;
  if (!after.won) return { bestWin: stats.bestWin, streak: 0 };
  return { bestWin: Math.max(stats.bestWin, after.tokenChange - stake), streak: stats.streak + 1 };
}

// ---------- what the bell says ----------

const glory = (n: number) => `${n >= 0 ? "+" : "−"}${Math.round(Math.abs(n) * 10) / 10} Glory`;
const tokens = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)} ${Math.abs(n) === 1 ? "token" : "tokens"}`;

// "Called it: Riley sleeps through his 9am · +30 Glory, +20 tokens"
// "Push: Riley sleeps through his 9am · your tokens are back"
export function pushText(callText: string): string {
  return `Push: ${callText} · your tokens are back`;
}

export function settledText(callText: string, payout: Pick<Payout, "won" | "tokenChange" | "onSelf">, stake: number, gloryMoved: number): string {
  const how = payout.won ? "Called it" : "Missed";
  const profit = payout.tokenChange - stake;
  if (payout.onSelf) return `${how} on yourself: ${callText} · ${tokens(profit)}`;
  if (stake === 0) return `${how}: ${callText}`;
  return `${how}: ${callText} · ${glory(gloryMoved)}, ${tokens(profit)}`;
}

// ranks are per arena, so these say which one
export function rankUpText(tier: number, arenaName: string): string {
  return `You ranked up to ${rankName(tier)} in ${arenaName}`;
}

export function rankDownText(tier: number, arenaName: string): string {
  return `You dropped to ${rankName(tier)} in ${arenaName}`;
}

export function onTheLineText(tier: number, arenaName: string): string {
  return `You're on the line in ${arenaName}. One more miss there drops you from ${rankName(tier)}.`;
}

// "Your free Plus call is back. Nobody took the other side, so it didn't count."
export function freeCallBackText(reason: string): string {
  const why: Record<string, string> = {
    no_takers: "Nobody took the other side, so it didn't count.",
    subject_killed: "The person it was about took it down.",
    member_left: "Someone it depended on left the arena.",
    didnt_happen: "It didn't happen, so it didn't count.",
    push: "It was a push, so it didn't count.",
  };
  return `Your free Plus call is back. ${why[reason] ?? "Your call didn't count."}`;
}

// "You made Champion · The laurel is unlocked for your avatar"
export function gearUnlockedText(tier: number, gearName: string): string {
  return `You made ${rankName(tier)} · The ${gearName.toLowerCase()} is unlocked for your avatar`;
}
