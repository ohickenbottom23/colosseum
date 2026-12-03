// everyone's cartoon avatar. saved on the user as `avatar`, only through saveAvatar (a Cloud
// Function), which checks every piece with checkAvatar so nobody can wear gear they don't have

export interface AvatarLook {
  skin: string; // one of SKINS
  hair: string; // one of HAIRS
  hairColor: string; // one of HAIR_COLORS
  eyes: string; // one of EYES
  mouth: string; // one of MOUTHS
  shirt: string; // one of SHIRTS
  bg: string; // one of BGS
  items: string[]; // gear ids, from GEAR
}

export const SKINS: Record<string, string> = {
  fair: "#EBC09A",
  light: "#F5D0B5",
  tan: "#D49A6A",
  brown: "#A86B45",
  deep: "#6E4428",
};
export const HAIRS = ["short", "messy", "buzz", "curly", "long"];
export const HAIR_COLORS = ["#3B2618", "#5A3A22", "#1B1410", "#E8C25A", "#B5532A", "#8C8C8C"];
export const EYES = ["dot", "happy", "sly"];
export const MOUTHS = ["smile", "grin", "smirk"];
export const SHIRTS = ["#F7F0E3", "#2A0A0C", "#F2A65A", "#3A4A5C", "#73000A", "#3D6B35"];
export const BGS = ["#5B8FC7", "#F2A65A", "#3D6B35", "#8C6A2E", "#C9A227", "#5B4A8B"];

// free: anyone. plus: needs Plus. rank: unlocked once your best rank (peakRank) reaches the tier,
// and can never be bought
export type GearKind = "free" | "plus" | "rank";
export const GEAR: { id: string; name: string; kind: GearKind; tier?: number }[] = [
  { id: "headband", name: "Headband", kind: "free" },
  { id: "beanie", name: "Beanie", kind: "free" },
  { id: "cap_back", name: "Backwards cap", kind: "plus" },
  { id: "shades", name: "Shades", kind: "plus" },
  { id: "chain", name: "Gold chain", kind: "plus" },
  { id: "helmet", name: "Gladiator", kind: "plus" },
  { id: "laurel", name: "Laurel", kind: "rank", tier: 4 },
  { id: "ring", name: "Gold ring", kind: "rank", tier: 5 },
];

// only one thing on your head at a time
export const HEADWEAR = ["headband", "beanie", "cap_back", "helmet"];

export function gearById(id: string) {
  return GEAR.find((g) => g.id === id);
}

// the gear that unlocks at this rank, if any ("You made Champion · The laurel is unlocked")
export function gearForTier(tier: number) {
  return GEAR.find((g) => g.kind === "rank" && g.tier === tier) ?? null;
}

// your best rank ever. it only goes up, so rank gear stays yours after a drop
export function peakRankAfter(peak: number | undefined, tier: number): number {
  return Math.max(peak ?? 1, tier);
}

const pick = <T,>(list: T[], n: number) => list[n % list.length];

// a random free look for a brand new player
export function randomAvatar(random = Math.random): AvatarLook {
  const r = () => Math.floor(random() * 1000);
  return {
    skin: pick(Object.keys(SKINS), r()),
    hair: pick(HAIRS, r()),
    hairColor: pick(HAIR_COLORS, r()),
    eyes: pick(EYES, r()),
    mouth: pick(MOUTHS, r()),
    shirt: pick(SHIRTS, r()),
    bg: pick(BGS, r()),
    items: [],
  };
}

// a stand-in look for someone who doesn't have one saved yet. the same uid always gets the same one
export function avatarFromUid(uid: string): AvatarLook {
  let hash = 0;
  for (const ch of uid) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  // a tiny random number generator seeded from the uid
  let seed = hash || 1;
  const next = () => {
    seed = (seed * 1103515245 + 12345) >>> 0;
    return (seed >>> 8) / 16777216;
  };
  return randomAvatar(next);
}

// null means it's fine to save, otherwise what's wrong
export function checkAvatar(a: unknown, owner: { plusOwned?: boolean; peakRank?: number }): string | null {
  if (!a || typeof a !== "object") return "Build your avatar first";
  const look = a as Record<string, unknown>;
  if (typeof look.skin !== "string" || !(look.skin in SKINS)) return "Pick a skin tone";
  if (!HAIRS.includes(look.hair as string)) return "Pick a hair style";
  if (!HAIR_COLORS.includes(look.hairColor as string)) return "Pick a hair color";
  if (!EYES.includes(look.eyes as string)) return "Pick eyes";
  if (!MOUTHS.includes(look.mouth as string)) return "Pick a mouth";
  if (!SHIRTS.includes(look.shirt as string)) return "Pick a shirt color";
  if (!BGS.includes(look.bg as string)) return "Pick a background";

  const items = look.items;
  if (!Array.isArray(items) || items.length > GEAR.length) return "That gear isn't allowed";
  if (new Set(items).size !== items.length) return "That gear isn't allowed";
  if (items.filter((i) => HEADWEAR.includes(i)).length > 1) return "Only one thing on your head at a time";
  for (const id of items) {
    const gear = gearById(id);
    if (!gear) return "That gear isn't allowed";
    if (gear.kind === "plus" && !owner.plusOwned) return `${gear.name} needs Plus`;
    if (gear.kind === "rank" && (owner.peakRank ?? 1) < (gear.tier ?? 99)) return `${gear.name} is earned by rank`;
  }
  return null;
}

// just the fields we save, so nothing extra sneaks onto the user doc
export function cleanAvatar(a: AvatarLook): AvatarLook {
  return {
    skin: a.skin,
    hair: a.hair,
    hairColor: a.hairColor,
    eyes: a.eyes,
    mouth: a.mouth,
    shirt: a.shirt,
    bg: a.bg,
    items: [...a.items],
  };
}

// the look without its Plus gear (when someone turns Plus off)
export function withoutPlusGear(a: AvatarLook): AvatarLook {
  return { ...a, items: a.items.filter((i) => gearById(i)?.kind !== "plus") };
}
