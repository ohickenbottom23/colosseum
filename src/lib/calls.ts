import { MAX_CALL_TEXT, MAX_LABEL, MAX_PUNISHMENT, MIN_CLOSE_MS, MIN_DEADLINE_MS, MAX_DEADLINE_MS } from "./constants";
import { canCreate } from "./resolve";
import { CallKind } from "./kinds";

export type DeadlinePreset = "tonight" | "week" | "month" | "custom";

// 11:59pm on that day, in whatever timezone the Date is in (the phone's local time)
function endOfDay(year: number, month: number, day: number): number {
  return new Date(year, month, day, 23, 59, 0, 0).getTime();
}

// customDate is "2026-12-05" from a date input and customTime is "18:30" from a time input,
// only used for "custom". no time means 11:59pm, like the other presets
export function deadlineFromPreset(preset: DeadlinePreset, now: Date, customDate = "", customTime = ""): number {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();

  if (preset === "tonight") return endOfDay(y, m, d);

  if (preset === "week") {
    // weeks end Sunday night. getDay() is 0 on Sunday
    const daysLeft = (7 - now.getDay()) % 7;
    return endOfDay(y, m, d + daysLeft);
  }

  // day 0 of next month is the last day of this month
  if (preset === "month") return endOfDay(y, m + 1, 0);

  const [cy, cm, cd] = customDate.split("-").map(Number);
  if (!customTime) return endOfDay(cy, cm - 1, cd);
  const [hour, minute] = customTime.split(":").map(Number);
  return new Date(cy, cm - 1, cd, hour, minute, 0, 0).getTime();
}

export interface NewCall {
  text: string;
  subjectId: string | null; // a player
  subjectLabel: string | null; // or something else, like "the weather"
  deadline: number;
  punishment?: string | null; // Plus: what the people who get it wrong have to do. optional
}

// null means it's fine, otherwise the message to show.
// a multiple choice call is about its options, so it doesn't need a who or what
export function validateNewCall(call: NewCall, creatorId: string, now: number, kind: CallKind = "yesNo"): string | null {
  const text = call.text.trim();
  if (text.length === 0) return "Write your call first";
  if (text.length > MAX_CALL_TEXT) return `Keep it under ${MAX_CALL_TEXT} characters`;

  // has to be about exactly one thing: a player or a label
  const label = call.subjectLabel?.trim() ?? "";
  const hasPerson = !!call.subjectId;
  const hasLabel = label.length > 0;
  if (hasPerson && hasLabel) return "Pick who or what it's about";
  if (!hasPerson && !hasLabel && kind !== "multi") return "Pick who or what it's about";
  if (label.length > MAX_LABEL) return `Keep the subject under ${MAX_LABEL} characters`;
  if ((call.punishment ?? "").trim().length > MAX_PUNISHMENT) return `Keep the punishment under ${MAX_PUNISHMENT} characters`;
  if (!canCreate(creatorId, call.subjectId)) return "You can't make a call about yourself";

  if (!Number.isFinite(call.deadline)) return "Pick a deadline";
  if (call.deadline < now + MIN_DEADLINE_MS) return "The deadline has to be at least 10 minutes away";
  if (call.deadline > now + MAX_DEADLINE_MS) return "The deadline can't be more than a year away";

  return null;
}

// when picks close, picked on Make a call: halfway to the deadline, right before it settles
// (at the deadline), or a time they choose (a number)
export type CloseChoice = "halfway" | "before" | number;

export function closeTimeFor(choice: CloseChoice, now: number, deadline: number): number {
  if (choice === "halfway") return now + Math.floor((deadline - now) / 2);
  if (choice === "before") return deadline;
  return choice;
}

// null means it's fine. picks stay open at least a few minutes, and can't close after the call settles
export function validateCloseTime(closesAt: number, now: number, deadline: number): string | null {
  if (!Number.isFinite(closesAt)) return "Pick when picks close";
  if (closesAt < now + MIN_CLOSE_MS) return "Picks have to stay open at least 5 minutes";
  if (closesAt > deadline) return "Picks can't close after the call settles";
  return null;
}
