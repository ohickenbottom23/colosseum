import { Prediction } from "./types";
import { localDate } from "./tokens";

// ---------- repeat calls (Plus) ----------
// "Post this call every week": a fresh copy of the call posts once a week at noon (the creator's
// time) on the day it was first posted. each copy is its own call and settles on its own, with
// its settle time and picks close time a week after the last one's

export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// how far a timezone is ahead of UTC at that moment, in ms (Chicago in winter is -6h)
function offsetAt(time: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(time);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(time / 1000) * 1000;
}

// 12:00pm on the same day as `time`, in that timezone
export function noonOn(time: number, timeZone: string): number {
  const [y, m, d] = localDate(time, timeZone).split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, 12);
  return guess - offsetAt(guess, timeZone);
}

// when the next copy posts: noon on the same weekday a week later. it never posts later than an
// hour before the copy's picks close, so a call that closes in the morning still makes sense
export function nextPostAt(postedAt: number, closesAt: number, timeZone: string): number {
  return Math.min(noonOn(postedAt + WEEK_MS, timeZone), closesAt + WEEK_MS - HOUR_MS);
}

// "Friday": the day a repeating call posts, for "↻ Every Friday"
export function repeatDay(time: number, timeZone?: string): string {
  return new Date(time).toLocaleDateString("en-US", { weekday: "long", timeZone });
}

// the next copy's times: everything moves forward a week
export function copyTimes(call: Pick<Prediction, "deadline" | "closesAt" | "createdAt">): { deadline: number; closesAt: number } {
  const closes = call.closesAt ?? call.createdAt + Math.floor((call.deadline - call.createdAt) / 2);
  return { deadline: call.deadline + WEEK_MS, closesAt: closes + WEEK_MS };
}

// should the chain keep going. null means post the copy, otherwise why it stops
export function repeatStops(
  call: Pick<Prediction, "status" | "text" | "creatorId" | "subjectId" | "options" | "voidReason">,
  creatorHasPlus: boolean,
  memberIds: string[]
): string | null {
  if (!call.text) return "taken down";
  if (call.status === "void" && call.voidReason === "member_left") return "someone left";
  if (!creatorHasPlus) return "no Plus";
  if (!memberIds.includes(call.creatorId)) return "creator left";
  if (call.subjectId && !memberIds.includes(call.subjectId)) return "subject left";
  if ((call.options ?? []).some((o) => o.uid && !memberIds.includes(o.uid))) return "an option left";
  return null;
}
