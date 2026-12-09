import { Position, Side, User } from "./types";
import { PEASANT, RANKS } from "./constants";
import { applyGlory, gloryForLoss } from "./glory";

// ---------- ranks ----------

// tier 0 is the secret Peasant rank (Glory below 0)
export function rankName(tier: number): string {
  if (tier <= 0) return PEASANT.name;
  return RANKS[Math.min(tier, RANKS.length) - 1].name;
}

export function rankFloor(tier: number): number {
  if (tier <= 0) return PEASANT.floor;
  return RANKS[Math.min(tier, RANKS.length) - 1].floor;
}

// "I" to "V", and "P" for Peasant
export function rankNumeral(tier: number): string {
  if (tier <= 0) return "P";
  return ["I", "II", "III", "IV", "V"][Math.min(tier, RANKS.length) - 1];
}

// the highest rank this much glory reaches. under 0 is Peasant, then Recruit up to Gladiator
export function tierForGlory(glory: number): number {
  if (glory < 0) return PEASANT.tier;
  let tier = 1;
  for (const r of RANKS) if (glory >= r.floor) tier = r.tier;
  return tier;
}

// Glory still needed, to one decimal. Glory itself is kept to one decimal, but float math can
// leave 250 - 191.2 = 58.80000000000001, which rounding up would show as 58.9. so the float noise
// is rounded off first, then it rounds up to the next tenth
export function gloryToGo(gap: number): number {
  return Math.max(Math.ceil(Math.round(gap * 1000) / 100) / 10, 0);
}

// how close you are to the next rank, for the rank bar and "2 to Gladiator".
// legends have nowhere left to go
export function progressToNext(glory: number, tier: number): { nextName: string | null; toGo: number; progress: number } {
  if (tier >= RANKS.length) return { nextName: null, toGo: 0, progress: 1 };
  // a Peasant gets back to Recruit at 0 Glory. the bar fills over the last 100
  if (tier <= 0) {
    return { nextName: rankName(1), toGo: gloryToGo(-glory), progress: Math.min(Math.max(1 + glory / 100, 0), 1) };
  }
  const floor = rankFloor(tier);
  const next = rankFloor(tier + 1);
  const progress = Math.min(Math.max((glory - floor) / (next - floor), 0), 1);
  return { nextName: rankName(tier + 1), toGo: gloryToGo(next - glory), progress };
}

export interface RankState {
  rankTier: number;
  onTheLine: boolean;
}

export type RankChange = "up" | "down" | "line" | "cleared" | null;

// where your rank ends up after a settled call (voided calls don't count).
// - climbing past a higher rank's floor ranks you up right away
// - a loss that leaves you under your rank's floor puts you on the line (you keep the rank)
// - a loss while you're already on the line drops you to whatever rank your glory is in
// - a win clears the line, even if you're still a little under the floor
export function nextRankState(state: RankState, gloryAfter: number, won: boolean): RankState & { change: RankChange } {
  const byGlory = tierForGlory(gloryAfter);

  if (byGlory > state.rankTier) return { rankTier: byGlory, onTheLine: false, change: "up" };

  if (won) {
    if (state.onTheLine) return { rankTier: state.rankTier, onTheLine: false, change: "cleared" };
    return { ...state, change: null };
  }

  // a loss
  if (state.onTheLine && byGlory < state.rankTier) return { rankTier: byGlory, onTheLine: false, change: "down" };
  if (gloryAfter < rankFloor(state.rankTier)) return { rankTier: state.rankTier, onTheLine: true, change: state.onTheLine ? null : "line" };
  return { ...state, change: null };
}

// for the "If you're right" box: would winning rank you up, or would losing drop you?
export function rankOutlook(
  user: { glory: number; rankTier: number; onTheLine: boolean },
  stake: number,
  gloryIfRight: number
): { upTo: string | null; dropTo: string | null } {
  const state = { rankTier: user.rankTier, onTheLine: user.onTheLine };
  const ifRight = nextRankState(state, applyGlory(user.glory, gloryIfRight), true);
  const ifWrong = nextRankState(state, applyGlory(user.glory, -gloryForLoss(stake)), false);
  return {
    upTo: ifRight.change === "up" ? rankName(ifRight.rankTier) : null,
    dropTo: ifWrong.change === "down" ? rankName(ifWrong.rankTier) : null,
  };
}

// ---------- multipliers ----------

// what a side returns for each token on it: the whole pot / everything on that side.
// pass "mine" to preview your own pick, which counts your stake in both.
// null when nobody's on that side yet (nothing to divide by)
export function sideMultiplier(positions: Position[], side: Side, mine?: { uid: string; stake: number }): number | null {
  const others = mine ? positions.filter((p) => p.uid !== mine.uid) : positions;
  const pot = others.reduce((sum, p) => sum + p.stake, 0) + (mine?.stake ?? 0);
  const onSide = others.filter((p) => p.side === side).reduce((sum, p) => sum + p.stake, 0) + (mine?.stake ?? 0);
  if (onSide === 0) return null;
  return pot / onSide;
}

// "3.0x return". one decimal is plenty
export function formatMultiplier(m: number): string {
  return `${m.toFixed(1)}x`;
}
