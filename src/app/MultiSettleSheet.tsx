"use client";

import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { errorText, settleSummary } from "@/format";
import { sideName } from "@/lib/kinds";
import { Arena, Position, Prediction, Side } from "@/lib/types";
import BottomSheet from "./ui/BottomSheet";
import Avatar, { Face } from "./ui/Avatar";
import { optionFace } from "./ui/OptionBars";

// settling a multiple choice call: pick which option happened, or "It didn't happen", which
// refunds everyone. then the usual confirm step saying what it does to tokens
export default function MultiSettleSheet({
  open,
  onClose,
  call,
  positions,
  arena,
  myUid,
  nameOf,
  faceFor,
  early = false,
}: {
  open: boolean;
  onClose: () => void;
  call: Prediction;
  positions: Position[];
  arena: Pick<Arena, "name"> | null;
  myUid: string;
  nameOf: (uid: string) => string;
  faceFor: (uid: string) => Face;
  early?: boolean; // before the deadline: settling closes picks right away
}) {
  const [choice, setChoice] = useState<Side | "none" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function settle() {
    if (!choice) return;
    setSaving(true);
    setError("");
    try {
      await httpsCallable(functions, "resolveCall")({ predictionId: call.id, outcome: choice });
      onClose();
    } catch (err) {
      setError(errorText(err, "Something went wrong"));
    }
    setSaving(false);
  }

  const label = choice === "none" ? "It didn't happen" : sideName(call, choice);

  return (
    <BottomSheet open={open} onClose={onClose} title="Settle your call">
      <div className="settle-sheet">
        <p className="settle-sheet-question">{call.text}</p>
        {!confirming ? (
          <>
            <p className="muted">Pick what actually happened.</p>
            <ul className="settle-radios">
              {(call.options ?? []).map((o) => (
                <li key={o.id}>
                  <button type="button" className={choice === o.id ? "settle-radio on" : "settle-radio"} onClick={() => setChoice(o.id)}>
                    <span className="radio" aria-hidden="true" />
                    <Avatar face={optionFace(o, faceFor)} size={36} />
                    <span>{o.label}</span>
                  </button>
                </li>
              ))}
              <li className="settle-radio-none">
                <button type="button" className={choice === "none" ? "settle-radio on" : "settle-radio"} onClick={() => setChoice("none")}>
                  <span className="radio" aria-hidden="true" />
                  <span>It didn&apos;t happen (refund everyone)</span>
                </button>
              </li>
            </ul>
            <button type="button" className="card-button" disabled={!choice} onClick={() => setConfirming(true)}>
              {choice ? `Settle: ${label}` : "Pick what happened"}
            </button>
            <p className="muted small">Everyone in {arena?.name ?? "the arena"} has 24 hours to dispute it.</p>
          </>
        ) : (
          <>
            {/* nothing is saved until they confirm, and it says exactly what it'll do */}
            <p className="settle-confirm">
              <strong>{early ? "Settle early" : "Settle"} as {label}?</strong>{" "}
              {early && "Picks close now, so nobody else can pick a side. "}
              {choice === "none" ? "Everyone gets their tokens back, and nobody's Glory moves." : settleSummary(call, positions, choice!, myUid, nameOf)}
            </p>
            <button type="button" className="card-button" onClick={settle} disabled={saving}>
              {saving ? "Settling..." : `Settle as ${label}`}
            </button>
            <button type="button" className="link-button" onClick={() => setConfirming(false)} disabled={saving}>
              Go back
            </button>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    </BottomSheet>
  );
}
