import { Position, Prediction, PublicPreview, User } from "./types";
import { sideMultiplier } from "./ranks";
import { picksCloseAt } from "./resolve";
import { DEFAULT_TIME_ZONE } from "./constants";

// a person on the public preview: first name and avatar only. the uid is just there so someone
// without a saved avatar gets the same stand-in they have in the app
function previewFace(uid: string, users: Map<string, Pick<User, "displayName"> & { avatar?: User["avatar"] }>) {
  const user = users.get(uid);
  return { uid, name: user?.displayName.split(" ")[0] ?? "Someone", avatar: user?.avatar ?? null };
}

// a person who picked a side, flagged if it's the person the call is about
function pickFace(p: Position, users: Map<string, Pick<User, "displayName"> & { avatar?: User["avatar"] }>) {
  const face = previewFace(p.uid, users);
  return p.onSelf ? { ...face, onSelf: true } : face;
}

// the public preview of a call, for people who open a shared link before signing in.
// only what the shared-link screen shows: each side's total but nobody's own stake, no creator,
// no invite code, and how many reactions (not who or which).
// null means it shouldn't have one: it's settled, voided, being disputed, or the subject took it down
export function buildPreview(
  call: Prediction,
  arenaName: string,
  positions: Position[],
  users: Map<string, Pick<User, "displayName"> & { avatar?: User["avatar"] }>,
  reactionCount: number
): PublicPreview | null {
  if (call.status !== "open" || !call.text) return null;

  // each side's faces, the tokens on it (for the ring and the pot), and its multiplier
  const side = (s: "yes" | "no") => ({
    faces: positions.filter((p) => p.side === s).map((p) => pickFace(p, users)),
    total: positions.filter((p) => p.side === s).reduce((sum, p) => sum + p.stake, 0),
    multiplier: sideMultiplier(positions, s),
  });

  const preview: PublicPreview = {
    arenaName,
    text: call.text,
    subject: call.subjectId ? previewFace(call.subjectId, users) : null,
    subjectLabel: call.subjectId ? null : call.subjectLabel,
    closesAt: picksCloseAt(call),
    deadline: call.deadline,
    yes: side("yes"),
    no: side("no"),
    reactions: reactionCount,
  };
  if (call.punishment) preview.punishment = call.punishment;
  // over/under says OVER / UNDER with its number, multiple choice shows each option
  const kind = call.kind ?? "yesNo";
  if (kind === "overUnder") Object.assign(preview, { kind, number: call.number });
  if (kind === "multi") {
    preview.kind = kind;
    preview.options = (call.options ?? []).map((o) => ({
      id: o.id,
      label: o.label,
      face: o.uid ? previewFace(o.uid, users) : null,
      faces: positions.filter((p) => p.side === o.id).map((p) => pickFace(p, users)),
      total: positions.filter((p) => p.side === o.id).reduce((sum, p) => sum + p.stake, 0),
      multiplier: sideMultiplier(positions, o.id),
    }));
  }
  return preview;
}

// ---------- the card when someone texts a call link (iMessage, Discord, ...) ----------
// built only from the public preview, so it never has more than the shared-link screen

// "Settles Fri, Dec 5". there's no way to know whose timezone, so it's Central like the app's default
export function settlesLabel(deadline: number, timeZone = DEFAULT_TIME_ZONE): string {
  const day = new Date(deadline).toLocaleDateString("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" });
  return `Settles ${day}`;
}

// each side with how many picked it and the tokens on it: "YES 3 · 40", "Ben 2 · 15"
export function previewSides(preview: PublicPreview): { label: string; people: number; total: number }[] {
  if (preview.kind === "multi") return (preview.options ?? []).map((o) => ({ label: o.label, people: o.faces.length, total: o.total }));
  const names = preview.kind === "overUnder" ? [`OVER ${preview.number}`, `UNDER ${preview.number}`] : ["YES", "NO"];
  return [
    { label: names[0], people: preview.yes.faces.length, total: preview.yes.total },
    { label: names[1], people: preview.no.faces.length, total: preview.no.total },
  ];
}

export function previewPot(preview: PublicPreview): number {
  return previewSides(preview).reduce((sum, s) => sum + s.total, 0);
}

// the line under the title: "About Maya · YES 3 · NO 2 · Pot 80 · Settles Fri, Dec 5"
export function previewSummary(preview: PublicPreview): string {
  const about = preview.subject ? `About ${preview.subject.name}` : preview.subjectLabel ? `About ${preview.subjectLabel}` : null;
  const sides = previewSides(preview).map((s) => `${s.label} ${s.people}`);
  const when = preview.deadline ? settlesLabel(preview.deadline) : null;
  return [about, ...sides, `Pot ${previewPot(preview)}`, when].filter(Boolean).join(" · ");
}
