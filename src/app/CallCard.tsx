import Link from "next/link";
import { callText, statusLine } from "@/format";
import { picksCloseAt } from "@/lib/resolve";
import { Position, Prediction } from "@/lib/types";
import Avatar, { Face } from "./ui/Avatar";
import AvatarStack from "./ui/AvatarStack";
import { CallRing, SelfTag } from "./ui/SplitRing";
import PersonLink from "./ui/PersonLink";
import { CallReactions } from "./ui/Reactions";
import { isPlusKind, kindOf } from "@/lib/kinds";

// a face for whatever the call is about: the person, or the label ("the weather") as an icon
export function subjectFace(call: Prediction, faceFor: (uid: string) => Face): Face {
  if (call.subjectId) return faceFor(call.subjectId);
  // a multiple choice call isn't about one thing, so it shows who made it
  if (!call.subjectLabel) return faceFor(call.creatorId);
  return { uid: `label:${call.subjectLabel}`, name: call.subjectLabel ?? "?" };
}

// the faces on each side, with the "On yourself" tag by the person the call is about
export function SideFaces({
  positions,
  faceFor,
  size = 24,
  ring = "var(--cream)",
  link = false,
}: {
  positions: Position[];
  faceFor: (uid: string) => Face;
  size?: number;
  ring?: string; // the background color behind the faces
  link?: boolean; // tapping a face opens their Record
}) {
  const yes = positions.filter((p) => p.side === "yes");
  const no = positions.filter((p) => p.side === "no");
  // multiple choice picks aren't yes or no, and the option bars already show them
  if (positions.some((p) => p.side !== "yes" && p.side !== "no")) return null;
  return (
    <div className="call-people">
      <span className="call-people-side">
        <AvatarStack faces={yes.map((p) => faceFor(p.uid))} size={size} max={5} ring={ring} link={link} />
        {yes.some((p) => p.onSelf) && <SelfTag />}
      </span>
      <span className="call-people-side">
        {no.some((p) => p.onSelf) && <SelfTag />}
        <AvatarStack faces={no.map((p) => faceFor(p.uid))} size={size} max={4} ring={ring} link={link} />
      </span>
    </div>
  );
}

// one call in a list on the home screen
export default function CallCard({
  call,
  positions,
  nameOf,
  faceFor,
  arenaName,
  note,
  noteTone,
  now,
  myUid,
  action,
}: {
  call: Prediction;
  positions: Position[];
  nameOf: (uid: string) => string;
  faceFor: (uid: string) => Face;
  arenaName: string;
  note?: string; // an extra bold line, like "You picked NO"
  noteTone?: "win" | "loss"; // a settled result, colored for how it went
  now: number;
  myUid: string; // for your own reactions
  action?: { label: string; href: string; quiet?: boolean }; // a button under the card ("Pick a side"), or a quiet link
}) {
  const noteLine = note && <p className={noteTone ? `call-mine ${noteTone}` : "call-mine"}>{note}</p>;

  return (
    <li className="call">
      <Link href={`/call/${call.id}`} className="plain-link call-link">
        <div className="call-top">
          <Avatar face={subjectFace(call, faceFor)} size={40} link />
          <div className="call-body">
            {isPlusKind(kindOf(call)) && (
              <p className="card-kind">
                <span className="plus-tag">PLUS</span> {kindOf(call) === "overUnder" ? `Over/under ${call.number}` : "Multiple choice"}
              </p>
            )}
            <p className={call.text ? "call-text" : "call-text removed"}>{callText(call.text)}</p>
            {/* both one line, cut off with "..." rather than wrapping */}
            <p className="call-meta one-line">
              <PersonLink uid={call.creatorId}>{nameOf(call.creatorId)}</PersonLink>
              {arenaName && <> · {arenaName}</>}
            </p>
            <p className="call-status one-line">{statusLine(call, picksCloseAt(call), now, nameOf(call.creatorId))}</p>
          </div>
        </div>

        {/* removed calls don't show who picked what */}
        {call.text && (
          <>
            <CallRing call={call} positions={positions} now={now} faceFor={faceFor} />
            <SideFaces positions={positions} faceFor={faceFor} link />
          </>
        )}

        {/* reactions on the call: tap one to add or take back yours */}
        {call.text && <CallReactions callId={call.id} myUid={myUid} />}

        {(!action || action.quiet) && noteLine}
      </Link>

      {/* outside the card's link, since a link can't go inside another link */}
      {action && (
        <div className="card-actions">
          <Link href={action.href} className={action.quiet ? "card-link" : "card-button"}>
            {action.label}
          </Link>
          {!action.quiet && noteLine}
        </div>
      )}
    </li>
  );
}

// a list of names who picked a side ("You, Sam"), you first, with the "On yourself" tag by the
// person the call is about
export function PickNames({ picks, myUid, nameOf }: { picks: Position[]; myUid: string; nameOf: (uid: string) => string }) {
  const sorted = [...picks].sort((a, b) => Number(b.uid === myUid) - Number(a.uid === myUid));
  return (
    <>
      {sorted.map((p, i) => (
        <span key={p.uid}>
          {i > 0 && ", "}
          <PersonLink uid={p.uid}>{p.uid === myUid ? "You" : nameOf(p.uid).split(" ")[0]}</PersonLink>
          {p.onSelf && <> <SelfTag /></>}
        </span>
      ))}
    </>
  );
}
