"use client";

import { useState } from "react";
import Link from "next/link";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { errorText, settleSummary, shortTime } from "@/format";
import { RESOLVE_WINDOW_MS } from "@/lib/constants";
import { Position, Prediction, Side } from "@/lib/types";
import { CallRing } from "./ui/SplitRing";
import Avatar, { Face } from "./ui/Avatar";
import { subjectFace } from "./CallCard";

// one of your calls past its deadline, on Home. "It happened" or "It didn't" shows what settling
// it does to everyone's tokens first, and nothing is saved until you confirm
export default function SettleItCard({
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
  const [outcome, setOutcome] = useState<Side | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const end = call.deadline + RESOLVE_WINDOW_MS;

  async function settle() {
    if (!outcome) return;
    setError("");
    setSaving(true);
    try {
      await httpsCallable(functions, "resolveCall")({ predictionId: call.id, outcome });
    } catch (err) {
      setError(errorText(err, "Something went wrong"));
      setSaving(false);
    }
  }

  return (
    <li className="call">
      <Link href={`/call/${call.id}`} className="plain-link call-link">
        <div className="call-top">
          <Avatar face={subjectFace(call, faceFor)} size={40} link />
          <div className="call-body">
            <p className="call-text">{call.text}</p>
            <p className="call-status one-line">{end > now ? `${shortTime(end - now)} left to settle` : "Time to settle is up"}</p>
          </div>
        </div>
        <CallRing call={call} positions={positions} now={now} />
      </Link>

      {!outcome ? (
        <div className="settle-buttons">
          <button type="button" className="card-choice yes" onClick={() => setOutcome("yes")}>
            It happened
          </button>
          <button type="button" className="card-choice no" onClick={() => setOutcome("no")}>
            It didn&apos;t
          </button>
        </div>
      ) : (
        <div className="settle-inline">
          <p className="settle-confirm">
            <strong>Settle as {outcome.toUpperCase()}?</strong> {settleSummary(call, positions, outcome, myUid, nameOf)}
          </p>
          <div className="card-actions">
            <button type="button" className="card-button" onClick={settle} disabled={saving}>
              {saving ? "Settling..." : `Settle as ${outcome.toUpperCase()}`}
            </button>
            <button type="button" className="link-button" onClick={() => setOutcome(null)} disabled={saving}>
              Go back
            </button>
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </li>
  );
}
