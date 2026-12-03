import { Prediction, User, VoidReason } from "./types";

// ---------- Colosseum Plus ----------
// Plus never helps anyone win a call. it unlocks more kinds of calls, repeat calls, avatar gear,
// and taunts in chat. everyone also gets one free Plus call to try it

// "unused" until it's spent. players from before this existed haven't used theirs
export function hasFreePlusCall(user: Pick<User, "freePlusCall">): boolean {
  return (user.freePlusCall ?? "unused") === "unused";
}

// can they post an over/under or multiple choice call, and how: with Plus, with their one free
// Plus call, or not at all. Plus owners never use up the free one
export function plusCallAccess(user: Pick<User, "plusOwned" | "freePlusCall">): "plus" | "free" | null {
  if (user.plusOwned) return "plus";
  if (hasFreePlusCall(user)) return "free";
  return null;
}

// a call that used someone's free Plus call and then didn't count gives it back, unless they
// just didn't settle it in time
export function freeCallComesBack(call: Pick<Prediction, "usedFreePlusCall">, reason: VoidReason | string): boolean {
  return !!call.usedFreePlusCall && reason !== "not_resolved";
}

// who gets credit for a brand new player. only a real person who isn't them
export function referrerFor(newUid: string, referrer: unknown, referrerExists: boolean): string | null {
  if (typeof referrer !== "string" || !referrer || referrer.includes("/")) return null;
  if (referrer === newUid || !referrerExists) return null;
  return referrer;
}
