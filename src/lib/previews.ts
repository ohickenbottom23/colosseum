import { Position, Prediction, PublicPreview, User } from "./types";
import { sideMultiplier } from "./ranks";
import { picksCloseAt } from "./resolve";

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
