import { MAX_OPTION_TEXT, MAX_OPTIONS, MIN_OPTIONS } from "./constants";
import { Prediction, Side } from "./types";

// ---------- kinds of calls ----------
// "yesNo": the normal one.
// "overUnder" (Plus): a number that ends in .5. OVER is saved as "yes" and UNDER as "no", so the
//   pot, multipliers, Glory, settling, and disputes all work exactly like yes/no.
// "multi" (Plus): 2 to 4 options. a pick's side is the option's id ("a", "b", "c", "d")

export type CallKind = "yesNo" | "overUnder" | "multi";

// one option on a multiple choice call. a person in the arena (uid) or short custom text.
// label is what shows (the person's first name when it was posted, or the text)
export interface CallOption {
  id: string;
  uid: string | null;
  label: string;
}

export const OPTION_IDS = ["a", "b", "c", "d"];

// a push: nobody wins or loses. everyone gets their tokens back and nobody's Glory moves.
// it's saved as the call's outcome, on any kind of call
export const PUSH = "push";
export function isPush(side: Side | null | undefined): boolean {
  return side === PUSH;
}
// each option's color on bars and pills. the first two match YES and NO
export const OPTION_COLORS = ["#5B8FC7", "#F2A65A", "#3D6B35", "#8C6A2E"];

type KindFields = Pick<Prediction, "kind" | "number" | "options">;

export function kindOf(call: Pick<Prediction, "kind">): CallKind {
  return call.kind ?? "yesNo";
}

// over/under and multiple choice need Plus (or the free Plus call)
export function isPlusKind(kind: CallKind): boolean {
  return kind === "overUnder" || kind === "multi";
}

// every side you can pick on this call
export function sidesOf(call: KindFields): Side[] {
  if (kindOf(call) === "multi") return (call.options ?? []).map((o) => o.id);
  return ["yes", "no"];
}

export function optionOf(call: KindFields, side: Side): CallOption | null {
  return (call.options ?? []).find((o) => o.id === side) ?? null;
}

// what a side is called: "YES", "OVER", or an option's label ("Ben")
export function sideName(call: KindFields, side: Side | null | undefined): string {
  if (!side) return "";
  if (side === PUSH) return "PUSH";
  const kind = kindOf(call);
  if (kind === "multi") return optionOf(call, side)?.label ?? "?";
  if (kind === "overUnder") return side === "yes" ? "OVER" : "UNDER";
  return side.toUpperCase();
}

// the small line under OVER and UNDER: "5 or more", "4 or fewer". null for other kinds
export function sideHint(call: KindFields, side: Side): string | null {
  if (kindOf(call) !== "overUnder" || typeof call.number !== "number") return null;
  return side === "yes" ? `${Math.ceil(call.number)} or more` : `${Math.floor(call.number)} or fewer`;
}

// a side's color: YES/OVER blue, NO/UNDER orange, options by their spot in the list
export function sideColor(call: KindFields, side: Side): string {
  if (side === PUSH) return "#D9CEC2"; // a quiet gray, it isn't anyone's side
  if (kindOf(call) === "multi") {
    const i = (call.options ?? []).findIndex((o) => o.id === side);
    return OPTION_COLORS[Math.max(i, 0) % OPTION_COLORS.length];
  }
  return side === "yes" ? OPTION_COLORS[0] : OPTION_COLORS[1];
}

// the settle buttons: "It happened" / "It didn't", or "It went over" / "It went under"
export function settleLabel(call: KindFields, side: Side): string {
  if (side === PUSH) return "Push";
  const kind = kindOf(call);
  if (kind === "overUnder") return side === "yes" ? "It went over" : "It went under";
  if (kind === "multi") return sideName(call, side);
  return side === "yes" ? "It happened" : "It didn't";
}

// the other side on a two sided call (yes/no and over/under)
export function otherSide(side: Side): Side {
  return side === "yes" ? "no" : "yes";
}

// ---------- the number on an over/under ----------

// always ends in .5 so it can never be a tie
export function isHalfNumber(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0.5 && n <= 9999.5 && (n * 2) % 2 === 1;
}

// the − and + buttons move it by 1, and it never goes under 0.5
export function stepNumber(n: number, by: number): number {
  return Math.min(Math.max(n + by, 0.5), 9999.5);
}

// ---------- checking a new call's kind ----------

export interface NewOption {
  uid: string | null;
  text: string | null;
}

// null means it's fine. memberIds are the arena's, since a person option has to be in it
export function validateKind(kind: unknown, number: unknown, options: unknown, memberIds: string[]): string | null {
  if (kind !== "yesNo" && kind !== "overUnder" && kind !== "multi") return "Pick what kind of call it is";
  if (kind === "overUnder" && !isHalfNumber(number)) return "The number has to end in .5";
  if (kind !== "multi") return null;

  if (!Array.isArray(options) || options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
    return `Give it ${MIN_OPTIONS} to ${MAX_OPTIONS} options`;
  }
  const seen = new Set<string>();
  for (const o of options as NewOption[]) {
    if (!o || typeof o !== "object") return "Each option needs a person or some text";
    if (o.uid) {
      if (typeof o.uid !== "string" || !memberIds.includes(o.uid)) return "A person option has to be in this arena";
      if (seen.has(`u:${o.uid}`)) return "Each option has to be different";
      seen.add(`u:${o.uid}`);
    } else {
      const text = typeof o.text === "string" ? o.text.trim() : "";
      if (!text) return "Each option needs a person or some text";
      if (text.length > MAX_OPTION_TEXT) return `Keep options under ${MAX_OPTION_TEXT} characters`;
      if (seen.has(`t:${text.toLowerCase()}`)) return "Each option has to be different";
      seen.add(`t:${text.toLowerCase()}`);
    }
  }
  return null;
}

// the options as they're saved on the call, with ids and labels. firstName looks up a person
export function buildOptions(options: NewOption[], firstName: (uid: string) => string): CallOption[] {
  return options.map((o, i) => ({
    id: OPTION_IDS[i],
    uid: o.uid || null,
    label: o.uid ? firstName(o.uid) : (o.text ?? "").trim(),
  }));
}
