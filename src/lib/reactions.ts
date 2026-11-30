// reactions on calls, chat cards, and every chat message. the set, in the order it shows up
export const REACTIONS = [
  { type: "heart", label: "❤️" },
  { type: "sob", label: "😭" },
  { type: "laugh", label: "😂" },
  { type: "fire", label: "🔥" },
  { type: "skull", label: "💀" },
  { type: "hat", label: "🧢" },
  { type: "eyes", label: "👀" },
  { type: "noshot", label: "No shot" },
  { type: "lockit", label: "Lock it" },
  { type: "cap", label: "Cap" },
] as const;

export type ReactionType = (typeof REACTIONS)[number]["type"];

export function isReactionType(type: unknown): type is ReactionType {
  return REACTIONS.some((r) => r.type === type);
}

export function reactionLabel(type: ReactionType): string {
  return REACTIONS.find((r) => r.type === type)?.label ?? "";
}

// one doc per person per reaction, so the rules can tell whose it is: "{uid}_{type}"
export function reactionId(uid: string, type: ReactionType): string {
  return `${uid}_${type}`;
}

// how many of each reaction, and which ones are yours, in the set's order (only ones someone used)
export function reactionChips(reactions: { uid: string; type: string }[], myUid: string) {
  return REACTIONS.map((r) => ({
    type: r.type,
    label: r.label,
    count: reactions.filter((x) => x.type === r.type).length,
    mine: reactions.some((x) => x.type === r.type && x.uid === myUid),
  })).filter((chip) => chip.count > 0);
}
