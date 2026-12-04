"use client";

import { useState } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { useCallPositions, useCalls } from "@/hooks";
import { errorText, formatGlory, statusLine, timeLeft } from "@/format";
import { picksCloseAt } from "@/lib/resolve";
import { canVote, votingEndsAt } from "@/lib/disputes";
import { ChatMessage, Side } from "@/lib/types";
import { CallRing, SelfTag } from "./ui/SplitRing";
import SidePill from "./ui/SidePill";
import { Face } from "./ui/Avatar";
import { kindOf, sideColor, sideName, sidesOf } from "@/lib/kinds";
import { flippedSide } from "@/lib/disputes";
import { Prediction } from "@/lib/types";
import Punishment from "./ui/Punishment";

// a YES / NO button (OVER / UNDER, or an option in its own color)
export function choiceClass(call: Prediction, side: Side): string {
  if (kindOf(call) === "multi") return "card-choice option";
  return `card-choice ${side}`;
}
export function choiceStyle(call: Prediction, side: Side): React.CSSProperties | undefined {
  if (kindOf(call) !== "multi") return undefined;
  const i = sidesOf(call).indexOf(side);
  return { background: sideColor(call, side), color: i >= 2 ? "var(--cream)" : "var(--on-side)" };
}

// what a dispute vote is between: the creator's result and the disputer's. yes before no
export function voteChoices(call: Prediction): Side[] {
  const both = [call.outcome as Side, flippedSide(call)];
  return kindOf(call) === "multi" ? both : both.sort((a) => (a === "yes" ? -1 : 1));
}

// the cards the app posts in an arena's chat. each one reads its call live, so the ring,
// the time left, and the buttons are always current

const first = (name: string) => name.split(" ")[0];

// "MAYA POSTED A CALL": the call, a small ring, when picks close, and YES / NO straight from the chat
export function CallPostedCard({
  message,
  myUid,
  nameOf,
  faceFor,
}: {
  message: ChatMessage;
  myUid: string;
  nameOf: (uid: string) => string;
  faceFor?: (uid: string) => Face;
}) {
  const callId = message.callId!;
  const call = useCalls([callId])[callId];
  const positions = useCallPositions([callId])[callId] ?? [];
  const now = Date.now();
  const mine = positions.find((p) => p.uid === myUid);
  const poster = message.uid === myUid ? "You" : first(nameOf(message.uid));

  if (!call || !call.text) {
    return (
      <div className="chat-card call-card">
        <p className="chat-card-label">{poster} posted a call</p>
        <p className="muted-on-white">This call was taken down.</p>
      </div>
    );
  }

  const picksOpen = call.status === "open" && now < picksCloseAt(call);
  return (
    <div className="chat-card call-card">
      <p className="chat-card-label">{poster} posted a call</p>
      <Link href={`/call/${call.id}`} className="chat-card-title">
        {call.text}
      </Link>
      <Punishment text={call.punishment} onCream />
      <CallRing call={call} positions={positions} now={now} faceFor={faceFor} />
      <p className="chat-card-status one-line">{statusLine(call, picksCloseAt(call), now, nameOf(call.creatorId))}</p>
      {mine ? (
        <p className="chat-card-mine">
          You picked <SidePill call={call} side={mine.side} /> {mine.onSelf && <SelfTag />}
        </p>
      ) : (
        picksOpen && (
          // tapping one opens the pick on the call page with that side chosen
          <div className={kindOf(call) === "multi" ? "chat-card-sides options" : "chat-card-sides"}>
            {sidesOf(call).map((side) => (
              <Link key={side} href={`/call/${call.id}?side=${side}`} className={choiceClass(call, side)} style={choiceStyle(call, side)}>
                {sideName(call, side)}
              </Link>
            ))}
          </div>
        )
      )}
    </div>
  );
}

// "SETTLED": the result, who settled it, and how it went for everyone who picked
export function SettledCard({ message, myUid, nameOf }: { message: ChatMessage; myUid: string; nameOf: (uid: string) => string }) {
  const callId = message.callId!;
  const call = useCalls([callId])[callId];
  const who = (uid: string) => (uid === myUid ? "You" : first(nameOf(uid)));

  return (
    <div className="chat-card settled-card">
      <p className="chat-card-label">
        Settled {call ? <SidePill call={call} side={message.outcome} /> : <span className={`side-pill ${message.outcome}`}>{message.outcome?.toUpperCase()}</span>}
      </p>
      <Link href={`/call/${callId}`} className="chat-card-title">
        {call?.text || "A call"}
      </Link>
      {message.outcome !== "push" && <Punishment text={call?.punishment} onCream />}
      <p className="chat-card-status">
        {message.byVote ? "Changed by a vote" : `Settled ${call?.settledEarly ? "early " : ""}by ${who(message.uid)}`}
      </p>
      {message.outcome === "push" ? (
        <p className="settled-push">It was a push. Everyone got their tokens back, and nobody&apos;s Glory moved.</p>
      ) : (
      <ul className="settled-lines">
        {(message.results ?? []).map((r) => (
          <li key={r.uid} className={r.won ? "win" : "loss"}>
            <strong>{who(r.uid)}</strong> {r.won ? "called it" : "missed"}{" "}
            {/* a pick on yourself never moves Glory, and nothing on it moves nothing */}
            {r.onSelf ? <SelfTag /> : r.glory !== 0 && (r.won ? `+${formatGlory(r.glory)} GLORY` : `−${formatGlory(Math.abs(r.glory))}`)}
          </li>
        ))}
      </ul>
      )}
    </div>
  );
}

// "JAKE DISPUTED A CALL": vote on what really happened, right from the chat
export function DisputeCard({
  message,
  myUid,
  memberIds,
  nameOf,
}: {
  message: ChatMessage;
  myUid: string;
  memberIds: string[];
  nameOf: (uid: string) => string;
}) {
  const callId = message.callId!;
  const call = useCalls([callId])[callId];
  const [vote, setVote] = useState<Side | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const who = (uid: string) => (uid === myUid ? "You" : first(nameOf(uid)));

  async function send() {
    if (!vote) return;
    setError("");
    setWorking(true);
    try {
      await httpsCallable(functions, "voteOnDispute")({ predictionId: callId, side: vote });
      setVote(null);
    } catch (err) {
      setError(errorText(err, "Couldn't save your vote"));
    }
    setWorking(false);
  }

  if (!call) return null;
  const now = Date.now();
  const votes = call.votes ?? {};
  const myVote = votes[myUid];
  const canIVote = !canVote(call, myUid, memberIds.includes(myUid), now);

  return (
    <div className="chat-card dispute-card">
      <p className="chat-card-label">{who(message.uid)} disputed a call</p>
      <Link href={`/call/${callId}`} className="chat-card-title">
        {call.text}
      </Link>

      {call.status === "disputed" ? (
        <>
          <p className="chat-card-status">
            Settled {sideName(call, call.outcome)}. What really happened? · {Object.keys(votes).length} of {memberIds.length} voted ·{" "}
            {timeLeft(votingEndsAt(call), now)}
          </p>
          {myVote && (
            <p className="chat-card-mine">
              You voted <SidePill call={call} side={myVote} />
            </p>
          )}
          {canIVote && !vote && (
            // the vote is between the creator's result and the disputer's
            <div className="chat-card-sides">
              {voteChoices(call).map((side) => (
                <button key={side} type="button" className={choiceClass(call, side)} style={choiceStyle(call, side)} onClick={() => setVote(side)}>
                  {sideName(call, side)}
                </button>
              ))}
            </div>
          )}
          {/* a vote can't be changed, so it asks first */}
          {canIVote && vote && (
            <div className="chat-card-confirm">
              <p>
                Vote <strong>{sideName(call, vote)}</strong>? You can&apos;t change it.
              </p>
              <div className="card-actions">
                <button type="button" className="card-button" onClick={send} disabled={working}>
                  {working ? "Voting..." : `Vote ${sideName(call, vote)}`}
                </button>
                <button type="button" className="link-button" onClick={() => setVote(null)} disabled={working}>
                  Go back
                </button>
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="chat-card-status">
          {call.disputeResult === "flipped"
            ? `The vote changed it to ${sideName(call, call.outcome)}.`
            : `The vote kept it as ${sideName(call, call.outcome)}.`}
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
