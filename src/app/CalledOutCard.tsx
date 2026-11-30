import Link from "next/link";
import { statusLine } from "@/format";
import { picksCloseAt } from "@/lib/resolve";
import { Position, Prediction, Side } from "@/lib/types";
import Avatar, { Face } from "./ui/Avatar";
import { CallRing, SelfTag } from "./ui/SplitRing";
import { SideFaces } from "./CallCard";
import TakeDown from "./TakeDown";
import PersonLink from "./ui/PersonLink";
import { CallReactions } from "./ui/Reactions";

// an open call about you, at the top of home. you can jump in against it, or take it down
export default function CalledOutCard({
  call,
  positions,
  myUid,
  nameOf,
  faceFor,
  now,
}: {
  call: Prediction;
  positions: Position[];
  myUid: string;
  nameOf: (uid: string) => string;
  faceFor: (uid: string) => Face;
  now: number;
}) {
  const mine = positions.find((p) => p.uid === myUid);
  const creatorSide = positions.find((p) => p.uid === call.creatorId)?.side;
  // "prove them wrong" means taking the other side from whoever made the call
  const against: Side = creatorSide === "yes" ? "no" : "yes";
  const closeAt = picksCloseAt(call);
  const canPick = !mine && now < closeAt;
  const status = statusLine(call, closeAt, now, nameOf(call.creatorId));

  return (
    <li className="call called-out">
      <Link href={`/call/${call.id}`} className="plain-link call-link">
        <div className="called-out-top">
          <Avatar face={faceFor(call.creatorId)} size={34} link />
          <div className="call-body">
            <p className="label called-out-label">Called out</p>
            <p className="called-out-who one-line">
              <PersonLink uid={call.creatorId}>{nameOf(call.creatorId)}</PersonLink> made a call about you
            </p>
          </div>
        </div>
        <p className="called-out-text">{call.text}</p>
        {/* once picks close, this moves down to where the button was */}
        {canPick && <p className="call-status one-line">{status}</p>}
        <CallRing call={call} positions={positions} now={now} />
        <SideFaces positions={positions} faceFor={faceFor} link />
        <CallReactions callId={call.id} myUid={myUid} />
      </Link>

      <div className="card-actions">
        {canPick ? (
          <Link href={`/call/${call.id}?side=${against}`} className="card-button">
            Prove them wrong
          </Link>
        ) : mine ? (
          <p className="call-mine one-line">
            You picked {mine.side.toUpperCase()} <SelfTag />
          </p>
        ) : (
          <p className="call-mine one-line">{status}</p>
        )}
        <TakeDown callId={call.id} myStake={mine?.stake ?? null} label="Take it down" />
      </div>
      {canPick && <p className="called-out-note">Picks on yourself win tokens, not Glory.</p>}
    </li>
  );
}
