import { PublicPreview } from "@/lib/types";
import Avatar from "./ui/Avatar";
import AvatarStack from "./ui/AvatarStack";
import SplitRing, { SelfTag } from "./ui/SplitRing";
import SignInButton from "./SignInButton";
import InviteSteps from "./InviteSteps";
import Logo from "./ui/Logo";
import Punishment from "./ui/Punishment";

// a shared call link, opened by someone who's signed out (probably from a group chat).
// shows the call from its public preview (previews/{callId}), then "Join [arena] with Google".
// if the call has no preview anymore (it's settled), it's just the arena
export default function SharedCallInvite({
  arenaName,
  preview,
  canJoin,
}: {
  arenaName: string;
  preview: PublicPreview | null;
  canJoin: boolean; // the link has the arena's invite code, so signing in joins it
}) {
  // one line to pull them in
  let hook = "Your friends are making calls about each other. Get in and pick a side.";
  if (preview?.kind === "multi") {
    hook = "Your friends are picking. Which one is it?";
  } else if (preview) {
    const { yes, no } = preview;
    if (yes.faces.length + no.faces.length === 0) hook = "Nobody's picked a side yet. Be first.";
    else if (no.faces.length === 1 && yes.faces.length > 1) hook = `${no.faces[0].name} is the only one saying no. Think they're right?`;
    else if (yes.faces.length === 1 && no.faces.length > 1) hook = `${yes.faces[0].name} is the only one saying yes. Think they're right?`;
    else {
      const says = (n: number) => `${n} ${n === 1 ? "says" : "say"}`;
      hook = `${says(yes.faces.length)} yes, ${says(no.faces.length)} no. Where are you?`;
    }
  }

  const picksOpen = preview ? Date.now() < preview.closesAt : false;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

  return (
    <main className="invite">
      <Logo full />
      {/* just the name: arenas are often named "... Arena" already */}
      <p className="arena-tag">{arenaName}</p>

      {preview && (
        <>
          <div className="invite-who">
            {preview.kind === "multi" ? (
              <span>A multiple choice call</span>
            ) : preview.subject ? (
              <>
                <Avatar face={preview.subject} size={34} />
                <span>A call about {preview.subject.name}</span>
              </>
            ) : (
              <>
                <Avatar face={{ uid: `label:${preview.subjectLabel}`, name: preview.subjectLabel ?? "?" }} size={34} />
                <span>A call about {preview.subjectLabel}</span>
              </>
            )}
          </div>

          <div className="card invite-call">
            <p className="invite-call-text">{preview.text}</p>
            <Punishment text={preview.punishment} onCream />
            {preview.kind === "multi" ? (
              <ul className="option-bars">
                {(preview.options ?? []).map((o) => (
                  <li key={o.id} className="preview-option">
                    <Avatar face={o.face ?? { uid: `label:${o.label}`, name: o.label }} size={26} />
                    <span className="option-label one-line">{o.label}</span>
                    <AvatarStack faces={o.faces} size={22} ring="var(--cream)" />
                    <span className="option-right">
                      {o.multiplier ? `${o.multiplier.toFixed(1)}x` : picksOpen ? "be first" : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
            <SplitRing
              yesLabel={preview.kind === "overUnder" ? `OVER ${preview.number}` : "YES"}
              noLabel={preview.kind === "overUnder" ? `UNDER ${preview.number}` : "NO"}
              yesCount={preview.yes.faces.length}
              noCount={preview.no.faces.length}
              yesTotal={preview.yes.total}
              noTotal={preview.no.total}
              state={picksOpen ? "open" : "closed"}
            />
            )}
            {preview.kind !== "multi" && (
            <div className="call-people">
              <span className="call-people-side">
                <AvatarStack faces={preview.yes.faces} size={26} ring="var(--cream)" />
                {preview.yes.faces.some((f) => f.onSelf) && <SelfTag />}
              </span>
              <span className="call-people-side">
                {preview.no.faces.some((f) => f.onSelf) && <SelfTag />}
                <AvatarStack faces={preview.no.faces} size={26} ring="var(--cream)" />
              </span>
            </div>
            )}
            <div className="invite-call-foot">
              <span>
                <strong>{plural(preview.reactions, "reaction")}</strong>
              </span>
            </div>
          </div>
        </>
      )}

      <p className="invite-hook">{hook}</p>
      <SignInButton label={canJoin ? `Join ${arenaName} with Google` : "Sign in with Google"} />
      <InviteSteps />
    </main>
  );
}
