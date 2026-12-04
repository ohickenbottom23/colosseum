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
import { choiceClass, choiceStyle } from "./ChatCards";
import { kindOf, PUSH, settleLabel, sideName, sidesOf } from "@/lib/kinds";
import MultiSettleSheet from "./MultiSettleSheet";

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
  const [sheetOpen, setSheetOpen] = useState(false); // multiple choice settles in a sheet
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
        <CallRing call={call} positions={positions} now={now} faceFor={faceFor} />
      </Link>

      {kindOf(call) === "multi" ? (
        <>
          <div className="settle-buttons">
            <button type="button" className="card-button" onClick={() => setSheetOpen(true)}>
              Settle it
            </button>
          </div>
          <MultiSettleSheet
            open={sheetOpen}
            onClose={() => setSheetOpen(false)}
            call={call}
            positions={positions}
            arena={null}
            myUid={myUid}
            nameOf={nameOf}
            faceFor={faceFor}
          />
        </>
      ) : !outcome ? (
        <>
          <div className="settle-buttons">
            {/* "It happened" / "It didn't", or "It went over" / "It went under" */}
            {sidesOf(call).map((side) => (
              <button key={side} type="button" className={choiceClass(call, side)} style={choiceStyle(call, side)} onClick={() => setOutcome(side)}>
                {settleLabel(call, side)}
              </button>
            ))}
          </div>
          {/* nobody wins or loses: everyone's tokens back */}
          <button type="button" className="link-button push-link" onClick={() => setOutcome(PUSH)}>
            Push (refund everyone)
          </button>
        </>
      ) : (
        <div className="settle-inline">
          <p className="settle-confirm">
            <strong>Settle as {sideName(call, outcome)}?</strong> {settleSummary(call, positions, outcome, myUid, nameOf)}
          </p>
          <div className="card-actions">
            <button type="button" className="card-button" onClick={settle} disabled={saving}>
              {saving ? "Settling..." : `Settle as ${sideName(call, outcome)}`}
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
