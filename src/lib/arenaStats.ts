import { ArenaMember, Payout, Position, Prediction, RankResult } from "./types";
import { START_GLORY } from "./constants";
import { Player, playerAfter, settle } from "./resolve";
import { statsAfter } from "./record";
import { isPush } from "./kinds";

// ---------- each arena keeps its own Glory and rank ----------

// what someone starts with in an arena: 100 Glory, Recruit, nothing played yet
export function newMember(uid: string, arenaId: string, joinedAt: number): ArenaMember {
  return {
    uid,
    arenaId,
    glory: START_GLORY,
    rankTier: 1,
    onTheLine: false,
    wins: 0,
    calls: 0,
    bestWin: 0,
    streak: 0,
    joinedAt,
  };
}

// the settle math works on a "player" (tokens plus Glory and rank). tokens belong to the person
// and everything else to the arena, so these put the two together and pull them apart again
export function asPlayer(tokens: number, member: ArenaMember): Player {
  return {
    tokens,
    glory: member.glory,
    wins: member.wins,
    calls: member.calls,
    rankTier: member.rankTier,
    onTheLine: member.onTheLine,
  };
}

export function memberFrom(member: ArenaMember, player: Player): ArenaMember {
  return {
    ...member,
    glory: player.glory,
    wins: player.wins,
    calls: player.calls,
    rankTier: player.rankTier,
    onTheLine: player.onTheLine,
  };
}

// ---------- working it all out again from history (the one-time migration) ----------

export type ReplayCall = Pick<Prediction, "id" | "status" | "outcome" | "selfGlory" | "resolvedAt"> & { positions: Position[] };

export interface ReplayResult {
  members: Map<string, ArenaMember>;
  // each settled pick's new result, by `${callId}/${uid}`
  picks: Map<string, { result: Payout; rankResult: RankResult }>;
  // a point on each person's Glory chart for every call that moved it
  points: { uid: string; callId: string; at: number; glory: number }[];
  // the best rank each person reached here, for their peakRank
  peaks: Map<string, number>;
}

// replays every settled call in an arena, oldest first, with today's settle() and rank rules,
// starting everyone at 100. it only ever starts from scratch, so running it twice gives the same thing.
// memberIds are who's in the arena now. anyone else who picked a side here left, so they get left: true
export function replayArena(arenaId: string, memberIds: string[], arenaCreatedAt: number, calls: ReplayCall[]): ReplayResult {
  const members = new Map<string, ArenaMember>();
  const peaks = new Map<string, number>();

  // when they joined: we never saved it, so it's their first pick here (or when the arena was made)
  const firstPick = new Map<string, number>();
  for (const call of calls) {
    for (const p of call.positions) firstPick.set(p.uid, Math.min(firstPick.get(p.uid) ?? Infinity, p.createdAt));
  }
  const memberOf = (uid: string) => {
    let m = members.get(uid);
    if (!m) {
      m = newMember(uid, arenaId, firstPick.get(uid) ?? arenaCreatedAt);
      if (!memberIds.includes(uid)) m.left = true;
      members.set(uid, m);
      peaks.set(uid, m.rankTier);
    }
    return m;
  };
  for (const uid of memberIds) memberOf(uid);

  // only calls that really settled count: not voids or pushes (or "none", the old push)
  const settled = calls
    .filter((c) => (c.status === "resolved" || c.status === "disputed") && c.outcome && !isPush(c.outcome) && c.outcome !== "none")
    .sort((a, b) => (a.resolvedAt ?? 0) - (b.resolvedAt ?? 0));

  const picks: ReplayResult["picks"] = new Map();
  const points: ReplayResult["points"] = [];

  for (const call of settled) {
    const payouts = settle(call.positions, call.outcome!, !!call.selfGlory);
    for (const payout of payouts) {
      const member = memberOf(payout.uid);
      // tokens aren't touched here, only Glory and rank
      const { player, rankResult } = playerAfter(asPlayer(0, member), payout, true);
      const stake = call.positions.find((p) => p.uid === payout.uid)?.stake ?? 0;
      const after = { ...memberFrom(member, player), ...statsAfter(member, payout, stake) };
      members.set(payout.uid, after);
      peaks.set(payout.uid, Math.max(peaks.get(payout.uid) ?? 1, after.rankTier));
      picks.set(`${call.id}/${payout.uid}`, { result: payout, rankResult: rankResult! });
      if (after.glory !== member.glory) points.push({ uid: payout.uid, callId: call.id, at: call.resolvedAt ?? 0, glory: after.glory });
    }
  }

  return { members, picks, points, peaks };
}
