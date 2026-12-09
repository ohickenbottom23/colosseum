import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { Position, Prediction, User } from "./types";
import {
  gloryForWin,
  gloryForLoss,
  applyGlory,
  leaderboardScore,
  rankPlayers,
} from "./glory";
import { newMember, asPlayer, memberFrom, replayArena, ReplayCall } from "./arenaStats";
import { dailyGrant, tokensToCollect, canWatchAd, splitPot, isValidTimeZone, localDate, pickTimeZone } from "./tokens";
import {
  canCreate,
  canTakeSide,
  picksCloseAt,
  hasNoTakers,
  resolveWindowExpired,
  settle,
  refundAll,
  tallyVotes,
  canResolve,
  applyPayout,
  sweepDecision,
  canDelete,
  deletePayouts,
  previewIfRight,
  isEarly,
  tokensOnly,
} from "./resolve";
import { gifFromGiphy, isGiphyUrl, validateGifSearch } from "./gifs";
import { chatPhotoSize, fitInside, photoPath } from "./photos";
import { deadlineFromPreset, validateNewCall, NewCall, closeTimeFor, validateCloseTime } from "./calls";
import { validateArenaName, isMember, canJoinArena, canMakeArena, canLeaveArena, canRemoveMember, ownerAfterLeaving, defaultArena } from "./arenas";
import { REACTIONS, isReactionType, reactionId, reactionChips } from "./reactions";
import { validateMessage, dayLabel, joinNames, memberLine, mentionQuery, mentionMatches, insertMention, mentionsIn, validMentions, splitMentions, mentionText } from "./chat";
import { canDispute, openingVotes, canVote, voteIsOver, disputeResult, payoutsAfterFlip, redoResult } from "./disputes";
import { playerAfter, Player } from "./resolve";
import { buildPreview, previewPot, previewSides, previewSummary, settlesLabel } from "./previews";
import { statsAfter, statsFromHistory, statsAfterFlip, settledText, onTheLineText, rankUpText, rankDownText } from "./record";
import { errorText, resultLine, settleSummary, shortTime, statusLine } from "../format";
import { tierForGlory, rankName, rankNumeral, gloryToGo, progressToNext, nextRankState, rankOutlook, sideMultiplier, formatMultiplier } from "./ranks";

// little helpers so tests are shorter
const pos = (uid: string, side: string, stake: number): Position => ({
  uid,
  predictionId: "p1",
  arenaId: "a1",
  side,
  stake,
  createdAt: 0,
});

const DAY = 24 * 60 * 60 * 1000;

const makePrediction = (overrides: Partial<Prediction> = {}): Prediction => ({
  id: "p1",
  text: "Owen hits the gym 4 times this week",
  creatorId: "maya",
  subjectId: "owen",
  subjectLabel: null,
  arenaId: "a1",
  deadline: 10 * DAY,
  status: "open",
  outcome: null,
  voidReason: null,
  createdAt: 0,
  resolvedAt: null,
  ...overrides,
});

// a person with their numbers in one arena, the way the settle math sees them
type TestPlayer = User & Player;
const makeUser = (overrides: Partial<TestPlayer> = {}): TestPlayer => ({
  uid: "jake",
  displayName: "Jake",
  photoURL: null,
  glory: 100,
  tokens: 50,
  wins: 0,
  calls: 0,
  missedResolves: 0,
  overruled: 0,
  arenaIds: ["a1"],
  lastGrantDate: "2026-11-19",
  timeZone: "America/Chicago",
  timeZoneChangedAt: 0,
  rankTier: 1,
  onTheLine: false,
  createdAt: 0,
  ...overrides,
});

describe("glory", () => {
  it("a win is 1.2 per token won off the other side, up to your own stake, never over 120", () => {
    expect(gloryForWin(50, 50)).toBe(60);
    expect(gloryForWin(10, 50)).toBe(12); // only won 10 off them
    expect(gloryForWin(200, 50)).toBe(60); // won more than you put in, still capped at your stake
    expect(gloryForWin(500, 500)).toBe(120); // never over 120
    expect(gloryForWin(0, 50)).toBe(0); // nobody on the other side
  });

  it("a loss is 15 per 50 staked, capped at 30", () => {
    expect(gloryForLoss(50)).toBe(15);
    expect(gloryForLoss(10)).toBe(3);
    expect(gloryForLoss(100)).toBe(30);
    expect(gloryForLoss(500)).toBe(30);
  });

  it("tiny stakes still cost something when you lose", () => {
    expect(gloryForLoss(4)).toBe(1.2);
    expect(gloryForLoss(1)).toBe(0.3);
  });

  it("glory has no floor, it can go under 100 and under 0", () => {
    expect(applyGlory(102, -5)).toBe(97);
    expect(applyGlory(100, -5)).toBe(95);
    expect(applyGlory(3, -8.4)).toBe(-5.4);
    expect(applyGlory(-20, -10)).toBe(-30);
    expect(applyGlory(100, 12)).toBe(112);
  });

  it("leaderboard puts a proven player above a lucky new one", () => {
    const newGuy = leaderboardScore({ glory: 102, wins: 1, calls: 1 });
    const veteran = leaderboardScore({ glory: 140, wins: 35, calls: 50 });
    expect(veteran).toBeGreaterThan(newGuy);
  });
});

describe("tokens", () => {
  it("daily grant only happens once a day", () => {
    expect(dailyGrant(20, "2026-11-20", "2026-11-20")).toBe(20);
    expect(dailyGrant(20, "2026-11-19", "2026-11-20")).toBe(70);
  });

  it("daily grant stops at the cap", () => {
    expect(dailyGrant(180, "2026-11-19", "2026-11-20")).toBe(200);
    expect(dailyGrant(300, "2026-11-19", "2026-11-20")).toBe(300);
  });

  it("Collect gives today's 50, only up to 200, and nothing twice in a day", () => {
    expect(tokensToCollect(20, "2026-11-19", "2026-11-20")).toBe(50);
    expect(tokensToCollect(180, "2026-11-19", "2026-11-20")).toBe(20); // only up to 200
    expect(tokensToCollect(200, "2026-11-19", "2026-11-20")).toBe(0);
    expect(tokensToCollect(260, "2026-11-19", "2026-11-20")).toBe(0);
    expect(tokensToCollect(20, "2026-11-20", "2026-11-20")).toBe(0); // already collected today
  });

  it("one ad a day", () => {
    expect(canWatchAd(undefined, "2026-11-20")).toBe(true); // never watched one
    expect(canWatchAd("2026-11-19", "2026-11-20")).toBe(true);
    expect(canWatchAd("2026-11-20", "2026-11-20")).toBe(false);
  });

  it("missed days don't add up", () => {
    // last collected a week ago: still just today's 50
    expect(tokensToCollect(0, "2026-11-13", "2026-11-20")).toBe(50);
  });

  it("winning can take you past 200, only the daily tokens stop there", () => {
    const returns = splitPot([pos("a", "yes", 190), pos("b", "no", 100)], "yes");
    expect(190 - 190 + returns.get("a")!).toBe(290); // they had 190, staked it all, and got 290 back
  });

  it("winners split the losers pot by how much they staked", () => {
    const positions = [pos("a", "yes", 10), pos("b", "yes", 30), pos("c", "no", 20), pos("d", "no", 20)];
    const returns = splitPot(positions, "yes");
    expect(returns.get("a")).toBe(20);
    expect(returns.get("b")).toBe(60);
    expect(returns.get("c")).toBe(0);
    expect(returns.get("d")).toBe(0);
  });

  it("if nobody picked the right side everybody loses their stake", () => {
    const positions = [pos("a", "no", 10), pos("b", "no", 30)];
    const returns = splitPot(positions, "yes");
    expect(returns.get("a")).toBe(0);
    expect(returns.get("b")).toBe(0);
  });

  it("never pays out more than was put in", () => {
    const positions = [pos("a", "yes", 1), pos("b", "yes", 1), pos("c", "yes", 1), pos("d", "no", 10)];
    const returns = splitPot(positions, "yes");
    const paidOut = [...returns.values()].reduce((s, x) => s + x, 0);
    expect(paidOut).toBeLessThanOrEqual(13);
  });
});

describe("creating and joining", () => {
  it("you can't make a call about yourself", () => {
    expect(canCreate("owen", "owen")).toBe(false);
    expect(canCreate("maya", "owen")).toBe(true);
    expect(canCreate("maya", null)).toBe(true);
  });

  it("blocks bad joins", () => {
    const p = makePrediction();
    const u = makeUser();
    expect(canTakeSide(p, u, 10, false, DAY)).toBeNull();
    expect(canTakeSide(p, u, 10, true, DAY)).toBe("You already picked a side");
    expect(canTakeSide(p, u, 0, false, DAY)).toBe("Stake has to be at least 1 token");
    expect(canTakeSide(p, u, 2.5, false, DAY)).toBe("Stake has to be at least 1 token");
    expect(canTakeSide(p, u, 51, false, DAY)).toBe("You don't have enough tokens");
    expect(canTakeSide(p, u, 10, false, 11 * DAY)).toBe("Picks are closed for this call");
  });

  it("picks close halfway between posting and the deadline", () => {
    // posted at 0, deadline at 10 days, so picks close at 5 days
    const p = makePrediction();
    const u = makeUser();
    expect(picksCloseAt(p)).toBe(5 * DAY);
    expect(canTakeSide(p, u, 10, false, 5 * DAY - 1)).toBeNull();
    expect(canTakeSide(p, u, 10, false, 5 * DAY)).toBe("Picks are closed for this call");
    expect(canTakeSide(p, u, 10, false, 8 * DAY)).toBe("Picks are closed for this call");
  });

  it("halfway is measured from when the call was posted", () => {
    // posted at day 4, deadline at day 10, so picks close at day 7
    const p = makePrediction({ createdAt: 4 * DAY });
    expect(picksCloseAt(p)).toBe(7 * DAY);
    expect(canTakeSide(p, makeUser(), 10, false, 6 * DAY)).toBeNull();
    expect(canTakeSide(p, makeUser(), 10, false, 7 * DAY)).toBe("Picks are closed for this call");
  });

  it("the resolve window still starts at the deadline, not when picks close", () => {
    const p = makePrediction();
    expect(resolveWindowExpired(p, 5 * DAY + 49 * 60 * 60 * 1000)).toBe(false);
    expect(canResolve(p, "maya", 5 * DAY + 49 * 60 * 60 * 1000)).toBeNull();
  });

  it("the subject can take a side on a call about them", () => {
    const p = makePrediction();
    const owen = makeUser({ uid: "owen" });
    expect(canTakeSide(p, owen, 10, false, DAY)).toBeNull();
  });
});

describe("void rules", () => {
  it("voids when only the creator played", () => {
    const p = makePrediction();
    expect(hasNoTakers(p, [])).toBe(true);
    expect(hasNoTakers(p, [pos("maya", "yes", 10)])).toBe(true);
    expect(hasNoTakers(p, [pos("maya", "yes", 10), pos("jake", "no", 10)])).toBe(false);
  });

  it("one taker is enough even if the creator sat out", () => {
    const p = makePrediction();
    expect(hasNoTakers(p, [pos("jake", "no", 10)])).toBe(false);
  });

  it("resolve window closes 48 hours after the deadline", () => {
    const p = makePrediction({ status: "closed" });
    expect(resolveWindowExpired(p, 10 * DAY + 47 * 60 * 60 * 1000)).toBe(false);
    expect(resolveWindowExpired(p, 10 * DAY + 49 * 60 * 60 * 1000)).toBe(true);
  });

  it("refunds give everyone their stake back with no glory change", () => {
    const payouts = refundAll([pos("a", "yes", 10), pos("b", "no", 25)]);
    expect(payouts.map((x) => x.tokenChange)).toEqual([10, 25]);
    expect(payouts.every((x) => x.gloryChange === 0)).toBe(true);
  });
});

describe("full settle", () => {
  it("winning alone against three gets the most Glory a 50 stake can", () => {
    const positions = [pos("owen", "yes", 50), pos("maya", "no", 50), pos("jake", "no", 50), pos("sam", "no", 50)];
    const payouts = settle(positions, "yes");
    const owen = payouts.find((x) => x.uid === "owen")!;
    const maya = payouts.find((x) => x.uid === "maya")!;

    expect(owen.won).toBe(true);
    expect(owen.gloryChange).toBe(60);
    expect(owen.tokenChange).toBe(200);
    expect(maya.won).toBe(false);
    expect(maya.gloryChange).toBe(-15);
    expect(maya.tokenChange).toBe(0);
  });
});

describe("disputes", () => {
  it("majority wins, tie voids", () => {
    expect(tallyVotes(["yes", "yes", "no"])).toBe("yes");
    expect(tallyVotes(["no", "no", "yes"])).toBe("no");
    expect(tallyVotes(["yes", "no"])).toBe("void");
  });
});

describe("deadlines", () => {
  // Wednesday Nov 25 2026, 3pm local time
  const wed = new Date(2026, 10, 25, 15, 0);

  it("tonight is 11:59pm today", () => {
    expect(deadlineFromPreset("tonight", wed)).toBe(new Date(2026, 10, 25, 23, 59).getTime());
  });

  it("this week ends Sunday night", () => {
    expect(deadlineFromPreset("week", wed)).toBe(new Date(2026, 10, 29, 23, 59).getTime());
  });

  it("on a Sunday, this week is tonight", () => {
    const sun = new Date(2026, 10, 29, 10, 0);
    expect(deadlineFromPreset("week", sun)).toBe(new Date(2026, 10, 29, 23, 59).getTime());
  });

  it("this month ends on the last day, even across the year", () => {
    expect(deadlineFromPreset("month", wed)).toBe(new Date(2026, 10, 30, 23, 59).getTime());
    const dec = new Date(2026, 11, 3, 9, 0);
    expect(deadlineFromPreset("month", dec)).toBe(new Date(2026, 11, 31, 23, 59).getTime());
  });

  it("custom is 11:59pm on the picked date", () => {
    expect(deadlineFromPreset("custom", wed, "2026-12-05")).toBe(new Date(2026, 11, 5, 23, 59).getTime());
  });

  it("custom uses the time you pick, and 11:59pm when there isn't one", () => {
    expect(deadlineFromPreset("custom", wed, "2026-12-05", "18:30")).toBe(new Date(2026, 11, 5, 18, 30).getTime());
    expect(deadlineFromPreset("custom", wed, "2026-12-05", "00:00")).toBe(new Date(2026, 11, 5, 0, 0).getTime());
    expect(deadlineFromPreset("custom", wed, "2026-12-05", "")).toBe(new Date(2026, 11, 5, 23, 59).getTime());
  });
});

describe("making a call", () => {
  const now = 1000 * DAY;
  const good: NewCall = { text: "Owen hits the gym 4 times", subjectId: "owen", subjectLabel: null, deadline: now + DAY };

  it("a normal call is fine", () => {
    expect(validateNewCall(good, "maya", now)).toBeNull();
    expect(validateNewCall({ ...good, subjectId: null, subjectLabel: "the weather" }, "maya", now)).toBeNull();
  });

  it("a punishment is optional, up to 80 characters", () => {
    expect(validateNewCall({ ...good, punishment: "Loser buys the pizza" }, "maya", now)).toBeNull();
    expect(validateNewCall({ ...good, punishment: null }, "maya", now)).toBeNull();
    expect(validateNewCall({ ...good, punishment: "x".repeat(80) }, "maya", now)).toBeNull();
    expect(validateNewCall({ ...good, punishment: "x".repeat(81) }, "maya", now)).toBe("Keep the punishment under 80 characters");
  });

  it("needs some text, but not an essay", () => {
    expect(validateNewCall({ ...good, text: "   " }, "maya", now)).toBe("Write your call first");
    expect(validateNewCall({ ...good, text: "x".repeat(201) }, "maya", now)).toBe("Keep it under 200 characters");
  });

  it("has to be about exactly one thing", () => {
    expect(validateNewCall({ ...good, subjectId: null }, "maya", now)).toBe("Pick who or what it's about");
    expect(validateNewCall({ ...good, subjectLabel: "the weather" }, "maya", now)).toBe("Pick who or what it's about");
    expect(validateNewCall({ ...good, subjectId: null, subjectLabel: "  " }, "maya", now)).toBe("Pick who or what it's about");
  });

  it("you can't make a call about yourself", () => {
    expect(validateNewCall(good, "owen", now)).toBe("You can't make a call about yourself");
  });

  it("deadline has to be a little in the future, but not too far", () => {
    expect(validateNewCall({ ...good, deadline: now - DAY }, "maya", now)).toBe("The deadline has to be at least 10 minutes away");
    expect(validateNewCall({ ...good, deadline: now + 5 * 60 * 1000 }, "maya", now)).toBe("The deadline has to be at least 10 minutes away");
    expect(validateNewCall({ ...good, deadline: now + 400 * DAY }, "maya", now)).toBe("The deadline can't be more than a year away");
    expect(validateNewCall({ ...good, deadline: NaN }, "maya", now)).toBe("Pick a deadline");
  });
});

describe("settling a call", () => {
  const HOUR = 60 * 60 * 1000;
  const p = makePrediction(); // maya made it, deadline at 10 days

  it("only the creator can settle, after the deadline or early", () => {
    expect(canResolve(p, "maya", 10 * DAY + HOUR)).toBeNull();
    expect(canResolve(p, "jake", 10 * DAY + HOUR)).toBe("Only the person who made the call can settle it");
    expect(canResolve(p, "jake", 2 * DAY)).toBe("Only the person who made the call can settle it");
    // early: any time it's open, even while picks are still open
    expect(canResolve(p, "maya", 9 * DAY)).toBeNull();
    expect(canResolve(p, "maya", 1000)).toBeNull();
    expect(isEarly(p, 9 * DAY)).toBe(true);
    expect(isEarly(p, 10 * DAY)).toBe(false);
  });

  it("once it's settled early, nobody can pick a side anymore", () => {
    expect(canTakeSide({ ...p, status: "resolved", settledEarly: true }, makeUser(), 10, false, 1000)).toBe("This call isn't open anymore");
  });

  it("can't settle twice or after the 48 hours", () => {
    expect(canResolve({ ...p, status: "resolved" }, "maya", 10 * DAY + HOUR)).toBe("This call is already settled");
    expect(canResolve({ ...p, status: "void" }, "maya", 10 * DAY + HOUR)).toBe("This call is already settled");
    expect(canResolve(p, "maya", 10 * DAY + 49 * HOUR)).toBe("Too late, the 48 hours to settle this are up");
  });

  it("a win adds tokens, glory, a win, and a played call", () => {
    const after = applyPayout({ tokens: 10, glory: 100, wins: 2, calls: 5 }, { uid: "a", tokenChange: 40, gloryChange: 12, won: true });
    expect(after).toEqual({ tokens: 50, glory: 112, wins: 3, calls: 6 });
  });

  it("a loss counts as a played call and takes the whole loss off, even under 100", () => {
    const after = applyPayout({ tokens: 10, glory: 102, wins: 2, calls: 5 }, { uid: "a", tokenChange: 0, gloryChange: -5, won: false });
    expect(after).toEqual({ tokens: 10, glory: 97, wins: 2, calls: 6 });
    expect(applyPayout({ tokens: 0, glory: 2, wins: 0, calls: 1 }, { uid: "a", tokenChange: 0, gloryChange: -10, won: false }).glory).toBe(-8);
  });

  it("a refund gives tokens back but doesn't count as a played call", () => {
    const after = applyPayout({ tokens: 10, glory: 100, wins: 2, calls: 5 }, { uid: "a", tokenChange: 25, gloryChange: 0, won: false }, false);
    expect(after).toEqual({ tokens: 35, glory: 100, wins: 2, calls: 5 });
  });
});

describe("voiding on its own", () => {
  const HOUR = 60 * 60 * 1000;
  const p = makePrediction(); // maya made it, deadline at 10 days
  const joined = [pos("maya", "yes", 10), pos("jake", "no", 10)];

  it("leaves calls alone before the deadline", () => {
    expect(sweepDecision(p, [], 9 * DAY)).toBeNull();
  });

  it("voids right at the deadline if nobody but the creator joined", () => {
    expect(sweepDecision(p, [pos("maya", "yes", 10)], 10 * DAY + HOUR)).toBe("no_takers");
    expect(sweepDecision(p, [], 10 * DAY + HOUR)).toBe("no_takers");
  });

  it("gives the creator 48 hours, then voids", () => {
    expect(sweepDecision(p, joined, 10 * DAY + 47 * HOUR)).toBeNull();
    expect(sweepDecision(p, joined, 10 * DAY + 49 * HOUR)).toBe("not_resolved");
  });

  it("leaves settled calls alone", () => {
    expect(sweepDecision({ ...p, status: "resolved" }, joined, 10 * DAY + 49 * HOUR)).toBeNull();
  });
});

describe("timezones for the daily grant", () => {
  const WEEK = 7 * DAY;

  it("the same moment can be a different day in different places", () => {
    const t = Date.UTC(2026, 10, 24, 3, 0); // 3am UTC on Nov 24 is 9pm Nov 23 in Chicago
    expect(localDate(t, "UTC")).toBe("2026-11-24");
    expect(localDate(t, "America/Chicago")).toBe("2026-11-23");
  });

  it("handles daylight saving", () => {
    // 5:30am UTC on July 1 is 12:30am in Chicago in summer (it'd still be June 30 on winter time)
    expect(localDate(Date.UTC(2026, 6, 1, 5, 30), "America/Chicago")).toBe("2026-07-01");
  });

  it("knows real timezones from fake ones", () => {
    expect(isValidTimeZone("America/Chicago")).toBe(true);
    expect(isValidTimeZone("Mars/Base")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
    expect(isValidTimeZone(42)).toBe(false);
  });

  it("new players get their phone's timezone, or Central if it's missing or fake", () => {
    expect(pickTimeZone(null, "America/New_York", 0, 0)).toEqual({ timeZone: "America/New_York", changed: true });
    expect(pickTimeZone(null, undefined, 0, 0)).toEqual({ timeZone: "America/Chicago", changed: true });
    expect(pickTimeZone(null, "Mars/Base", 0, 0)).toEqual({ timeZone: "America/Chicago", changed: true });
  });

  it("keeps the saved one if the phone matches or sends junk", () => {
    expect(pickTimeZone("America/Denver", "America/Denver", 0, WEEK * 2)).toEqual({ timeZone: "America/Denver", changed: false });
    expect(pickTimeZone("America/Denver", "Mars/Base", 0, WEEK * 2)).toEqual({ timeZone: "America/Denver", changed: false });
  });

  it("only lets you switch once a week", () => {
    const changedAt = 10 * DAY;
    expect(pickTimeZone("America/Denver", "Pacific/Auckland", changedAt, changedAt + DAY)).toEqual({ timeZone: "America/Denver", changed: false });
    expect(pickTimeZone("America/Denver", "Pacific/Auckland", changedAt, changedAt + WEEK)).toEqual({ timeZone: "Pacific/Auckland", changed: true });
  });
});

describe("leaderboard order", () => {
  it("a proven player ranks above a lucky new one", () => {
    const lucky = makeUser({ uid: "lucky", glory: 112, wins: 1, calls: 1 }); // 112 * 6/11 = 61
    const proven = makeUser({ uid: "proven", glory: 140, wins: 30, calls: 40 }); // 140 * 35/50 = 98
    const { ranked } = rankPlayers([lucky, proven]);
    expect(ranked.map((r) => r.user.uid)).toEqual(["proven", "lucky"]);
    expect(ranked.map((r) => r.score)).toEqual([98, 61]);
  });

  it("people who haven't played go at the bottom, even below people who played and lost", () => {
    const fresh = makeUser({ uid: "fresh", glory: 100, wins: 0, calls: 0 }); // would score 50
    const lost = makeUser({ uid: "lost", glory: 100, wins: 0, calls: 10 }); // scores 25
    const { ranked, notPlayed } = rankPlayers([fresh, lost]);
    expect(ranked.map((r) => r.user.uid)).toEqual(["lost"]);
    expect(ranked[0].rank).toBe(1);
    expect(notPlayed.map((u) => u.uid)).toEqual(["fresh"]);
  });

  it("ties on score go to more glory, then more calls", () => {
    // all three score 50
    const played = makeUser({ uid: "played", glory: 100, wins: 5, calls: 10 });
    const richer = makeUser({ uid: "richer", glory: 125, wins: 3, calls: 10 }); // 125 * 8/20 = 50
    const more = makeUser({ uid: "more", glory: 100, wins: 15, calls: 30 }); // 100 * 20/40 = 50
    const { ranked } = rankPlayers([played, more, richer]);
    expect(ranked.map((r) => r.user.uid)).toEqual(["richer", "more", "played"]);
  });

  it("tied scores share a rank", () => {
    const a = makeUser({ uid: "a", glory: 140, wins: 30, calls: 40 }); // 98
    const b = makeUser({ uid: "b", glory: 100, wins: 15, calls: 30 }); // 50
    const c = makeUser({ uid: "c", glory: 100, wins: 5, calls: 10 }); // 50
    const d = makeUser({ uid: "d", glory: 100, wins: 0, calls: 10 }); // 25
    expect(rankPlayers([d, c, b, a]).ranked.map((r) => r.rank)).toEqual([1, 2, 2, 4]);
  });

  it("an empty leaderboard is fine", () => {
    expect(rankPlayers([])).toEqual({ ranked: [], notPlayed: [] });
  });
});

describe("the subject taking a call down", () => {
  const p = makePrediction(); // maya made it, it's about owen

  it("only the person it's about can take it down", () => {
    expect(canDelete(p, "owen")).toBeNull();
    expect(canDelete(p, "maya")).toBe("Only the person this call is about can take it down");
    expect(canDelete(p, "jake")).toBe("Only the person this call is about can take it down");
  });

  it("calls about a label like the weather can't be taken down", () => {
    const weather = makePrediction({ subjectId: null, subjectLabel: "the weather" });
    expect(canDelete(weather, "owen")).toBe("Only the person this call is about can take it down");
    expect(canDelete(weather, "maya")).toBe("Only the person this call is about can take it down");
  });

  it("can't take down a call that's already over", () => {
    expect(canDelete({ ...p, status: "resolved" }, "owen")).toBe("This call is already over");
    expect(canDelete({ ...p, status: "void" }, "owen")).toBe("This call is already over");
  });

  it("everyone gets their stake back except the subject", () => {
    const payouts = deletePayouts([pos("owen", "no", 30), pos("maya", "yes", 10), pos("jake", "no", 25)], "owen");
    expect(payouts.map((x) => [x.uid, x.tokenChange])).toEqual([["owen", 0], ["maya", 10], ["jake", 25]]);
    expect(payouts.every((x) => x.gloryChange === 0 && !x.won)).toBe(true);
  });
});

describe("what you'd get if you're right", () => {
  const picks = [pos("maya", "yes", 10), pos("jake", "no", 30)];

  it("matches what settling would really pay you", () => {
    const preview = previewIfRight(picks, "owen", "yes", 20);
    const real = settle([...picks, pos("owen", "yes", 20)], "yes").find((x) => x.uid === "owen")!;
    expect(preview).toEqual(real);
    // stake back plus 2/3 of jake's 30, and 1.2 Glory for each of those 20 tokens
    expect(preview.tokenChange).toBe(40);
    expect(preview.gloryChange).toBe(24);
  });

  it("going against everyone pays more glory than going with them", () => {
    const withCrowd = previewIfRight(picks, "owen", "no", 20);
    const alone = previewIfRight([pos("maya", "yes", 10), pos("jake", "yes", 30)], "owen", "no", 20);
    expect(alone.gloryChange).toBeGreaterThan(withCrowd.gloryChange);
  });

  it("with nobody on the other side, you just get your stake back", () => {
    expect(previewIfRight([pos("maya", "yes", 10)], "owen", "yes", 20).tokenChange).toBe(20);
  });
});

describe("arenas", () => {
  it("needs a name, but not a long one", () => {
    expect(validateArenaName("Third Floor")).toBeNull();
    expect(validateArenaName("   ")).toBe("Give your arena a name");
    expect(validateArenaName("x".repeat(31))).toBe("Keep the name under 30 characters");
  });

  it("knows who's in it", () => {
    const arena = { memberIds: ["maya", "jake"] };
    expect(isMember(arena, "maya")).toBe(true);
    expect(isMember(arena, "sam")).toBe(false);
  });

  it("joining twice is fine, joining a full arena isn't", () => {
    expect(canJoinArena({ memberIds: ["maya"] }, "maya", ["a1"])).toBeNull();
    expect(canJoinArena({ memberIds: ["maya"] }, "jake", [])).toBeNull();
    const full = { memberIds: Array.from({ length: 50 }, (_, i) => `p${i}`) };
    expect(canJoinArena(full, "jake", [])).toBe("This arena is full");
    expect(canJoinArena(full, "p3", ["a1"])).toBeNull();
  });

  it("you can be in up to 30 arenas", () => {
    const thirty = Array.from({ length: 30 }, (_, i) => `a${i}`);
    expect(canMakeArena(thirty.slice(1))).toBeNull();
    expect(canMakeArena(thirty)).toBe("You're in too many arenas already");
    expect(canJoinArena({ memberIds: ["maya"] }, "jake", thirty)).toBe("You're in too many arenas already");
  });
});

describe("ranks", () => {
  it("each rank starts at its floor", () => {
    expect(tierForGlory(100)).toBe(1);
    expect(tierForGlory(149.9)).toBe(1);
    expect(tierForGlory(150)).toBe(2);
    expect(tierForGlory(250)).toBe(3);
    expect(tierForGlory(400)).toBe(4);
    expect(tierForGlory(600)).toBe(5);
    expect(tierForGlory(5000)).toBe(5);
    expect(rankName(2)).toBe("Gladiator");
  });

  it("Peasant is the secret rank under 0", () => {
    expect(tierForGlory(-0.1)).toBe(0);
    expect(tierForGlory(-500)).toBe(0);
    expect(tierForGlory(0)).toBe(1);
    expect(tierForGlory(99)).toBe(1);
    expect(rankName(0)).toBe("Peasant");
    expect(rankNumeral(0)).toBe("P");
    expect(rankNumeral(3)).toBe("III");
    expect(progressToNext(-25, 0)).toEqual({ nextName: "Recruit", toGo: 25, progress: 0.75 });
    expect(progressToNext(-300, 0).progress).toBe(0);
  });

  it("Glory to the next rank never shows 0.1 too much from float math", () => {
    expect(progressToNext(191.2, 2).toGo).toBe(58.8); // 250 - 191.2 is 58.80000000000001 in floats
    expect(progressToNext(268.4, 3).toGo).toBe(131.6);
    expect(progressToNext(335.8, 3).toGo).toBe(64.2);
    expect(progressToNext(-12.3, 0).toGo).toBe(12.3);
    expect(gloryToGo(58.80000000000001)).toBe(58.8);
    expect(gloryToGo(0.04)).toBe(0.1); // a real bit left still rounds up, so it never says 0 too soon
    expect(gloryToGo(-3)).toBe(0);
  });

  it("knows how far you are from the next rank", () => {
    expect(progressToNext(148, 1)).toEqual({ nextName: "Gladiator", toGo: 2, progress: 0.96 });
    expect(progressToNext(173, 2).nextName).toBe("Centurion");
    expect(progressToNext(173, 2).toGo).toBe(77);
    expect(progressToNext(700, 5)).toEqual({ nextName: null, toGo: 0, progress: 1 });
    // under your rank's floor (on the line) counts as no progress
    expect(progressToNext(146, 2).progress).toBe(0);
  });
});

describe("rank changes after a settled call", () => {
  const recruit = { rankTier: 1, onTheLine: false };
  const gladiator = { rankTier: 2, onTheLine: false };
  const gladiatorOnTheLine = { rankTier: 2, onTheLine: true };

  it("climbing past a floor ranks you up right away, even skipping a rank", () => {
    expect(nextRankState(recruit, 151, true)).toEqual({ rankTier: 2, onTheLine: false, change: "up" });
    expect(nextRankState(recruit, 260, true)).toEqual({ rankTier: 3, onTheLine: false, change: "up" });
  });

  it("a loss that takes you under your floor puts you on the line, but you keep the rank", () => {
    expect(nextRankState(gladiator, 146, false)).toEqual({ rankTier: 2, onTheLine: true, change: "line" });
  });

  it("a loss that keeps you over your floor changes nothing", () => {
    expect(nextRankState(gladiator, 160, false)).toEqual({ rankTier: 2, onTheLine: false, change: null });
  });

  it("the next loss while on the line drops you", () => {
    expect(nextRankState(gladiatorOnTheLine, 128, false)).toEqual({ rankTier: 1, onTheLine: false, change: "down" });
  });

  it("a big drop can skip ranks, you land in the rank your glory is in", () => {
    expect(nextRankState({ rankTier: 4, onTheLine: true }, 240, false)).toEqual({ rankTier: 2, onTheLine: false, change: "down" });
  });

  it("a win clears the line, even if you're still under the floor", () => {
    expect(nextRankState(gladiatorOnTheLine, 149, true)).toEqual({ rankTier: 2, onTheLine: false, change: "cleared" });
    expect(nextRankState(gladiatorOnTheLine, 155, true)).toEqual({ rankTier: 2, onTheLine: false, change: "cleared" });
  });

  it("after a win clears it, the next loss under the floor puts you back on the line instead of dropping you", () => {
    const cleared = nextRankState(gladiatorOnTheLine, 149, true);
    expect(nextRankState(cleared, 144, false).change).toBe("line");
  });

  it("recruits can be on the line now, since glory can go under 100", () => {
    expect(nextRankState(recruit, 100, false)).toEqual({ rankTier: 1, onTheLine: false, change: null });
    expect(nextRankState(recruit, 92, false)).toEqual({ rankTier: 1, onTheLine: true, change: "line" });
    // still over 0, so the next loss keeps them a Recruit on the line
    expect(nextRankState({ rankTier: 1, onTheLine: true }, 40, false)).toEqual({ rankTier: 1, onTheLine: true, change: null });
  });

  it("under 0 you drop to Peasant like any other rank: on the line first, then the next loss", () => {
    // a Recruit who isn't on the line goes on the line, even under 0
    expect(nextRankState(recruit, -6, false)).toEqual({ rankTier: 1, onTheLine: true, change: "line" });
    // already on the line: down to Peasant
    expect(nextRankState({ rankTier: 1, onTheLine: true }, -6, false)).toEqual({ rankTier: 0, onTheLine: false, change: "down" });
    // a big fall from higher up lands in Peasant too
    expect(nextRankState({ rankTier: 2, onTheLine: true }, -1, false)).toEqual({ rankTier: 0, onTheLine: false, change: "down" });
  });

  it("Peasants can't be on the line, and get back to Recruit at 0", () => {
    const peasant = { rankTier: 0, onTheLine: false };
    expect(nextRankState(peasant, -50, false)).toEqual({ rankTier: 0, onTheLine: false, change: null });
    expect(nextRankState(peasant, -3, true)).toEqual({ rankTier: 0, onTheLine: false, change: null });
    expect(nextRankState(peasant, 0, true)).toEqual({ rankTier: 1, onTheLine: false, change: "up" });
    expect(nextRankState(peasant, 160, true)).toEqual({ rankTier: 2, onTheLine: false, change: "up" });
  });

  it("the If you're right box knows when you'd rank up or drop", () => {
    // 148 glory, a 50 token win worth 10 would take you to 158: Gladiator
    expect(rankOutlook({ glory: 148, rankTier: 1, onTheLine: false }, 50, 10)).toEqual({ upTo: "Gladiator", dropTo: null });
    // on the line at 146, losing 50 tokens costs 25 glory: you'd drop to Recruit
    expect(rankOutlook({ glory: 146, rankTier: 2, onTheLine: true }, 50, 14)).toEqual({ upTo: null, dropTo: "Recruit" });
    // nothing changes either way
    expect(rankOutlook({ glory: 200, rankTier: 2, onTheLine: false }, 10, 2)).toEqual({ upTo: null, dropTo: null });
  });
});

describe("multipliers", () => {
  const picks = [pos("a", "yes", 30), pos("b", "yes", 20), pos("c", "no", 10)];

  it("is the whole pot over what's on that side", () => {
    expect(sideMultiplier(picks, "yes")).toBe(60 / 50);
    expect(sideMultiplier(picks, "no")).toBe(6);
    expect(formatMultiplier(60 / 50)).toBe("1.2x");
  });

  it("counts your stake when you preview a pick", () => {
    // adding 10 to no: pot 70, no side 20
    expect(sideMultiplier(picks, "no", { uid: "me", stake: 10 })).toBe(3.5);
    // adding 25 to yes: pot 85, yes side 75
    expect(sideMultiplier(picks, "yes", { uid: "me", stake: 25 })).toBeCloseTo(85 / 75);
  });

  it("nobody on a side yet means no multiplier, and alone on a side is 1.0x", () => {
    expect(sideMultiplier([pos("a", "yes", 10)], "no")).toBeNull();
    expect(sideMultiplier([pos("a", "yes", 10)], "yes")).toBe(1);
  });

  it("matches what settling really pays, give or take a token of rounding", () => {
    const cases = [
      { picks, me: 10, side: "no" as const },
      { picks, me: 25, side: "yes" as const },
      { picks: [pos("a", "no", 7), pos("b", "yes", 3), pos("c", "no", 11)], me: 13, side: "yes" as const },
      { picks: [pos("a", "no", 50)], me: 1, side: "yes" as const },
    ];
    for (const c of cases) {
      const m = sideMultiplier(c.picks, c.side, { uid: "me", stake: c.me })!;
      const real = settle([...c.picks, pos("me", c.side, c.me)], c.side).find((x) => x.uid === "me")!.tokenChange;
      expect(real).toBeLessThanOrEqual(c.me * m);
      expect(real).toBeGreaterThan(c.me * m - 1);
    }
  });
});

describe("leaving and removing", () => {
  const arena = { ownerId: "maya", memberIds: ["maya", "jake", "sam"] };

  it("anyone in it can leave", () => {
    expect(canLeaveArena(arena, "jake")).toBeNull();
    expect(canLeaveArena(arena, "maya")).toBeNull();
    expect(canLeaveArena(arena, "riley")).toBe("You're not in this arena");
  });

  it("only the owner can remove people, and not themselves", () => {
    expect(canRemoveMember(arena, "maya", "jake")).toBeNull();
    expect(canRemoveMember(arena, "jake", "sam")).toBe("Only the person who made the arena can remove people");
    expect(canRemoveMember(arena, "maya", "maya")).toBe("To take yourself out, leave the arena instead");
    expect(canRemoveMember(arena, "maya", "riley")).toBe("They're not in this arena");
  });

  it("if the owner leaves, whoever's been in longest takes over", () => {
    expect(ownerAfterLeaving(arena, "jake")).toBe("maya");
    expect(ownerAfterLeaving(arena, "maya")).toBe("jake");
    expect(ownerAfterLeaving({ ownerId: "maya", memberIds: ["maya"] }, "maya")).toBeNull();
  });

  it("someone the owner removed can't rejoin with the invite link", () => {
    const after = { memberIds: ["maya", "sam"], removedIds: ["jake"] };
    expect(canJoinArena(after, "jake", [])).toBe("You were removed from this arena");
    expect(canJoinArena(after, "riley", [])).toBeNull();
  });
});

describe("making a call with no tokens", () => {
  const p = makePrediction(); // maya made it
  const broke = makeUser({ uid: "maya", tokens: 0 });

  it("the creator can back their own call with 0, even when they're out of tokens", () => {
    expect(canTakeSide(p, broke, 0, false, DAY, true)).toBeNull();
    expect(canTakeSide(p, makeUser({ uid: "maya", tokens: 40 }), 0, false, DAY, true)).toBeNull();
  });

  it("the creator still can't put in more than they have, or part of a token", () => {
    expect(canTakeSide(p, broke, 5, false, DAY, true)).toBe("You don't have enough tokens");
    expect(canTakeSide(p, broke, -1, false, DAY, true)).toBe("Stake has to be a whole number of tokens");
    expect(canTakeSide(p, makeUser(), 2.5, false, DAY, true)).toBe("Stake has to be a whole number of tokens");
  });

  it("everyone else still has to put in at least 1", () => {
    expect(canTakeSide(p, makeUser({ uid: "jake" }), 0, false, DAY)).toBe("Stake has to be at least 1 token");
  });

  it("a 0 token winner doesn't break the split (no dividing by zero)", () => {
    const returns = splitPot([pos("maya", "yes", 0), pos("jake", "no", 20)], "yes");
    expect(returns.get("maya")).toBe(0);
    expect(returns.get("jake")).toBe(0);
  });

  it("a 0 token winner next to a real one: the real one gets the whole pot", () => {
    const returns = splitPot([pos("maya", "yes", 0), pos("sam", "yes", 10), pos("jake", "no", 20)], "yes");
    expect(returns.get("maya")).toBe(0);
    expect(returns.get("sam")).toBe(30);
  });

  it("no stake means no glory either way, but others still count it as a side", () => {
    const payouts = settle([pos("maya", "yes", 0), pos("jake", "no", 50)], "yes");
    const maya = payouts.find((x) => x.uid === "maya")!;
    const jake = payouts.find((x) => x.uid === "jake")!;
    expect(maya).toMatchObject({ tokenChange: 0, gloryChange: 0, won: true });
    expect(jake).toMatchObject({ tokenChange: 0, gloryChange: -15, won: false });
    expect(Number.isNaN(maya.tokenChange)).toBe(false);
  });
});

// what a loss costs, locked in for every way a call can end
describe("losing Glory", () => {
  it("a 1 vs 1 win is worth 4 losses", () => {
    expect(gloryForWin(50, 50) / gloryForLoss(50)).toBe(4);
    expect(gloryForWin(100, 100) / gloryForLoss(100)).toBe(4);
  });

  it("you always lose something if you put tokens in", () => {
    for (const stake of [1, 2, 3, 5, 10, 50, 100, 500]) expect(gloryForLoss(stake)).toBeGreaterThan(0);
    expect(gloryForLoss(0)).toBe(0); // 0 tokens wins and loses nothing
  });

  it("a normal settle takes the loss off the loser's Glory", () => {
    const positions = [pos("maya", "yes", 50), pos("ava", "yes", 50), pos("jake", "no", 50), pos("sam", "no", 50)];
    const payouts = settle(positions, "yes");
    expect(payouts.find((p) => p.uid === "jake")).toMatchObject({ won: false, gloryChange: -15 });
    expect(payouts.find((p) => p.uid === "sam")).toMatchObject({ won: false, gloryChange: -15 });
    // each winner takes half of the 100 on the other side: 50 x 1.2
    expect(payouts.find((p) => p.uid === "maya")).toMatchObject({ won: true, gloryChange: 60 });
    const jake = playerAfter(makeUser({ glory: 100, rankTier: 1, onTheLine: false }), payouts.find((p) => p.uid === "jake")!, true);
    expect(jake.player.glory).toBe(85);
    expect(jake.rankResult).toMatchObject({ gloryBefore: 100, gloryAfter: 85 });
  });

  it("a dispute that flips the result takes the win back and the loss off", () => {
    const positions = [pos("maya", "yes", 50), pos("jake", "no", 50), pos("sam", "no", 50)];
    const call = makePrediction({ status: "resolved", outcome: "yes" });
    const first = settle(positions, "yes"); // maya won
    const flipped = payoutsAfterFlip(positions, call); // the vote says NO
    const maya = makeUser({ glory: 100, rankTier: 1, onTheLine: false });
    const afterFirst = playerAfter(maya, first.find((p) => p.uid === "maya")!, true);
    expect(afterFirst.player.glory).toBe(160); // won 100 off them, capped at her 50: 50 x 1.2
    const redone = redoResult(afterFirst.player, { result: first.find((p) => p.uid === "maya")!, rankResult: afterFirst.rankResult! }, flipped.find((p) => p.uid === "maya")!);
    expect(redone.player.glory).toBe(85); // back to 100, then the 15 loss
    expect(redone.rankResult).toMatchObject({ gloryBefore: 100, gloryAfter: 85 });
    // jake and sam split maya's 50 on the flip: 25 each x 1.2
    expect(flipped.find((p) => p.uid === "jake")).toMatchObject({ won: true, gloryChange: 30 });
  });

  it("a multiple choice loss costs the same as any other", () => {
    const positions = [pos("maya", "a", 50), pos("jake", "b", 50), pos("sam", "c", 25)];
    const payouts = settle(positions, "a");
    expect(payouts.find((p) => p.uid === "jake")).toMatchObject({ won: false, gloryChange: -15 });
    expect(payouts.find((p) => p.uid === "sam")).toMatchObject({ won: false, gloryChange: -7.5 }); // half the stake, half the loss
    expect(payouts.find((p) => p.uid === "maya")).toMatchObject({ won: true, gloryChange: 60 }); // won all 75 off the others, capped at her 50
  });

  it("a pick on yourself counts like anyone's by default (selfGlory on)", () => {
    const positions = [pos("maya", "yes", 50), { ...pos("jake", "no", 50), onSelf: true }];
    const jake = settle(positions, "yes", true).find((p) => p.uid === "jake")!;
    expect(jake).toMatchObject({ won: false, gloryChange: -15, tokenChange: 0 });
    expect(jake.onSelf).toBeUndefined(); // not tokens only
    const after = playerAfter(makeUser({ glory: 120, tokens: 0, wins: 0, calls: 0, rankTier: 1, onTheLine: false }), jake, true);
    expect(after.player).toMatchObject({ glory: 105, calls: 1 });
    // and a win on yourself is a real win
    const won = settle(positions, "no", true).find((p) => p.uid === "jake")!;
    expect(won).toMatchObject({ won: true, gloryChange: 60 });
  });

  it("only tokens when the creator turned it off, or on calls from before it was a choice", () => {
    expect(tokensOnly({ selfGlory: false }, { onSelf: true })).toBe(true);
    expect(tokensOnly({}, { onSelf: true })).toBe(true); // older calls
    expect(tokensOnly({ selfGlory: true }, { onSelf: true })).toBe(false);
    expect(tokensOnly({ selfGlory: false }, { onSelf: false })).toBe(false);
  });

  it("a dispute flip keeps the call's setting", () => {
    const positions = [pos("maya", "yes", 50), { ...pos("jake", "no", 50), onSelf: true }];
    const on = payoutsAfterFlip(positions, makePrediction({ status: "resolved", outcome: "yes", selfGlory: true }));
    expect(on.find((p) => p.uid === "jake")).toMatchObject({ won: true, gloryChange: 60 });
    const off = payoutsAfterFlip(positions, makePrediction({ status: "resolved", outcome: "yes" }));
    expect(off.find((p) => p.uid === "jake")).toMatchObject({ won: true, gloryChange: 0, onSelf: true });
  });

  it("a pick on yourself with Glory turned off loses tokens but no Glory", () => {
    const positions = [pos("maya", "yes", 50), { ...pos("jake", "no", 50), onSelf: true }];
    const jake = settle(positions, "yes").find((p) => p.uid === "jake")!;
    expect(jake).toMatchObject({ won: false, gloryChange: 0, tokenChange: 0, onSelf: true });
    const after = playerAfter(makeUser({ glory: 120, tokens: 0, rankTier: 1, onTheLine: false }), jake, true);
    expect(after.player.glory).toBe(120);
  });
});

// the emulator never checks indexes, so a missing one only breaks the real app. Record's query for
// someone else's picks (uid == them, arenaId in your shared arenas) needs this one
describe("indexes", () => {
  it("someone else's Record has the index its picks query needs", () => {
    const { indexes } = JSON.parse(readFileSync("firestore.indexes.json", "utf8")) as {
      indexes: { collectionGroup: string; queryScope: string; fields: { fieldPath: string }[] }[];
    };
    const found = indexes.some(
      (i) => i.collectionGroup === "positions" && i.queryScope === "COLLECTION_GROUP" && i.fields.map((f) => f.fieldPath).join(",") === "uid,arenaId"
    );
    expect(found).toBe(true);
  });
});

describe("push", () => {
  it("is called PUSH on any kind of call", () => {
    expect(sideName({}, PUSH)).toBe("PUSH");
    expect(sideName({ kind: "multi", options: [{ id: "a", uid: null, label: "Ben" }] }, PUSH)).toBe("PUSH");
    expect(settleLabel({ kind: "overUnder", number: 4.5 }, PUSH)).toBe("Push");
  });

  it("the confirm step says nobody wins or loses", () => {
    const call = makePrediction();
    const positions = [pos("maya", "yes", 10), pos("jake", "no", 20)];
    expect(settleSummary(call, positions, PUSH, "maya", (u) => u)).toBe("Nobody wins or loses. Everyone gets their tokens back, and nobody's Glory moves.");
  });

  it("a push is disputed by naming the side that really won, on any kind", () => {
    const pushed = makePrediction({ status: "resolved", outcome: PUSH });
    expect(disputeSideFor(pushed, "no")).toBe("no");
    expect(disputeSideFor(pushed, "yes")).toBe("yes");
    expect(disputeSideFor(pushed, undefined)).toBeNull();
    expect(disputeSideFor(pushed, "maybe")).toBeNull();
    expect(openingVotes(pushed, "jake", "no")).toEqual({ maya: PUSH, jake: "no" });
    expect(flippedSide({ ...pushed, disputeSide: "no" })).toBe("no");
  });

  it("a vote that changes a push ends everyone where settling it that way would have", () => {
    const positions = [pos("maya", "yes", 10), pos("jake", "no", 20), pos("sam", "no", 10)];
    const start = makeUser({ glory: 120, tokens: 30, wins: 1, calls: 3, rankTier: 1, onTheLine: false });
    const refunds = refundAll(positions);
    const asNo = settle(positions, "no");
    for (const uid of ["maya", "jake", "sam"]) {
      const refund = refunds.find((p) => p.uid === uid)!;
      const afterPush = playerAfter(start, refund, false); // the push: tokens back, nothing else
      const redone = redoResult(afterPush.player, { result: refund, rankResult: null }, asNo.find((p) => p.uid === uid)!);
      const straight = playerAfter(start, asNo.find((p) => p.uid === uid)!, true);
      expect(redone.player).toEqual(straight.player);
      expect(redone.rankResult).toEqual(straight.rankResult);
    }
  });
});

describe("@ mentions", () => {
  const members = [
    { uid: "maya", name: "Maya" },
    { uid: "max", name: "Max" },
    { uid: "jake", name: "Jake" },
  ];

  it("knows when you're typing a mention", () => {
    expect(mentionQuery("hey @ma")).toBe("ma");
    expect(mentionQuery("@")).toBe("");
    expect(mentionQuery("hey @maya ")).toBeNull(); // done, there's a space after it
    expect(mentionQuery("email me at a@b")).toBeNull(); // an @ in the middle of a word isn't one
    expect(mentionQuery("no at sign")).toBeNull();
  });

  it("the picker shows matching members, never you", () => {
    expect(mentionMatches(members, "ma", "jake").map((m) => m.uid)).toEqual(["maya", "max"]);
    expect(mentionMatches(members, "", "maya").map((m) => m.uid)).toEqual(["max", "jake"]);
    expect(mentionMatches(members, "J", "maya").map((m) => m.uid)).toEqual(["jake"]);
  });

  it("picking one puts the name in", () => {
    expect(insertMention("hey @ma", " see you", "Maya")).toBe("hey @Maya  see you");
    expect(insertMention("@", "", "Jake")).toBe("@Jake ");
  });

  it("a message mentions the picked people still in the text, once each, never yourself, only members", () => {
    const picked = [{ uid: "maya", name: "Maya" }, { uid: "jake", name: "Jake" }, { uid: "maya", name: "Maya" }];
    expect(mentionsIn("@Maya you in?", picked, ["maya", "jake", "sam"], "sam")).toEqual(["maya"]); // Jake was deleted from the text
    expect(mentionsIn("@Maya @Jake", picked, ["maya", "jake", "sam"], "maya")).toEqual(["jake"]);
    expect(mentionsIn("@Maya @Jake", picked, ["jake"], "sam")).toEqual(["jake"]); // maya left the arena
  });

  it("the server checks a saved list the same way", () => {
    expect(validMentions(["maya", "maya", "jake", 5, "ghost"], ["maya", "jake"], "jake")).toEqual(["maya"]);
    expect(validMentions(Array.from({ length: 15 }, (_, i) => `u${i}`), Array.from({ length: 15 }, (_, i) => `u${i}`), "me")).toHaveLength(10);
  });

  it("splits a message so mentions can be highlighted", () => {
    expect(splitMentions("yo @Maya and @Jake!", ["Maya", "Jake"])).toEqual([
      { text: "yo ", mention: false },
      { text: "@Maya", mention: true },
      { text: " and ", mention: false },
      { text: "@Jake", mention: true },
      { text: "!", mention: false },
    ]);
    expect(splitMentions("no mentions", [])).toEqual([{ text: "no mentions", mention: false }]);
    expect(splitMentions("@Sam isn't mentioned", ["Maya"])).toEqual([{ text: "@Sam isn't mentioned", mention: false }]);
  });

  it("the bell says who and where", () => {
    expect(mentionText("Maya Lee", "Third Floor", "you coming tonight?")).toBe('Maya mentioned you in Third Floor: "you coming tonight?"');
    expect(mentionText("Maya", "Dorm", "x".repeat(100))).toBe(`Maya mentioned you in Dorm: "${"x".repeat(57)}..."`);
  });
});

describe("a win counts the tokens you won off the other side", () => {
  it("50 vs one person's 50: +60 and -15", () => {
    const payouts = settle([pos("maya", "yes", 50), pos("jake", "no", 50)], "no");
    expect(payouts.find((p) => p.uid === "jake")).toMatchObject({ won: true, gloryChange: 60 });
    expect(payouts.find((p) => p.uid === "maya")).toMatchObject({ won: false, gloryChange: -15 });
  });

  it("100 vs one person's 10: +12 and -3, not twice an even win", () => {
    const payouts = settle([pos("maya", "yes", 10), pos("jake", "no", 100)], "no");
    expect(payouts.find((p) => p.uid === "jake")).toMatchObject({ won: true, gloryChange: 12, tokenChange: 110 });
    expect(payouts.find((p) => p.uid === "maya")).toMatchObject({ won: false, gloryChange: -3 });
  });

  it("you and 4 others at 50 each vs one person's 50: you only get a fifth of theirs, +12", () => {
    const positions = [pos("me", "yes", 50), pos("a", "yes", 50), pos("b", "yes", 50), pos("c", "yes", 50), pos("d", "yes", 50), pos("jake", "no", 50)];
    expect(settle(positions, "yes").find((p) => p.uid === "me")).toMatchObject({ won: true, gloryChange: 12, tokenChange: 60 });
  });

  it("you alone with 50 vs 4 people at 50 each: +60, capped at your stake", () => {
    const positions = [pos("me", "yes", 50), pos("a", "no", 50), pos("b", "no", 50), pos("c", "no", 50), pos("d", "no", 50)];
    expect(settle(positions, "yes").find((p) => p.uid === "me")).toMatchObject({ won: true, gloryChange: 60, tokenChange: 250 });
  });

  it("you 50 + a friend's 5 vs one person's 100: you +60, your friend +6", () => {
    const payouts = settle([pos("me", "yes", 50), pos("friend", "yes", 5), pos("jake", "no", 100)], "yes");
    expect(payouts.find((p) => p.uid === "me")).toMatchObject({ won: true, gloryChange: 60 });
    expect(payouts.find((p) => p.uid === "friend")).toMatchObject({ won: true, gloryChange: 6 });
  });

  it("100 vs one person's 100: +120 and -30", () => {
    const payouts = settle([pos("maya", "yes", 100), pos("jake", "no", 100)], "no");
    expect(payouts.find((p) => p.uid === "jake")).toMatchObject({ won: true, gloryChange: 120 });
    expect(payouts.find((p) => p.uid === "maya")).toMatchObject({ won: false, gloryChange: -30 });
  });

  it("50 vs one person's 1: +1.2", () => {
    const payouts = settle([pos("maya", "yes", 1), pos("jake", "no", 50)], "no");
    expect(payouts.find((p) => p.uid === "jake")).toMatchObject({ won: true, gloryChange: 1.2 });
  });

  it("never more than 120, however much you won", () => {
    const payouts = settle([pos("maya", "yes", 500), pos("jake", "no", 500)], "no");
    expect(payouts.find((p) => p.uid === "jake")!.gloryChange).toBe(120);
    expect(payouts.find((p) => p.uid === "maya")!.gloryChange).toBe(-30);
  });

  it("on multiple choice, every other option's tokens count as the other side", () => {
    const positions = [pos("maya", "a", 100), pos("jake", "b", 15), pos("sam", "c", 5)];
    expect(settle(positions, "a").find((p) => p.uid === "maya")!.gloryChange).toBe(24); // won 20 x 1.2
  });

  it("losses still go by your own stake, so being wrong always costs something", () => {
    const payouts = settle([pos("maya", "yes", 10), pos("jake", "no", 100)], "yes");
    expect(payouts.find((p) => p.uid === "jake")).toMatchObject({ won: false, gloryChange: -30 });
    // everyone on the losing side, nobody on the winner: still a loss
    const allWrong = settle([pos("maya", "yes", 10), pos("jake", "yes", 20)], "no");
    expect(allWrong.find((p) => p.uid === "jake")!.gloryChange).toBe(-6);
  });

  it("the If you're right estimate uses the same rule", () => {
    expect(previewIfRight([pos("maya", "yes", 10)], "jake", "no", 100).gloryChange).toBe(12);
    expect(previewIfRight([], "jake", "no", 50).gloryChange).toBe(0); // nobody on the other side yet
  });
});

describe("default arena", () => {
  const dorm = { id: "dorm", memberIds: ["maya", "jake", "sam"], lastCallAt: 100 };
  const team = { id: "team", memberIds: ["maya", "nora"], lastCallAt: 500 };
  const solo = { id: "solo", memberIds: ["maya"], lastCallAt: 900 };

  it("starts on the arena you used last", () => {
    const picks = [
      { arenaId: "team", createdAt: 10 },
      { arenaId: "dorm", createdAt: 20 },
    ];
    expect(defaultArena([dorm, team, solo], picks)).toBe("dorm");
  });

  it("picks the most active arena when you haven't played", () => {
    expect(defaultArena([dorm, team, solo], [])).toBe("team");
    // no calls anywhere yet: the one with the most people
    expect(defaultArena([{ ...dorm, lastCallAt: undefined }, { ...team, lastCallAt: undefined }], [])).toBe("dorm");
  });

  it("never starts on an arena that's just you", () => {
    expect(defaultArena([dorm, solo], [{ arenaId: "solo", createdAt: 99 }])).toBe("dorm");
    expect(defaultArena([solo], [])).toBeNull();
  });

  it("skips arenas you've left", () => {
    expect(defaultArena([dorm, team], [{ arenaId: "gone", createdAt: 99 }, { arenaId: "team", createdAt: 1 }])).toBe("team");
  });
});

describe("disputing a settled call", () => {
  // maya made it and backed YES, jake and sam picked NO, maya settled it YES on day 10.
  // nora's in the arena too but didn't pick a side
  const settled = makePrediction({ status: "resolved", outcome: "yes", resolvedAt: 10 * DAY });
  const positions = [pos("maya", "yes", 20), pos("jake", "no", 10), pos("sam", "no", 30)];
  const members = ["maya", "jake", "sam", "nora"];

  it("anyone who picked a side can dispute it for 24 hours, once", () => {
    expect(canDispute(settled, "jake", true, 10 * DAY + 1000)).toBeNull();
    expect(canDispute(settled, "nora", false, 10 * DAY + 1000)).toBe("Only people who picked a side can dispute it");
    expect(canDispute(settled, "jake", true, 11 * DAY + 1)).toBe("The 24 hours to dispute this are up");
    expect(canDispute({ ...settled, status: "open" }, "jake", true, 10 * DAY)).toBe("Only a settled call can be disputed");
    expect(canDispute({ ...settled, status: "disputed" }, "sam", true, 10 * DAY)).toBe("This call is already being disputed");
    expect(canDispute({ ...settled, disputedAt: 10 * DAY }, "sam", true, 10 * DAY)).toBe("This call was already disputed once");
  });

  it("starts with the creator's result and the disputer's other side", () => {
    expect(openingVotes(settled, "jake")).toEqual({ maya: "yes", jake: "no" });
    // the creator disputing their own result is saying it went the other way
    expect(openingVotes(settled, "maya")).toEqual({ maya: "no" });
  });

  const voting = { ...settled, status: "disputed" as const, disputedAt: 10.5 * DAY, votes: openingVotes(settled, "jake") };

  it("everyone in the arena gets one vote, for 24 hours, even if they didn't pick a side", () => {
    expect(canVote(voting, "sam", true, 11 * DAY)).toBeNull();
    expect(canVote(voting, "nora", true, 11 * DAY)).toBeNull();
    expect(canVote(voting, "jake", true, 11 * DAY)).toBe("You already voted");
    expect(canVote(voting, "ben", false, 11 * DAY)).toBe("Only people in this arena can vote");
    expect(canVote(voting, "sam", true, 11.5 * DAY + 1)).toBe("Voting is over");
    expect(canVote(settled, "sam", true, 11 * DAY)).toBe("There's no vote on this call");
  });

  it("ends when the whole arena has voted or the time is up", () => {
    expect(voteIsOver({ ...voting, votes: { ...voting.votes, sam: "no" } }, members, 11 * DAY)).toBe(false); // nora's left
    expect(voteIsOver({ ...voting, votes: { ...voting.votes, sam: "no", nora: "yes" } }, members, 11 * DAY)).toBe(true);
    expect(voteIsOver(voting, members, 11.5 * DAY + 1)).toBe(true);
  });

  it("takes a majority to overturn, and a tie keeps the creator's result", () => {
    expect(disputeResult({ ...voting, votes: { maya: "yes", jake: "no", sam: "no" } })).toBe("flipped");
    expect(disputeResult({ ...voting, votes: { maya: "yes", jake: "no", sam: "yes" } })).toBe("upheld");
    expect(disputeResult(voting)).toBe("upheld"); // 1 to 1
    expect(disputeResult({ ...voting, votes: { maya: "yes", jake: "no", sam: "no", nora: "yes" } })).toBe("upheld");
  });

  // settle a call for everyone the way the server does, from the same starting numbers
  const start = makeUser({ glory: 140, tokens: 30, wins: 2, calls: 5, rankTier: 1, onTheLine: false });
  const settleAll = (payouts: ReturnType<typeof payoutsAfterFlip>) => new Map(payouts.map((p) => [p.uid, playerAfter(start, p, true)]));

  it("a flipped vote ends everyone up where settling it the other way would have", () => {
    const yesPayouts = payoutsAfterFlip(positions, { ...settled, outcome: "no" }); // how it was settled
    const noPayouts = payoutsAfterFlip(positions, settled); // what the vote says
    const first = settleAll(yesPayouts);
    const straightToNo = settleAll(noPayouts);
    for (const uid of ["maya", "jake", "sam"]) {
      const old = first.get(uid)!;
      const redone = redoResult(
        old.player,
        { result: yesPayouts.find((p) => p.uid === uid)!, rankResult: old.rankResult! },
        noPayouts.find((p) => p.uid === uid)!
      );
      expect(redone.player).toEqual(straightToNo.get(uid)!.player);
      expect(redone.rankResult).toEqual(straightToNo.get(uid)!.rankResult);
    }
  });

  it("a flip can take Glory under 0, and undoing a loss under 0 adds it all back", () => {
    const low = makeUser({ glory: 4, tokens: 0, wins: 0, calls: 0, rankTier: 1, onTheLine: true });
    const win = { uid: "jake", tokenChange: 20, gloryChange: 6, won: true };
    const loss = { uid: "jake", tokenChange: 0, gloryChange: -9, won: false };
    const first = playerAfter(low, win, true); // 10 Glory
    const redone = redoResult(first.player, { result: win, rankResult: first.rankResult! }, loss);
    // back to 4, then the loss: -5, and on the line already so down to Peasant
    expect(redone.player).toMatchObject({ glory: -5, rankTier: 0, onTheLine: false });

    // the other way: a loss that left them at -5 is undone in full, then the win applies
    const lost = playerAfter(low, loss, true);
    expect(lost.player.glory).toBe(-5);
    const backUp = redoResult(lost.player, { result: loss, rankResult: lost.rankResult! }, win);
    expect(backUp.player.glory).toBe(10);
  });

  it("puts a rank up back, but not if something else moved the rank since", () => {
    const winner = makeUser({ glory: 140, tokens: 0, rankTier: 1, onTheLine: false });
    const win = { uid: "jake", tokenChange: 40, gloryChange: 30, won: true };
    const after = playerAfter(winner, win, true); // 170 glory, ranked up to Gladiator
    expect(after.player.rankTier).toBe(2);
    const loss = { uid: "jake", tokenChange: 0, gloryChange: -10, won: false };

    const redone = redoResult(after.player, { result: win, rankResult: after.rankResult! }, loss);
    expect(redone.player).toMatchObject({ glory: 130, rankTier: 1, onTheLine: false, wins: 0, calls: 1 });

    // they ranked up again on another call since, so the rank stays where it is now
    const moved = { ...after.player, rankTier: 3 };
    expect(redoResult(moved, { result: win, rankResult: after.rankResult! }, loss).player.rankTier).toBe(3);
  });

  it("tokens already spent can't go below 0", () => {
    const win = { uid: "jake", tokenChange: 40, gloryChange: 30, won: true };
    const after = playerAfter(makeUser({ glory: 140, tokens: 0 }), win, true);
    const spent = { ...after.player, tokens: 5 }; // spent 35 of the 40 since
    const loss = { uid: "jake", tokenChange: 0, gloryChange: -10, won: false };
    expect(redoResult(spent, { result: win, rankResult: after.rankResult! }, loss).player.tokens).toBe(0);
  });
});

const OWEN_LOOK = { skin: "tan", hair: "short", hairColor: "#3B2618", eyes: "dot", mouth: "smile", shirt: "#F7F0E3", bg: "#5B8FC7", items: [] };

describe("public previews of shared calls", () => {
  const open = makePrediction({ text: "Owen hits the gym 4 times this week", subjectId: "owen" });
  const positions = [pos("maya", "yes", 10), pos("jake", "no", 5)];
  const users = new Map([
    ["owen", { displayName: "Owen Park", avatar: OWEN_LOOK }],
    ["maya", { displayName: "Maya Lee" }],
    ["jake", { displayName: "Jake Kim" }],
  ]);

  it("has the arena, the call, first names and faces, multipliers, and how many reactions", () => {
    expect(buildPreview(open, "Third Floor", positions, users, 3)).toEqual({
      arenaName: "Third Floor",
      text: "Owen hits the gym 4 times this week",
      subject: { uid: "owen", name: "Owen", avatar: OWEN_LOOK },
      subjectLabel: null,
      closesAt: 5 * DAY, // halfway, since this call was made before close times were a choice
      deadline: 10 * DAY,
      yes: { faces: [{ uid: "maya", name: "Maya", avatar: null }], total: 10, multiplier: 1.5 },
      no: { faces: [{ uid: "jake", name: "Jake", avatar: null }], total: 5, multiplier: 3 },
      reactions: 3,
    });
  });

  it("the link card's line has who it's about, the sides, the pot, and when it settles", () => {
    const preview = buildPreview(open, "Third Floor", positions, users, 3)!;
    // deadline is day 10 after the epoch: Jan 11 1970 in UTC, still Jan 10 in Central time
    expect(settlesLabel(10 * DAY)).toBe("Settles Sat, Jan 10");
    expect(previewSides(preview)).toEqual([
      { label: "YES", people: 1, total: 10 },
      { label: "NO", people: 1, total: 5 },
    ]);
    expect(previewPot(preview)).toBe(15);
    expect(previewSummary(preview)).toBe("About Owen · YES 1 · NO 1 · Pot 15 · Settles Sat, Jan 10");
    // older previews without a deadline just leave it off
    expect(previewSummary({ ...preview, deadline: undefined })).toBe("About Owen · YES 1 · NO 1 · Pot 15");
  });

  it("the link card names over/under and multiple choice sides their own way", () => {
    const ou = buildPreview({ ...open, kind: "overUnder", number: 4.5 }, "Third Floor", positions, users, 0)!;
    expect(previewSides(ou).map((s) => s.label)).toEqual(["OVER 4.5", "UNDER 4.5"]);
    const multi = buildPreview(
      { ...open, subjectId: null, kind: "multi", options: [{ id: "a", uid: null, label: "Ben" }, { id: "b", uid: null, label: "Sam" }] },
      "Third Floor",
      [pos("maya", "a", 10), pos("jake", "a", 5), pos("nora", "b", 20)],
      users,
      0
    )!;
    expect(previewSides(multi)).toEqual([
      { label: "Ben", people: 2, total: 15 },
      { label: "Sam", people: 1, total: 20 },
    ]);
  });

  it("has the punishment when there is one", () => {
    expect(buildPreview({ ...open, punishment: "Loser buys the pizza" }, "Third Floor", positions, users, 3)?.punishment).toBe("Loser buys the pizza");
    expect(buildPreview(open, "Third Floor", positions, users, 3)).not.toHaveProperty("punishment");
  });

  it("never has stakes, the creator, or anything anyone said", () => {
    const preview = JSON.stringify(buildPreview(open, "Third Floor", positions, users, 3));
    expect(preview).not.toContain("stake");
    expect(preview).not.toContain("creator");
    expect(preview).not.toContain("Lee"); // first names only
  });

  it("a call about a thing shows the label instead of a person", () => {
    const weather = { ...open, subjectId: null, subjectLabel: "the weather" };
    expect(buildPreview(weather, "Third Floor", [], users, 0)).toMatchObject({ subject: null, subjectLabel: "the weather" });
  });

  it("only open calls get one, not settled, disputed, voided, or taken down", () => {
    expect(buildPreview({ ...open, status: "resolved", outcome: "yes" }, "Third Floor", positions, users, 0)).toBeNull();
    expect(buildPreview({ ...open, status: "disputed" }, "Third Floor", positions, users, 0)).toBeNull();
    expect(buildPreview({ ...open, status: "void" }, "Third Floor", positions, users, 0)).toBeNull();
    expect(buildPreview({ ...open, text: "" }, "Third Floor", positions, users, 0)).toBeNull();
  });
});

describe("picking a side on a call about yourself", () => {
  // owen is who the call is about. he picks NO on himself, maya and jake pick YES, sam picks NO
  const self = { ...pos("owen", "no", 20), onSelf: true };
  const positions = [pos("maya", "yes", 30), pos("jake", "yes", 10), self, pos("sam", "no", 40)];
  const sameButNotSelf = positions.map((p) => ({ ...p, onSelf: undefined }));

  it("wins and loses tokens like anyone, but never Glory", () => {
    for (const outcome of ["yes", "no"] as const) {
      const owen = settle(positions, outcome).find((p) => p.uid === "owen")!;
      const asNormal = settle(sameButNotSelf, outcome).find((p) => p.uid === "owen")!;
      expect(owen.tokenChange).toBe(asNormal.tokenChange); // his tokens are in the pot like anyone's
      expect(owen.gloryChange).toBe(0);
      expect(owen.onSelf).toBe(true);
      expect(owen.won).toBe(outcome === "no");
    }
  });

  it("everyone else's Glory and tokens move exactly like normal", () => {
    for (const outcome of ["yes", "no"] as const) {
      const others = settle(positions, outcome).filter((p) => p.uid !== "owen");
      const asNormal = settle(sameButNotSelf, outcome).filter((p) => p.uid !== "owen");
      expect(others).toEqual(asNormal);
    }
  });

  it("doesn't touch Glory, wins, calls, or rank, only tokens", () => {
    const owen = makeUser({ uid: "owen", glory: 160, tokens: 30, wins: 4, calls: 9, rankTier: 2, onTheLine: true });
    // a loss while on the line would normally drop him a rank. not on himself
    const loss = { uid: "owen", tokenChange: 0, gloryChange: 0, won: false, onSelf: true };
    const after = playerAfter(owen, loss, true);
    expect(after.player).toEqual({ tokens: 30, glory: 160, wins: 4, calls: 9, rankTier: 2, onTheLine: true });
    // still gets a result screen, with nothing moving on it
    expect(after.rankResult).toEqual({ before: 2, after: 2, onTheLine: true, onTheLineBefore: true, gloryBefore: 160, gloryAfter: 160 });

    const win = { uid: "owen", tokenChange: 45, gloryChange: 0, won: true, onSelf: true };
    expect(playerAfter(owen, win, true).player).toMatchObject({ tokens: 75, glory: 160, wins: 4, calls: 9 });
  });

  it("a voided call refunds it like any other pick", () => {
    expect(refundAll([self])).toEqual([{ uid: "owen", tokenChange: 20, gloryChange: 0, won: false }]);
  });

  it("a dispute that flips it redoes only the tokens", () => {
    const owen = makeUser({ uid: "owen", glory: 160, tokens: 30, wins: 4, calls: 9, rankTier: 2, onTheLine: false });
    const asYes = settle(positions, "yes").find((p) => p.uid === "owen")!; // he lost
    const first = playerAfter(owen, asYes, true);
    const asNo = settle(positions, "no").find((p) => p.uid === "owen")!; // the vote says he won
    const redone = redoResult(first.player, { result: asYes, rankResult: first.rankResult! }, asNo);
    expect(redone.player).toEqual({ ...first.player, tokens: 30 + asNo.tokenChange });
  });

  it("the If you're right preview shows no Glory for yourself", () => {
    expect(previewIfRight([pos("maya", "yes", 30)], "owen", "no", 20, true).gloryChange).toBe(0);
    expect(previewIfRight([pos("maya", "yes", 30)], "owen", "no", 20).gloryChange).toBeGreaterThan(0);
  });

  it("shows on the public preview so people can see which side they took", () => {
    const users = new Map([["owen", { displayName: "Owen Park" }]]);
    const call = makePrediction({ text: "Owen goes to the gym", subjectId: "owen" });
    const preview = buildPreview(call, "Third Floor", [self], users, 0)!;
    expect(preview.no.faces).toEqual([{ uid: "owen", name: "Owen", avatar: null, onSelf: true }]);
  });
});

describe("when picks close", () => {
  const now = 1000 * DAY;
  const deadline = now + 4 * DAY;

  it("halfway, right before it settles, or a time you pick", () => {
    expect(closeTimeFor("halfway", now, deadline)).toBe(now + 2 * DAY);
    expect(closeTimeFor("before", now, deadline)).toBe(deadline);
    expect(closeTimeFor(now + DAY, now, deadline)).toBe(now + DAY);
  });

  it("can't close after the call settles, or before picks have had a few minutes", () => {
    expect(validateCloseTime(deadline, now, deadline)).toBeNull();
    expect(validateCloseTime(deadline + 1, now, deadline)).toBe("Picks can't close after the call settles");
    expect(validateCloseTime(now + 60 * 1000, now, deadline)).toBe("Picks have to stay open at least 5 minutes");
    expect(validateCloseTime(NaN, now, deadline)).toBe("Pick when picks close");
    // halfway on the shortest call (10 minutes) is still allowed
    expect(validateCloseTime(closeTimeFor("halfway", now, now + 10 * 60 * 1000), now, now + 10 * 60 * 1000)).toBeNull();
  });

  it("the call keeps the time it was posted with, and older calls close halfway", () => {
    expect(picksCloseAt(makePrediction({ createdAt: 0, deadline: 10 * DAY, closesAt: 9 * DAY }))).toBe(9 * DAY);
    expect(picksCloseAt(makePrediction({ createdAt: 0, deadline: 10 * DAY }))).toBe(5 * DAY);
  });
});

describe("info line wording (the same words everywhere)", () => {
  const HOUR = 60 * 60 * 1000;
  const call = makePrediction({ createdAt: 0, deadline: 3 * DAY, closesAt: DAY });

  it("short times", () => {
    expect(shortTime(13 * HOUR + 59 * 60 * 1000)).toBe("13h");
    expect(shortTime(DAY + 5 * HOUR)).toBe("1d");
    expect(shortTime(45 * 60 * 1000)).toBe("45m");
    expect(shortTime(10)).toBe("1m");
  });

  it("says where a call is at", () => {
    expect(statusLine(call, DAY, DAY - 13 * HOUR, "Maya Lee")).toBe("Picks close in 13h");
    expect(statusLine(call, DAY, 2 * DAY - HOUR, "Maya Lee")).toBe("Picks closed · settles in 1d");
    expect(statusLine(call, DAY, 3 * DAY + HOUR, "Maya Lee")).toBe("Waiting on Maya to settle");
    expect(statusLine({ ...call, status: "resolved", outcome: "no" }, DAY, 4 * DAY, "Maya Lee")).toBe("Settled · NO");
    expect(statusLine({ ...call, status: "resolved", outcome: "no", settledEarly: true }, DAY, 4 * DAY, "Maya Lee")).toBe("Settled early · NO");
  });

  it("results say Called it or Missed, with tokens as profit", () => {
    const won = { stake: 10, result: { tokenChange: 30, gloryChange: 12, won: true } };
    expect(resultLine(won, false)).toBe("Called it. +12 Glory, +20 tokens");
    expect(resultLine({ stake: 10, result: { tokenChange: 0, gloryChange: -5, won: false } }, false)).toBe("Missed. −5 Glory, −10 tokens");
    expect(resultLine({ ...won, result: { ...won.result, gloryChange: 0, onSelf: true } }, false)).toBe("Called it on yourself. +20 tokens");
  });
});

describe("record stats: best win and streak", () => {
  const start = { bestWin: 0, streak: 0 };
  const win = (tokenChange: number) => ({ won: true, tokenChange });
  const loss = { won: false, tokenChange: 0 };

  it("a win adds to the streak and can set a new best win (tokens come out ahead)", () => {
    expect(statsAfter(start, win(45), 20)).toEqual({ bestWin: 25, streak: 1 });
    expect(statsAfter({ bestWin: 25, streak: 1 }, win(30), 20)).toEqual({ bestWin: 25, streak: 2 });
  });

  it("a miss resets the streak but never the best win", () => {
    expect(statsAfter({ bestWin: 25, streak: 4 }, loss, 10)).toEqual({ bestWin: 25, streak: 0 });
  });

  it("picks on yourself don't count", () => {
    expect(statsAfter({ bestWin: 5, streak: 2 }, { ...win(100), onSelf: true }, 10)).toEqual({ bestWin: 5, streak: 2 });
    expect(statsAfter({ bestWin: 5, streak: 2 }, { ...loss, onSelf: true }, 10)).toEqual({ bestWin: 5, streak: 2 });
  });

  it("works it out from a whole history, oldest first", () => {
    const history = [
      { won: true, tokenChange: 60, stake: 20 },
      { won: false, tokenChange: 0, stake: 10 },
      { won: true, tokenChange: 15, stake: 10, onSelf: true },
      { won: true, tokenChange: 12, stake: 10 },
      { won: true, tokenChange: 30, stake: 20 },
    ];
    expect(statsFromHistory(history)).toEqual({ bestWin: 40, streak: 2 });
  });

  it("a dispute flip ends the streak or adds to it, and best win only goes up", () => {
    expect(statsAfterFlip({ bestWin: 10, streak: 3 }, { won: true }, loss, 10)).toEqual({ bestWin: 10, streak: 0 });
    expect(statsAfterFlip({ bestWin: 10, streak: 0 }, { won: false }, win(50), 10)).toEqual({ bestWin: 40, streak: 1 });
    expect(statsAfterFlip({ bestWin: 10, streak: 3 }, { won: true }, { ...loss, onSelf: true }, 10)).toEqual({ bestWin: 10, streak: 3 });
  });
});

describe("what the bell says", () => {
  it("only the important stuff, in plain words", () => {
    expect(settledText("Jake skips class", { won: true, tokenChange: 30 }, 10, 12)).toBe("Called it: Jake skips class · +12 Glory, +20 tokens");
    expect(settledText("Jake skips class", { won: false, tokenChange: 0 }, 10, -5)).toBe("Missed: Jake skips class · −5 Glory, −10 tokens");
    expect(settledText("Riley naps", { won: true, tokenChange: 50, onSelf: true }, 15, 0)).toBe("Called it on yourself: Riley naps · +35 tokens");
    // ranks are per arena, so rank notices name it
    expect(rankUpText(3, "Third Floor")).toBe("You ranked up to Centurion in Third Floor");
    expect(rankDownText(1, "Third Floor")).toBe("You dropped to Recruit in Third Floor");
    expect(onTheLineText(2, "Third Floor")).toBe("You're on the line in Third Floor. One more miss there drops you from Gladiator.");
  });
});

describe("results keep the side's multiplier", () => {
  it("so a record can show 1.8x on wins and misses", () => {
    const payouts = settle([pos("a", "yes", 20), pos("b", "no", 25)], "no");
    expect(payouts.find((p) => p.uid === "a")!.multiplier).toBeCloseTo(45 / 20);
    expect(payouts.find((p) => p.uid === "b")!.multiplier).toBeCloseTo(45 / 25);
  });
});

describe("reactions", () => {
  it("has the set, in order", () => {
    expect(REACTIONS.map((r) => r.label)).toEqual(["❤️", "😭", "😂", "🔥", "💀", "🧢", "👀", "No shot", "Lock it", "Cap"]);
    expect(isReactionType("fire")).toBe(true);
    expect(isReactionType("poop")).toBe(false);
  });

  it("one doc per person per reaction, so the rules know whose it is", () => {
    expect(reactionId("maya", "fire")).toBe("maya_fire");
  });

  it("chips: counts in the set's order, only ones someone used, and which are yours", () => {
    const reactions = [
      { uid: "maya", type: "cap" },
      { uid: "jake", type: "fire" },
      { uid: "riley", type: "fire" },
    ];
    expect(reactionChips(reactions, "riley")).toEqual([
      { type: "fire", label: "🔥", count: 2, mine: true },
      { type: "cap", label: "Cap", count: 1, mine: false },
    ]);
  });
});

describe("chat", () => {
  it("messages need some text, up to 500 characters", () => {
    expect(validateMessage("who's coming to the game")).toBeNull();
    expect(validateMessage("   ")).toBe("Write something first");
    expect(validateMessage("x".repeat(500))).toBeNull();
    expect(validateMessage("x".repeat(501))).toBe("Keep it under 500 characters");
  });

  it("day labels", () => {
    const now = new Date(2026, 10, 30, 15, 0).getTime();
    expect(dayLabel(new Date(2026, 10, 30, 9, 0).getTime(), now)).toBe("TODAY");
    expect(dayLabel(new Date(2026, 10, 29, 23, 0).getTime(), now)).toBe("YESTERDAY");
    expect(dayLabel(new Date(2026, 10, 26, 12, 0).getTime(), now)).toBe("THU, NOV 26");
  });

  it("who's in the chat, you last", () => {
    expect(memberLine(["Maya", "Jake", "Sam"])).toBe("Maya, Jake, Sam and you");
    expect(memberLine([])).toBe("Just you");
    expect(memberLine(["A", "B", "C", "D", "E"])).toBe("A, B, C, 2 others and you");
  });

  it("joins names", () => {
    expect(joinNames(["Riley"])).toBe("Riley");
    expect(joinNames(["Riley", "Ava"])).toBe("Riley and Ava");
    expect(joinNames(["Riley", "Ava", "Sam", "Jake"])).toBe("Riley, Ava and 2 others");
  });
});

describe("GIFs", () => {
  const item = {
    id: "abc123",
    title: "cat falls off couch",
    images: {
      fixed_width: { url: "https://media2.giphy.com/media/abc123/200w.gif", webp: "https://media2.giphy.com/media/abc123/200w.webp", width: "200", height: "150" },
      fixed_width_still: { url: "https://media2.giphy.com/media/abc123/200w_s.gif", width: "200", height: "150" },
    },
  };

  it("keeps what chat needs from a GIPHY result, preferring webp", () => {
    expect(gifFromGiphy(item)).toEqual({
      id: "abc123",
      url: "https://media2.giphy.com/media/abc123/200w.webp",
      still: "https://media2.giphy.com/media/abc123/200w_s.gif",
      width: 200,
      height: 150,
      title: "cat falls off couch",
    });
  });

  it("falls back to the gif when there's no webp", () => {
    const noWebp = { ...item, images: { ...item.images, fixed_width: { ...item.images.fixed_width, webp: undefined } } };
    expect(gifFromGiphy(noWebp)?.url).toBe("https://media2.giphy.com/media/abc123/200w.gif");
  });

  it("skips results that are missing pieces or aren't from GIPHY", () => {
    expect(gifFromGiphy({ ...item, id: undefined })).toBeNull();
    expect(gifFromGiphy({ ...item, images: { fixed_width: item.images.fixed_width } })).toBeNull();
    expect(gifFromGiphy({ ...item, images: { ...item.images, fixed_width: { url: "https://evil.com/x.gif", width: "200", height: "150" } } })).toBeNull();
    expect(gifFromGiphy({ ...item, images: { ...item.images, fixed_width: { ...item.images.fixed_width, height: "0" } } })).toBeNull();
  });

  it("only GIPHY image links count", () => {
    expect(isGiphyUrl("https://media.giphy.com/media/x/giphy.gif")).toBe(true);
    expect(isGiphyUrl("https://i.giphy.com/x.webp")).toBe(true);
    expect(isGiphyUrl("http://media.giphy.com/media/x/giphy.gif")).toBe(false);
    expect(isGiphyUrl("https://media.giphy.com.evil.com/x.gif")).toBe(false);
    expect(isGiphyUrl("https://evil.com/media.giphy.com/x.gif")).toBe(false);
  });

  it("searches can be empty (trending) but not too long", () => {
    expect(validateGifSearch("")).toBeNull();
    expect(validateGifSearch("no shot")).toBeNull();
    expect(validateGifSearch("x".repeat(51))).toBe("Keep it under 50 characters");
  });
});

describe("chat photos", () => {
  it("big photos shrink to fit inside 1600, keeping their shape", () => {
    expect(fitInside(4032, 3024)).toEqual({ width: 1600, height: 1200 });
    expect(fitInside(3024, 4032)).toEqual({ width: 1200, height: 1600 });
    expect(fitInside(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitInside(10000, 10)).toEqual({ width: 1600, height: 2 });
  });

  it("are stored under the arena and the sender", () => {
    expect(photoPath("third", "maya", "abc-123")).toBe("chat/third/maya/abc-123.jpg");
  });

  it("show at most 240 wide and 320 tall in the chat", () => {
    expect(chatPhotoSize(1600, 1200)).toEqual({ width: 240, height: 180 });
    expect(chatPhotoSize(1200, 1600)).toEqual({ width: 240, height: 320 });
    expect(chatPhotoSize(400, 1600)).toEqual({ width: 80, height: 320 });
    expect(chatPhotoSize(100, 80)).toEqual({ width: 100, height: 80 });
  });
});

describe("error messages", () => {
  // what the Firebase SDK throws: an Error with a code like "functions/internal"
  const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

  it("shows the server's own message as it is", () => {
    expect(errorText(fail("functions/failed-precondition", "Picks are closed [400]"))).toBe("Picks are closed");
  });

  it("explains a request that never got to the server (like a 403 from Cloud Run)", () => {
    expect(errorText(fail("functions/internal", "internal [0]"))).toBe(
      "Couldn't reach Colosseum. Check your connection and try again in a minute.",
    );
    expect(errorText(fail("functions/internal", "INTERNAL [500]"), "Couldn't save your vote")).not.toBe("INTERNAL");
  });

  it("explains other bare codes, and falls back when it doesn't know one", () => {
    expect(errorText(fail("functions/unauthenticated", "unauthenticated"))).toBe("You're signed out. Sign in again and try that.");
    expect(errorText(fail("functions/resource-exhausted", "resource-exhausted"), "Couldn't send that")).toBe("Couldn't send that");
  });

  it("uses the fallback for anything that isn't an error", () => {
    expect(errorText("nope", "Couldn't rename it")).toBe("Couldn't rename it");
  });
});

// ---------- avatars ----------
import { avatarFromUid, checkAvatar, gearForTier, peakRankAfter, randomAvatar, withoutPlusGear } from "./avatars";

describe("avatars", () => {
  const look = { skin: "tan", hair: "short", hairColor: "#3B2618", eyes: "dot", mouth: "smile", shirt: "#F7F0E3", bg: "#5B8FC7", items: [] as string[] };
  const free = { plusOwned: false, peakRank: 1 };

  it("a random new avatar is always a free one anybody can save", () => {
    for (let i = 0; i < 50; i++) {
      const a = randomAvatar();
      expect(a.items).toEqual([]);
      expect(checkAvatar(a, free)).toBeNull();
    }
  });

  it("the stand-in for someone without one is the same every time", () => {
    expect(avatarFromUid("maya")).toEqual(avatarFromUid("maya"));
    expect(checkAvatar(avatarFromUid("maya"), free)).toBeNull();
  });

  it("free gear is fine for everyone", () => {
    expect(checkAvatar({ ...look, items: ["headband"] }, free)).toBeNull();
    expect(checkAvatar({ ...look, items: ["beanie"] }, free)).toBeNull();
  });

  it("Plus gear needs Plus", () => {
    expect(checkAvatar({ ...look, items: ["shades"] }, free)).toBe("Shades needs Plus");
    expect(checkAvatar({ ...look, items: ["shades", "chain", "cap_back"] }, { plusOwned: true, peakRank: 1 })).toBeNull();
  });

  it("rank gear needs your best rank to have reached it, and Plus doesn't buy it", () => {
    expect(checkAvatar({ ...look, items: ["laurel"] }, { plusOwned: true, peakRank: 3 })).toBe("Laurel is earned by rank");
    expect(checkAvatar({ ...look, items: ["laurel"] }, { plusOwned: false, peakRank: 4 })).toBeNull();
    expect(checkAvatar({ ...look, items: ["ring"] }, { plusOwned: false, peakRank: 4 })).toBe("Gold ring is earned by rank");
    expect(checkAvatar({ ...look, items: ["ring", "laurel"] }, { plusOwned: false, peakRank: 5 })).toBeNull();
  });

  it("turns down junk, repeats, and two hats", () => {
    expect(checkAvatar(null, free)).not.toBeNull();
    expect(checkAvatar({ ...look, skin: "green" }, free)).toBe("Pick a skin tone");
    expect(checkAvatar({ ...look, bg: "#000000" }, free)).toBe("Pick a background");
    expect(checkAvatar({ ...look, items: ["crown"] }, free)).toBe("That gear isn't allowed");
    expect(checkAvatar({ ...look, items: ["beanie", "beanie"] }, free)).toBe("That gear isn't allowed");
    expect(checkAvatar({ ...look, items: ["beanie", "headband"] }, free)).toBe("Only one thing on your head at a time");
  });

  it("your best rank only goes up", () => {
    expect(peakRankAfter(undefined, 2)).toBe(2);
    expect(peakRankAfter(4, 2)).toBe(4);
    expect(peakRankAfter(4, 5)).toBe(5);
  });

  it("knows which gear each rank unlocks", () => {
    expect(gearForTier(4)?.id).toBe("laurel");
    expect(gearForTier(5)?.id).toBe("ring");
    expect(gearForTier(3)).toBeNull();
  });

  it("turning Plus off takes off only the Plus gear", () => {
    expect(withoutPlusGear({ ...look, items: ["shades", "laurel", "chain"] }).items).toEqual(["laurel"]);
  });
});

// ---------- Colosseum Plus ----------
import { freeCallComesBack, hasFreePlusCall, plusCallAccess, referrerFor } from "./plus";
import { freeCallBackText, gearUnlockedText } from "./record";

describe("Plus and the free Plus call", () => {
  it("everyone starts with one free Plus call, including players from before it existed", () => {
    expect(hasFreePlusCall({ freePlusCall: "unused" })).toBe(true);
    expect(hasFreePlusCall({})).toBe(true);
    expect(hasFreePlusCall({ freePlusCall: "call123" })).toBe(false);
  });

  it("Plus owners never use up the free call, free players use it once", () => {
    expect(plusCallAccess({ plusOwned: true, freePlusCall: "unused" })).toBe("plus");
    expect(plusCallAccess({ plusOwned: true, freePlusCall: "call123" })).toBe("plus");
    expect(plusCallAccess({ plusOwned: false, freePlusCall: "unused" })).toBe("free");
    expect(plusCallAccess({ plusOwned: false, freePlusCall: "call123" })).toBeNull();
  });

  it("the free call comes back when the call doesn't count, unless the creator didn't settle it", () => {
    const used = { usedFreePlusCall: true };
    expect(freeCallComesBack(used, "no_takers")).toBe(true);
    expect(freeCallComesBack(used, "subject_killed")).toBe(true);
    expect(freeCallComesBack(used, "member_left")).toBe(true);
    expect(freeCallComesBack(used, "didnt_happen")).toBe(true);
    expect(freeCallComesBack(used, "not_resolved")).toBe(false);
    expect(freeCallComesBack({}, "no_takers")).toBe(false);
  });

  it("a referral only counts for a real person who isn't you", () => {
    expect(referrerFor("new", "maya", true)).toBe("maya");
    expect(referrerFor("new", "maya", false)).toBeNull();
    expect(referrerFor("new", "new", true)).toBeNull();
    expect(referrerFor("new", "users/maya", true)).toBeNull();
    expect(referrerFor("new", 42, true)).toBeNull();
  });

  it("says what came back and what unlocked in the bell", () => {
    expect(freeCallBackText("no_takers")).toBe("Your free Plus call is back. Nobody took the other side, so it didn't count.");
    expect(gearUnlockedText(4, "Laurel")).toBe("You made Champion · The laurel is unlocked for your avatar");
  });
});

// ---------- over/under calls ----------
import { buildOptions, isHalfNumber, kindOf, PUSH, settleLabel, sideHint, sideName, sidesOf, stepNumber, validateKind } from "./kinds";
import { disputeSideFor, flippedSide, isValidVote } from "./disputes";
import { isAbout } from "./resolve";

describe("over/under calls", () => {
  const ou = makePrediction({ kind: "overUnder", number: 4.5 });

  it("older calls are yes/no", () => {
    expect(kindOf(makePrediction())).toBe("yesNo");
    expect(sideName(makePrediction(), "yes")).toBe("YES");
  });

  it("OVER is YES and UNDER is NO under the hood", () => {
    expect(sidesOf(ou)).toEqual(["yes", "no"]);
    expect(sideName(ou, "yes")).toBe("OVER");
    expect(sideName(ou, "no")).toBe("UNDER");
  });

  it("says what each side means with the number", () => {
    expect(sideHint(ou, "yes")).toBe("5 or more");
    expect(sideHint(ou, "no")).toBe("4 or fewer");
    expect(sideHint(makePrediction({ kind: "overUnder", number: 0.5 }), "no")).toBe("0 or fewer");
    expect(sideHint(makePrediction(), "yes")).toBeNull();
  });

  it("settle buttons say it went over or under", () => {
    expect(settleLabel(ou, "yes")).toBe("It went over");
    expect(settleLabel(ou, "no")).toBe("It went under");
    expect(settleLabel(makePrediction(), "yes")).toBe("It happened");
    expect(settleLabel(makePrediction(), "no")).toBe("It didn't");
  });

  it("the number always ends in .5, and the buttons keep it there", () => {
    expect(isHalfNumber(4.5)).toBe(true);
    expect(isHalfNumber(4)).toBe(false);
    expect(isHalfNumber(4.25)).toBe(false);
    expect(isHalfNumber(-0.5)).toBe(false);
    expect(isHalfNumber("4.5")).toBe(false);
    expect(stepNumber(4.5, 1)).toBe(5.5);
    expect(stepNumber(0.5, -1)).toBe(0.5);
    expect(isHalfNumber(stepNumber(stepNumber(2.5, -1), -1))).toBe(true);
  });

  it("checks the kind and number when it's made", () => {
    expect(validateKind("overUnder", 4.5, undefined, [])).toBeNull();
    expect(validateKind("overUnder", 4, undefined, [])).toBe("The number has to end in .5");
    expect(validateKind("yesNo", undefined, undefined, [])).toBeNull();
    expect(validateKind("poker", undefined, undefined, [])).toBe("Pick what kind of call it is");
  });

  it("settles and pays out exactly like yes/no", () => {
    const positions = [pos("maya", "yes", 10), pos("jake", "no", 30), pos("sam", "yes", 20)];
    expect(settle(positions, "yes")).toEqual(settle(positions, "yes"));
    const over = settle(positions, "yes");
    expect(over.find((p) => p.uid === "jake")!.tokenChange).toBe(0);
    expect(over.find((p) => p.uid === "maya")!.tokenChange).toBe(10 + 10);
  });

  it("a dispute on an over/under flips to the other side", () => {
    const settled = { ...ou, status: "resolved" as const, outcome: "yes", resolvedAt: 1 };
    expect(disputeSideFor(settled, "anything")).toBe("no");
    expect(openingVotes(settled, "jake", "no")).toEqual({ maya: "yes", jake: "no" });
  });
});

// ---------- multiple choice calls ----------

describe("multiple choice calls", () => {
  const options = [
    { id: "a", uid: "sam", label: "Sam" },
    { id: "b", uid: "ben", label: "Ben" },
    { id: "c", uid: null, label: "Nobody" },
  ];
  const multi = makePrediction({ kind: "multi", options, subjectId: null, subjectLabel: null });
  // maya (creator) a 10, jake a 30, riley b 15, ava c 10. pot 65
  const picks = [pos("maya", "a", 10), pos("jake", "a", 30), pos("riley", "b", 15), pos("ava", "c", 10)];

  it("the sides are its options, by name", () => {
    expect(sidesOf(multi)).toEqual(["a", "b", "c"]);
    expect(sideName(multi, "b")).toBe("Ben");
    expect(settleLabel(multi, "c")).toBe("Nobody");
  });

  it("everyone on the winning option splits the losers' tokens by stake", () => {
    const pay = settle(picks, "a");
    // losers' pot is 25. maya put in 10 of the 40 on a, jake 30
    expect(pay.find((p) => p.uid === "maya")!.tokenChange).toBe(10 + Math.floor((25 * 10) / 40));
    expect(pay.find((p) => p.uid === "jake")!.tokenChange).toBe(30 + Math.floor((25 * 30) / 40));
    expect(pay.find((p) => p.uid === "riley")!.tokenChange).toBe(0);
    expect(pay.find((p) => p.uid === "ava")!.tokenChange).toBe(0);
  });

  it("each option returns the whole pot over what's on it, and an empty one has none", () => {
    expect(formatMultiplier(sideMultiplier(picks, "a")!)).toBe("1.6x");
    expect(formatMultiplier(sideMultiplier(picks, "b")!)).toBe("4.3x");
    expect(formatMultiplier(sideMultiplier(picks, "c")!)).toBe("6.5x");
    expect(sideMultiplier(picks, "d")).toBeNull();
  });

  it("the return matches what settling pays, give or take a token", () => {
    const pay = settle(picks, "b").find((p) => p.uid === "riley")!;
    expect(Math.abs(pay.tokenChange - 15 * sideMultiplier(picks, "b")!)).toBeLessThanOrEqual(1);
  });

  it("if nobody picked the winning option, the pot disappears", () => {
    const pay = settle(picks, "d");
    expect(pay.every((p) => p.tokenChange === 0 && !p.won)).toBe(true);
  });

  it("Glory goes by the tokens won off the other options", () => {
    // riley alone on b wins all 50 off a and c, capped at her 15
    expect(settle(picks, "b").find((p) => p.uid === "riley")!.gloryChange).toBe(18);
    expect(settle(picks, "b").find((p) => p.uid === "jake")!.gloryChange).toBe(-gloryForLoss(30));
    // on a, maya and jake split the 25 on b and c: 6 and 18
    expect(settle(picks, "a").find((p) => p.uid === "maya")!.gloryChange).toBe(7.2);
    expect(settle(picks, "a").find((p) => p.uid === "jake")!.gloryChange).toBe(21.6);
  });

  it("is voided if nobody but the creator joins", () => {
    expect(sweepDecision({ ...multi, deadline: 1 }, [pos("maya", "a", 10)], 2)).toBe("no_takers");
  });

  it("a person option counts as being about them", () => {
    expect(isAbout(multi, "ben")).toBe(true);
    expect(isAbout(multi, "jake")).toBe(false);
  });

  it("checks the options when it's made", () => {
    const members = ["maya", "sam", "ben"];
    expect(validateKind("multi", undefined, [{ uid: "sam" }, { text: "Nobody" }], members)).toBeNull();
    expect(validateKind("multi", undefined, [{ uid: "sam" }], members)).toBe("Give it 2 to 4 options");
    expect(validateKind("multi", undefined, [1, 2, 3, 4, 5].map((n) => ({ text: `o${n}` })), members)).toBe("Give it 2 to 4 options");
    expect(validateKind("multi", undefined, [{ uid: "sam" }, { uid: "zed" }], members)).toBe("A person option has to be in this arena");
    expect(validateKind("multi", undefined, [{ uid: "sam" }, { text: "x".repeat(31) }], members)).toBe("Keep options under 30 characters");
    expect(validateKind("multi", undefined, [{ uid: "sam" }, { uid: "sam" }], members)).toBe("Each option has to be different");
    expect(validateKind("multi", undefined, [{ text: "Nobody" }, { text: " nobody " }], members)).toBe("Each option has to be different");
    expect(validateKind("multi", undefined, [{ uid: "sam" }, { text: "  " }], members)).toBe("Each option needs a person or some text");
  });

  it("saves each option with an id and a label", () => {
    expect(buildOptions([{ uid: "sam", text: null }, { uid: null, text: " Nobody " }], () => "Sam")).toEqual([
      { id: "a", uid: "sam", label: "Sam" },
      { id: "b", uid: null, label: "Nobody" },
    ]);
  });

  it("doesn't need a who or what, but still can't be about yourself", () => {
    const base = { text: "Who leaves first?", subjectId: null, subjectLabel: null, deadline: DAY };
    expect(validateNewCall(base, "maya", 0, "multi")).toBeNull();
    expect(validateNewCall(base, "maya", 0)).toBe("Pick who or what it's about");
  });

  describe("disputes", () => {
    const settled = { ...multi, status: "resolved" as const, outcome: "a", resolvedAt: 1 };

    it("the disputer says which option really won, and it can't be the result or made up", () => {
      expect(disputeSideFor(settled, "b")).toBe("b");
      expect(disputeSideFor(settled, "a")).toBeNull();
      expect(disputeSideFor(settled, "z")).toBeNull();
      expect(disputeSideFor(settled, undefined)).toBeNull();
      expect(openingVotes(settled, "riley", "b")).toEqual({ maya: "a", riley: "b" });
    });

    it("the vote is between those two, majority overturns and a tie keeps it", () => {
      const disputed = { ...settled, status: "disputed" as const, disputeSide: "b" };
      expect(isValidVote(disputed, "a")).toBe(true);
      expect(isValidVote(disputed, "b")).toBe(true);
      expect(isValidVote(disputed, "c")).toBe(false);
      expect(flippedSide(disputed)).toBe("b");
      expect(disputeResult({ ...disputed, votes: { maya: "a", riley: "b" } })).toBe("upheld");
      expect(disputeResult({ ...disputed, votes: { maya: "a", riley: "b", jake: "b" } })).toBe("flipped");
    });

    it("redoing the result takes back option a's payout and applies option b's", () => {
      const disputed = { ...settled, status: "disputed" as const, disputeSide: "b" };
      const first = settle(picks, "a");
      const jakeBefore = { tokens: 20, glory: 100, wins: 0, calls: 0, rankTier: 1, onTheLine: false };
      const firstJake = first.find((p) => p.uid === "jake")!;
      const after = playerAfter(jakeBefore, firstJake, true);
      const redoPay = payoutsAfterFlip(picks, disputed).find((p) => p.uid === "jake")!;
      expect(redoPay.won).toBe(false);
      const redone = redoResult(after.player, { result: firstJake, rankResult: after.rankResult! }, redoPay);
      // back to 20 tokens (his stake is gone), no win, one call played
      expect(redone.player.tokens).toBe(20);
      expect(redone.player.wins).toBe(0);
      expect(redone.player.calls).toBe(1);
      const riley = payoutsAfterFlip(picks, disputed).find((p) => p.uid === "riley")!;
      expect(riley.won).toBe(true);
      expect(riley.tokenChange).toBe(65);
    });
  });
});

// ---------- repeat calls ----------
import { copyTimes, nextPostAt, noonOn, repeatDay, repeatStops, WEEK_MS } from "./repeats";

describe("repeat calls", () => {
  // Friday Dec 4 2026, 9:00am in Chicago (3:00pm UTC)
  const friday9am = Date.UTC(2026, 11, 4, 15, 0);

  it("noon is in the creator's own timezone", () => {
    expect(noonOn(friday9am, "America/Chicago")).toBe(Date.UTC(2026, 11, 4, 18, 0));
    expect(noonOn(friday9am, "America/New_York")).toBe(Date.UTC(2026, 11, 4, 17, 0));
  });

  it("the next copy posts at noon on the same day a week later", () => {
    const closes = friday9am + 2 * 24 * 60 * 60 * 1000;
    expect(nextPostAt(friday9am, closes, "America/Chicago")).toBe(Date.UTC(2026, 11, 11, 18, 0));
    expect(repeatDay(friday9am, "America/Chicago")).toBe("Friday");
  });

  it("but never later than an hour before the copy's picks close", () => {
    const closes = friday9am + 60 * 60 * 1000; // picks close at 10am
    expect(nextPostAt(friday9am, closes, "America/Chicago")).toBe(friday9am + WEEK_MS);
  });

  it("each copy settles and closes a week after the last one", () => {
    expect(copyTimes({ createdAt: 0, closesAt: 100, deadline: 200 })).toEqual({ closesAt: 100 + WEEK_MS, deadline: 200 + WEEK_MS });
  });

  it("stops if the creator loses Plus, leaves, or the person it's about leaves", () => {
    const call = { status: "open" as const, text: "Gym 4 times", creatorId: "maya", subjectId: "owen", voidReason: null };
    expect(repeatStops(call, true, ["maya", "owen"])).toBeNull();
    expect(repeatStops(call, false, ["maya", "owen"])).toBe("no Plus");
    expect(repeatStops(call, true, ["owen"])).toBe("creator left");
    expect(repeatStops(call, true, ["maya"])).toBe("subject left");
    expect(repeatStops({ ...call, text: "" }, true, ["maya", "owen"])).toBe("taken down");
    expect(repeatStops({ ...call, subjectId: null, options: [{ id: "a", uid: "sam", label: "Sam" }] }, true, ["maya"])).toBe("an option left");
  });
});

describe("Glory per arena", () => {
  const call = (id: string, outcome: string, resolvedAt: number, positions: Position[], extra: Partial<ReplayCall> = {}): ReplayCall => ({
    id,
    status: "resolved",
    outcome,
    selfGlory: true,
    resolvedAt,
    positions,
    ...extra,
  });

  it("everyone starts an arena at 100 as a Recruit", () => {
    expect(newMember("maya", "a1", 5)).toEqual({
      uid: "maya", arenaId: "a1", glory: 100, rankTier: 1, onTheLine: false, wins: 0, calls: 0, bestWin: 0, streak: 0, joinedAt: 5,
    });
  });

  it("tokens and arena stats go together for the settle math and come apart again", () => {
    const m = { ...newMember("maya", "a1", 0), glory: 160, rankTier: 2 };
    const p = asPlayer(42, m);
    expect(p).toEqual({ tokens: 42, glory: 160, wins: 0, calls: 0, rankTier: 2, onTheLine: false });
    expect(memberFrom(m, { ...p, glory: 150, wins: 1, calls: 1 })).toEqual({ ...m, glory: 150, wins: 1, calls: 1 });
  });

  it("replays settled calls oldest first with the new formula", () => {
    const calls = [
      // newer one first, to check it sorts
      call("c2", "yes", 20, [pos("maya", "yes", 50), pos("jake", "no", 50)]),
      call("c1", "no", 10, [pos("maya", "yes", 50), pos("jake", "no", 50)]),
    ];
    const r = replayArena("a1", ["maya", "jake"], 0, calls);
    // c1: jake +60 maya -15. c2: maya +60 jake -15
    expect(r.members.get("jake")).toMatchObject({ glory: 145, wins: 1, calls: 2, rankTier: 2, onTheLine: true, streak: 0, bestWin: 50 });
    expect(r.members.get("maya")).toMatchObject({ glory: 145, wins: 1, calls: 2, streak: 1 });
    expect(r.picks.get("c1/jake")!.rankResult).toMatchObject({ gloryBefore: 100, gloryAfter: 160, before: 1, after: 2 });
    expect(r.picks.get("c2/jake")!.rankResult).toMatchObject({ gloryBefore: 160, gloryAfter: 145, after: 2, onTheLine: true });
    expect(r.points.filter((p) => p.uid === "jake").map((p) => [p.callId, p.glory])).toEqual([["c1", 160], ["c2", 145]]);
    // he reached Gladiator on the way, so that's his best here
    expect(r.peaks.get("jake")).toBe(2);
  });

  it("skips voids and pushes, and counts calls being voted on with the result they have now", () => {
    const picks = [pos("maya", "yes", 50), pos("jake", "no", 50)];
    const r = replayArena("a1", ["maya", "jake"], 0, [
      call("void", "yes", 1, picks, { status: "void" }),
      call("push", "push", 2, picks),
      call("none", "none", 3, picks),
      call("open", null as unknown as string, 4, picks, { status: "open" }),
      call("vote", "yes", 5, picks, { status: "disputed" }),
    ]);
    expect(r.members.get("maya")).toMatchObject({ glory: 160, calls: 1 });
    expect([...r.picks.keys()]).toEqual(["vote/maya", "vote/jake"]);
  });

  it("people who left still get their stats here, marked left", () => {
    const r = replayArena("a1", ["maya"], 0, [call("c1", "no", 10, [pos("maya", "yes", 50), { ...pos("jake", "no", 50), createdAt: 7 }])]);
    expect(r.members.get("jake")).toMatchObject({ glory: 160, left: true, joinedAt: 7 });
    expect(r.members.get("maya")!.left).toBeUndefined();
  });

  it("members who never played still get a start", () => {
    const r = replayArena("a1", ["maya", "nora"], 3, []);
    expect(r.members.get("nora")).toEqual(newMember("nora", "a1", 3));
  });

  it("picks on yourself with Glory off only move tokens, so the replay leaves them out of the record", () => {
    const r = replayArena("a1", ["maya", "jake"], 0, [
      call("c1", "no", 10, [pos("maya", "yes", 50), { ...pos("jake", "no", 50), onSelf: true }], { selfGlory: false }),
    ]);
    expect(r.members.get("jake")).toMatchObject({ glory: 100, calls: 0, wins: 0 });
    expect(r.picks.get("c1/jake")!.result).toMatchObject({ onSelf: true, gloryChange: 0, tokenChange: 100 });
    expect(r.members.get("maya")).toMatchObject({ glory: 85, calls: 1 });
  });

  it("running it twice gives the same thing", () => {
    const calls = [call("c1", "no", 10, [pos("maya", "yes", 30), pos("jake", "no", 10), pos("sam", "no", 20)])];
    const a = replayArena("a1", ["maya", "jake", "sam"], 0, calls);
    const b = replayArena("a1", ["maya", "jake", "sam"], 0, calls);
    expect([...a.members.entries()]).toEqual([...b.members.entries()]);
    expect([...a.picks.entries()]).toEqual([...b.picks.entries()]);
  });
});

// the numbers in "How it's ranked" on the Arenas page
describe("the leaderboard explainer's numbers", () => {
  it("accuracy starts at 50%, 1 for 1 is 55%, 10 for 10 is 75%", () => {
    // with 100 Glory the score is just accuracy as a percent
    expect(leaderboardScore({ glory: 100, wins: 0, calls: 0 })).toBe(50);
    expect(leaderboardScore({ glory: 100, wins: 1, calls: 1 })).toBe(55);
    expect(leaderboardScore({ glory: 100, wins: 10, calls: 10 })).toBe(75);
  });
});
