"use client";

import { useState } from "react";
import { deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/firebase";
import { useReactions } from "@/hooks";
import { REACTIONS, reactionChips, reactionId, ReactionType } from "@/lib/reactions";

// reactions under a call, a chat card, or a chat message: one chip per reaction with its count,
// yours outlined in gold. tapping a chip toggles yours, and + (or a long press on a message)
// pops up the whole set. path is where the thing lives: ["predictions", id] or
// ["arenas", arenaId, "messages", id]. the rules only let you add and remove your own
export default function Reactions({
  path,
  myUid,
  pickerOpen,
  setPickerOpen,
  extra,
  addWhenEmpty = true,
}: {
  path: string[];
  myUid: string;
  pickerOpen: boolean;
  setPickerOpen: (open: boolean) => void;
  extra?: React.ReactNode; // more in the pop-up bar, like Delete on your own message
  addWhenEmpty?: boolean; // chat bubbles skip the + until someone reacts (a long press adds the first)
}) {
  const reactions = useReactions(path);
  const chips = reactionChips(reactions, myUid);
  if (chips.length === 0 && !addWhenEmpty && !pickerOpen) return null;

  async function toggle(type: ReactionType, mine: boolean) {
    const ref = doc(db, ...(path as [string, ...string[]]), "reactions", reactionId(myUid, type));
    try {
      if (mine) await deleteDoc(ref);
      else await setDoc(ref, { uid: myUid, type, createdAt: serverTimestamp() });
    } catch (err) {
      console.error("Saving a reaction failed", err);
    }
  }

  // reactions often sit inside a card that's a link, so taps here stay here
  const stop = (e: React.SyntheticEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="reactions" onClick={stop}>
      {chips.map((chip) => (
        <button
          key={chip.type}
          type="button"
          className={chip.mine ? "reaction-chip mine" : "reaction-chip"}
          onClick={() => toggle(chip.type, chip.mine)}
          aria-label={`${chip.label}, ${chip.count}${chip.mine ? ", yours" : ""}`}
        >
          <span>{chip.label}</span> {chip.count}
        </button>
      ))}
      {(chips.length > 0 || addWhenEmpty) && (
        <button type="button" className="reaction-chip add" onClick={() => setPickerOpen(true)} aria-label="Add a reaction">
          +
        </button>
      )}

      {pickerOpen && (
        <>
          {/* tapping anywhere else closes it */}
          <div className="picker-backdrop" onClick={() => setPickerOpen(false)} />
          <div className="reaction-picker" role="menu">
            <div className="picker-set">
              {REACTIONS.map((r) => {
                const mine = reactions.some((x) => x.uid === myUid && x.type === r.type);
                return (
                  <button
                    key={r.type}
                    type="button"
                    role="menuitem"
                    className={mine ? "picker-item mine" : "picker-item"}
                    onClick={() => {
                      toggle(r.type, mine);
                      setPickerOpen(false);
                    }}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
            {extra}
          </div>
        </>
      )}
    </div>
  );
}

// reactions on a call (call page, home cards), with the pop-up managed here
export function CallReactions({ callId, myUid }: { callId: string; myUid: string }) {
  const [open, setOpen] = useState(false);
  return <Reactions path={["predictions", callId]} myUid={myUid} pickerOpen={open} setPickerOpen={setOpen} />;
}
