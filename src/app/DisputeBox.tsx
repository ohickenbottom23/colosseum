"use client";

import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { errorText, timeLeft } from "@/format";
import { canDispute, canVote, flippedSide, votingEndsAt } from "@/lib/disputes";
import { isPush, kindOf, sideName, sidesOf } from "@/lib/kinds";
import { choiceClass, choiceStyle, voteChoices } from "./ChatCards";
import { DISPUTE_WINDOW_MS } from "@/lib/constants";
import { Position, Prediction, Side } from "@/lib/types";

// on the call page after it's settled: dispute the result, vote on a dispute,
// or see how a vote came out. both steps ask first, since neither can be undone
export default function DisputeBox({
  call,
  positions,
  memberIds,
  myUid,
  nameOf,
  startOpen = false,
}: {
  call: Prediction;
  positions: Position[];
  memberIds: string[]; // everyone in the arena gets a vote
  myUid: string;
  nameOf: (uid: string) => string;
  startOpen?: boolean; // came from "Dispute it" on the result screen
}) {
  const [confirming, setConfirming] = useState(startOpen);
  const [vote, setVote] = useState<Side | null>(null);
  const [disputeSide, setDisputeSide] = useState<Side | null>(null); // multiple choice: which option really won
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");

  const now = Date.now();
  const pickedASide = positions.some((p) => p.uid === myUid);
  const firstName = (uid: string) => (uid === myUid ? "You" : nameOf(uid).split(" ")[0]);

  async function send(name: "disputeCall" | "voteOnDispute", data: object) {
    setError("");
    setWorking(true);
    try {
      await httpsCallable(functions, name)({ predictionId: call.id, ...data });
      setConfirming(false);
      setVote(null);
    } catch (err) {
      setError(errorText(err, "Something went wrong"));
    }
    setWorking(false);
  }

  // how a finished vote came out (a tie shows as "didn't count" above this)
  if (call.status === "resolved" && call.disputeResult === "upheld") {
    return <p className="muted dispute-note">Disputed, and the vote kept it as {sideName(call, call.outcome)}.</p>;
  }
  if (call.status === "resolved" && call.disputeResult === "flipped") {
    return <p className="muted dispute-note">Disputed, and the vote changed it to {sideName(call, call.outcome)}.</p>;
  }

  // a vote is going on
  if (call.status === "disputed") {
    const votes = call.votes ?? {};
    const myVote = votes[myUid];
    const voteProblem = canVote(call, myUid, memberIds.includes(myUid), now);
    return (
      <div className="panel dispute">
        <p className="label">Disputed</p>
        <p>
          {firstName(call.disputedBy ?? "")} said it was {sideName(call, flippedSide(call))}, not {sideName(call, call.outcome)}. Everyone in the arena votes on what really
          happened. It takes a majority to change it, and a tie keeps {firstName(call.creatorId) === "You" ? "your" : `${firstName(call.creatorId)}'s`}{" "}
          result.
        </p>

        {!voteProblem && !vote && (
          <div className="settle-buttons">
            {voteChoices(call).map((side) => (
              <button key={side} type="button" className={choiceClass(call, side)} style={choiceStyle(call, side)} onClick={() => setVote(side)}>
                {sideName(call, side)}
              </button>
            ))}
          </div>
        )}
        {!voteProblem && vote && (
          <div className="form">
            <p>
              Vote that it really was <strong>{sideName(call, vote)}</strong>? You can&apos;t change your vote.
            </p>
            <button onClick={() => send("voteOnDispute", { side: vote })} disabled={working}>
              {working ? "Voting..." : `Vote ${sideName(call, vote)}`}
            </button>
            <button className="secondary" onClick={() => setVote(null)} disabled={working}>
              Go back
            </button>
          </div>
        )}
        {myVote && (
          <p>
            <strong>You voted {sideName(call, myVote)}</strong>
            {/* the creator's vote is counted for them, the way they settled it */}
            {call.creatorId === myUid && call.disputedBy !== myUid && " (how you settled it)"}
          </p>
        )}

        <p className="muted small">
          {Object.keys(votes).length} of {memberIds.length} voted · {timeLeft(votingEndsAt(call), now)}
        </p>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  // settled, and you can still dispute it
  if (canDispute(call, myUid, pickedASide, now)) return null;
  // multiple choice and pushes need you to say which side really won
  const pickSide = kindOf(call) === "multi" || isPush(call.outcome);
  return (
    <div className="dispute-start">
      {!confirming ? (
        <p>
          Think that&apos;s wrong?{" "}
          <button type="button" className="link-button" onClick={() => setConfirming(true)}>
            Dispute it
          </button>{" "}
          <span className="muted">· {timeLeft((call.resolvedAt ?? 0) + DISPUTE_WINDOW_MS, now)}</span>
        </p>
      ) : (
        <div className="form">
          <p>
            Dispute this result? Everyone in the arena gets 24 hours to vote on what really happened. It takes a majority
            to change it, and a tie keeps the result as it is. A call can only be disputed once.
          </p>
          {/* on multiple choice (or a push), say which side you think really won */}
          {pickSide && (
            <div className="settle-buttons">
              {sidesOf(call)
                .filter((side) => side !== call.outcome)
                .map((side) => (
                  <button
                    key={side}
                    type="button"
                    className={disputeSide === side ? `${choiceClass(call, side)} on` : choiceClass(call, side)}
                    style={choiceStyle(call, side)}
                    onClick={() => setDisputeSide(side)}
                  >
                    {sideName(call, side)}
                  </button>
                ))}
            </div>
          )}
          <button
            onClick={() => send("disputeCall", pickSide ? { side: disputeSide } : {})}
            disabled={working || (pickSide && !disputeSide)}
          >
            {working ? "Starting the vote..." : pickSide && !disputeSide ? "Pick what really happened" : "Start the vote"}
          </button>
          <button className="secondary" onClick={() => setConfirming(false)} disabled={working}>
            Go back
          </button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
