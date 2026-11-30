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

// the cards the app posts in an arena's chat. each one reads its call live, so the ring,
// the time left, and the buttons are always current

const first = (name: string) => name.split(" ")[0];

// "MAYA POSTED A CALL": the call, a small ring, when picks close, and YES / NO straight from the chat
export function CallPostedCard({ message, myUid, nameOf }: { message: ChatMessage; myUid: string; nameOf: (uid: string) => string }) {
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
      <CallRing call={call} positions={positions} now={now} />
      <p className="chat-card-status one-line">{statusLine(call, picksCloseAt(call), now, nameOf(call.creatorId))}</p>
      {mine ? (
        <p className="chat-card-mine">
          You picked <span className={`side-pill ${mine.side}`}>{mine.side.toUpperCase()}</span> {mine.onSelf && <SelfTag />}
        </p>
      ) : (
        picksOpen && (
          // tapping one opens the pick on the call page with that side chosen
          <div className="chat-card-sides">
            <Link href={`/call/${call.id}?side=yes`} className="card-choice yes">
              YES
            </Link>
            <Link href={`/call/${call.id}?side=no`} className="card-choice no">
              NO
            </Link>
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
        Settled <span className={`side-pill ${message.outcome}`}>{message.outcome?.toUpperCase()}</span>
      </p>
      <Link href={`/call/${callId}`} className="chat-card-title">
        {call?.text || "A call"}
      </Link>
      <p className="chat-card-status">{message.byVote ? "Changed by a vote" : `Settled by ${who(message.uid)}`}</p>
      <ul className="settled-lines">
        {(message.results ?? []).map((r) => (
          <li key={r.uid} className={r.won ? "win" : "loss"}>
            <strong>{who(r.uid)}</strong> {r.won ? "called it" : "missed"}{" "}
            {/* a pick on yourself never moves Glory, and nothing on it moves nothing */}
            {r.onSelf ? <SelfTag /> : r.glory !== 0 && (r.won ? `+${formatGlory(r.glory)} GLORY` : `−${formatGlory(Math.abs(r.glory))}`)}
          </li>
        ))}
      </ul>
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
            Settled {call.outcome?.toUpperCase()}. What really happened? · {Object.keys(votes).length} of {memberIds.length} voted ·{" "}
            {timeLeft(votingEndsAt(call), now)}
          </p>
          {myVote && (
            <p className="chat-card-mine">
              You voted <span className={`side-pill ${myVote}`}>{myVote.toUpperCase()}</span>
            </p>
          )}
          {canIVote && !vote && (
            <div className="chat-card-sides">
              <button type="button" className="card-choice yes" onClick={() => setVote("yes")}>
                YES
              </button>
              <button type="button" className="card-choice no" onClick={() => setVote("no")}>
                NO
              </button>
            </div>
          )}
          {/* a vote can't be changed, so it asks first */}
          {canIVote && vote && (
            <div className="chat-card-confirm">
              <p>
                Vote <strong>{vote.toUpperCase()}</strong>? You can&apos;t change it.
              </p>
              <div className="card-actions">
                <button type="button" className="card-button" onClick={send} disabled={working}>
                  {working ? "Voting..." : `Vote ${vote.toUpperCase()}`}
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
            ? `The vote changed it to ${call.outcome?.toUpperCase()}.`
            : `The vote kept it as ${call.outcome?.toUpperCase()}.`}
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
