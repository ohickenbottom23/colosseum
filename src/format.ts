import { hasNoTakers, settle } from "./lib/resolve";
import { Position, Prediction, Side } from "./lib/types";
import { PUSH, sideName } from "./lib/kinds";

// short times for one-line info: "45m", "13h", "3d". rounds down, and never less than 1m
export function shortTime(ms: number): string {
  const minutes = Math.max(Math.floor(ms / 60000), 1);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days >= 1) return `${days}d`;
  if (hours >= 1) return `${hours}h`;
  return `${minutes}m`;
}

// "13h left", or "Time's up"
export function timeLeft(time: number, now: number): string {
  return time > now ? `${shortTime(time - now)} left` : "Time's up";
}

// the one line that says where a call is at, word for word the same everywhere:
// "Picks close in 13h", "Picks closed · settles in 1d", "Waiting on Maya to settle", "Settled · NO"
export function statusLine(call: Prediction, closeAt: number, now: number, creatorName: string): string {
  if (call.status === "resolved") return `${call.settledEarly ? "Settled early" : "Settled"} · ${sideName(call, call.outcome)}`;
  if (call.status === "disputed") return `Disputed · ${sideName(call, call.outcome)}`;
  if (call.status === "void") return "Didn't count";
  if (now < closeAt) return `Picks close in ${shortTime(closeAt - now)}`;
  if (now < call.deadline) return `Picks closed · settles in ${shortTime(call.deadline - now)}`;
  return `Waiting on ${creatorName.split(" ")[0]} to settle`;
}

// glory is kept to one decimal, but don't show ".0"
export function formatGlory(glory: number): string {
  return String(Math.round(glory * 10) / 10);
}

// a token change as profit: "+20 tokens", "−10 tokens", "+1 token". never "45 tokens back"
export function tokenProfit(n: number): string {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}${Math.abs(n)} ${Math.abs(n) === 1 ? "token" : "tokens"}`;
}

// how a finished call went for you, in plain words. tokens are shown as profit (what you got
// minus what you put in), so a refund is "no tokens won or lost"
export function resultLine(
  mine: { stake: number; result?: { tokenChange: number; gloryChange: number; won: boolean; onSelf?: boolean } },
  voided: boolean
): string {
  const result = mine.result;
  if (!result) return "";
  const profit = result.tokenChange - mine.stake;
  // the only time a voided call gives you less back is when you took down a call about yourself
  if (voided && profit < 0) return `You took it down, so you lost what you had on it: ${tokenProfit(profit)}`;
  if (voided) return "No tokens won or lost";
  const how = result.won ? "Called it" : "Missed";
  if (mine.stake === 0) return `${how}, with nothing on it`;
  // a pick on yourself only ever moves tokens
  if (result.onSelf) return `${how} on yourself. ${tokenProfit(profit)}`; // tokens only
  if (result.won) return `${how}. +${formatGlory(result.gloryChange)} Glory, ${tokenProfit(profit)}`;
  return `${how}. −${formatGlory(-result.gloryChange)} Glory, ${tokenProfit(profit)}`;
}

// why a call didn't count
export function voidReasonText(reason: string | null, creatorName: string): string {
  if (reason === "no_takers") return "Nobody else joined, so it didn't count.";
  if (reason === "not_resolved") return `${creatorName} didn't settle it in time.`;
  if (reason === "subject_killed") return "The person it was about took it down.";
  if (reason === "member_left") return "Someone it depended on left the arena.";
  if (reason === "didnt_happen") return `${creatorName} said none of the options happened.`;
  return "It didn't count.";
}

// a call's text, or a note if the person it was about took it down (we wipe the text then)
export const REMOVED_TEXT = "Removed by the person it was about";
export function callText(text: string): string {
  return text || REMOVED_TEXT;
}

// invite links. a call link carries the arena's invite code, so opening it also lets you join.
// from = who's sharing it (r=uid), so a brand new player who signs up from it counts as their friend
export function arenaInviteUrl(origin: string, inviteCode: string, from?: string | null): string {
  return `${origin}/join/${inviteCode}${from ? `?r=${from}` : ""}`;
}
export function callInviteUrl(origin: string, callId: string, inviteCode: string, from?: string | null): string {
  return `${origin}/call/${callId}?i=${inviteCode}${from ? `&r=${from}` : ""}`;
}

// a server error's message for the screen. the Firebase SDK tacks the HTTP status
// on the end ("That invite link doesn't work [404]"), so take that off
export function errorText(err: unknown, fallback = "Something went wrong"): string {
  if (!(err instanceof Error) || !err.message) return fallback;
  // the server's own errors explain themselves ("Picks are closed"). when a request fails before
  // it gets there, or the server crashes, the message is just the code ("internal"), so say what
  // that means instead. the SDK adds the HTTP status on the end ("internal [0]"), which goes
  const message = err.message.replace(/\s*\[\d+\]$/, "");
  const code = "code" in err ? String(err.code).replace(/^functions\//, "") : "";
  if (code && message.toLowerCase().replace(/_/g, "-") === code) return VAGUE_ERRORS[code] ?? fallback;
  return message;
}

const VAGUE_ERRORS: Record<string, string> = {
  internal: "Couldn't reach Colosseum. Check your connection and try again in a minute.",
  unavailable: "Couldn't reach Colosseum. Check your connection and try again in a minute.",
  "deadline-exceeded": "That took too long. Try again in a minute.",
  unauthenticated: "You're signed out. Sign in again and try that.",
  "permission-denied": "You're not allowed to do that.",
  "not-found": "That's not there anymore.",
};

// "6:00am", "11:59pm"
export function clockTime(time: number): string {
  const d = new Date(time);
  const hour = d.getHours() % 12 || 12;
  return `${hour}:${String(d.getMinutes()).padStart(2, "0")}${d.getHours() < 12 ? "am" : "pm"}`;
}

// "Sun, Nov 29 at 11:59pm": exactly when a call settles
export function dateAndClock(time: number): string {
  const day = new Date(time).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return `${day} at ${clockTime(time)}`;
}

// "Fri at 6:00am" within the next week, otherwise "Dec 12 at 6:00am"
export function dayAndClock(time: number, now: number): string {
  const d = new Date(time);
  const day =
    time - now < 6 * 24 * 60 * 60 * 1000
      ? d.toLocaleDateString("en-US", { weekday: "short" })
      : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${day} at ${clockTime(time)}`;
}

// the confirm line before settling, saying what it does to everyone's tokens:
// "Riley loses 10 tokens, you get +5 tokens." people with nothing on it are left out
export function settleSummary(call: Prediction, positions: Position[], outcome: Side, myUid: string, nameOf: (uid: string) => string): string {
  if (hasNoTakers(call, positions)) return "Nobody else picked a side, so it won't count. No tokens won or lost.";
  if (outcome === PUSH) return "Nobody wins or loses. Everyone gets their tokens back, and nobody's Glory moves.";

  const tokens = (n: number) => `${n} ${n === 1 ? "token" : "tokens"}`;
  const payouts = settle(positions, outcome, !!call.selfGlory)
    .filter((p) => (positions.find((x) => x.uid === p.uid)?.stake ?? 0) > 0)
    // people losing tokens first, then people getting them back, you last in each
    .sort((a, b) => Number(a.won) - Number(b.won) || Number(a.uid === myUid) - Number(b.uid === myUid));

  const parts = payouts.map((p) => {
    const you = p.uid === myUid;
    const name = you ? "you" : nameOf(p.uid).split(" ")[0];
    const stake = positions.find((x) => x.uid === p.uid)!.stake;
    if (!p.won) return `${name} ${you ? "lose" : "loses"} ${tokens(stake)}`;
    // winners show what they come out ahead, not what comes back
    const profit = p.tokenChange - stake;
    if (profit === 0) return `${name} ${you ? "break" : "breaks"} even`;
    return `${name} ${you ? "get" : "gets"} ${tokenProfit(profit)}`;
  });

  if (parts.length === 0) return "Nobody has tokens on it, so only Glory changes.";
  // a long list gets cut short
  const shown = parts.length > 4 ? [...parts.slice(0, 3), `${parts.length - 3} more`] : parts;
  const line = shown.join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1) + ".";
}
