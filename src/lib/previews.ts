import { Comment, Position, Prediction, PublicPreview, User } from "./types";
import { sideMultiplier } from "./ranks";
import { picksCloseAt } from "./resolve";

// a person on the public preview: first name and photo only. the uid is just there so a face
// with no photo gets the same color it has in the app
function previewFace(uid: string, users: Map<string, Pick<User, "displayName" | "photoURL">>) {
  const user = users.get(uid);
  return { uid, name: user?.displayName.split(" ")[0] ?? "Someone", photoURL: user?.photoURL ?? null };
}

// a person who picked a side, flagged if it's the person the call is about
function pickFace(p: Position, users: Map<string, Pick<User, "displayName" | "photoURL">>) {
  const face = previewFace(p.uid, users);
  return p.onSelf ? { ...face, onSelf: true } : face;
}

// the public preview of a call, for people who open a shared link before signing in.
// only what the shared-link screen shows: each side's total but nobody's own stake, no creator,
// no invite code, nothing anyone said.
// null means it shouldn't have one: it's settled, voided, being disputed, or the subject took it down
export function buildPreview(
  call: Prediction,
  arenaName: string,
  positions: Position[],
  users: Map<string, Pick<User, "displayName" | "photoURL">>,
  thread: Pick<Comment, "reaction">[]
): PublicPreview | null {
  if (call.status !== "open" || !call.text) return null;

  // each side's faces, the tokens on it (for the ring and the pot), and its multiplier
  const side = (s: "yes" | "no") => ({
    faces: positions.filter((p) => p.side === s).map((p) => pickFace(p, users)),
    total: positions.filter((p) => p.side === s).reduce((sum, p) => sum + p.stake, 0),
    multiplier: sideMultiplier(positions, s),
  });

  return {
    arenaName,
    text: call.text,
    subject: call.subjectId ? previewFace(call.subjectId, users) : null,
    subjectLabel: call.subjectId ? null : call.subjectLabel,
    closesAt: picksCloseAt(call),
    yes: side("yes"),
    no: side("no"),
    reactions: thread.filter((m) => m.reaction).length,
    comments: thread.filter((m) => !m.reaction).length,
  };
}
