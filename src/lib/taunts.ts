// Plus chat extras: big taunt cards and big emotes. a fixed set each, and the rules only let
// Plus players send them, only from these lists (the message's text is the id)

export const TAUNTS = [
  { id: "bowdown", label: "BOW DOWN" },
  { id: "toldyou", label: "TOLD YOU" },
  { id: "sitdown", label: "SIT DOWN" },
  { id: "runitback", label: "RUN IT BACK" },
  { id: "easy", label: "EASY" },
  { id: "gg", label: "GG" },
];

export const EMOTES = [
  { id: "crown", label: "👑" },
  { id: "arena", label: "🏛️" },
  { id: "swords", label: "⚔️" },
  { id: "shield", label: "🛡️" },
  { id: "trophy", label: "🏆" },
  { id: "goat", label: "🐐" },
];

export function tauntLabel(id: string | undefined): string {
  return TAUNTS.find((t) => t.id === id)?.label ?? "";
}

export function emoteLabel(id: string | undefined): string {
  return EMOTES.find((e) => e.id === id)?.label ?? "";
}
