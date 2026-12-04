import { formatMultiplier, sideMultiplier } from "@/lib/ranks";
import { CallOption, isPush, sideColor } from "@/lib/kinds";
import { Position, Prediction, Side } from "@/lib/types";
import Avatar, { Face } from "./Avatar";

// a multiple choice option's face: the person, or a warm circle for custom text
export function optionFace(option: CallOption, faceFor?: (uid: string) => Face): Face {
  if (option.uid) return faceFor ? { ...faceFor(option.uid), name: option.label } : { uid: option.uid, name: option.label };
  return { uid: `label:${option.label}`, name: option.label };
}

const people = (n: number) => (n === 0 ? "Nobody yet" : `${n} ${n === 1 ? "person" : "people"}`);

// a multiple choice call's options, one row each: face, name, "3 people · 40 tokens", a bar for
// its share of the pot, and its return on the right ("be first" while nobody's on it, "—" once
// picks close, "Called it" / "Missed" once it's settled). this is what yes/no calls show as a ring.
// big = the call page version, where rows can be tapped to pick one
export default function OptionBars({
  call,
  positions,
  state,
  faceFor,
  big = false,
  picked = null,
  onPick,
  mine,
}: {
  call: Prediction;
  positions: Position[];
  state: "open" | "closed" | "settled";
  faceFor?: (uid: string) => Face;
  big?: boolean;
  picked?: Side | null; // the one you're about to back (gets a gold border)
  onPick?: (side: Side) => void;
  mine?: { uid: string; stake: number }; // your stake, counted in every option's return like the real thing would
}) {
  const pot = positions.reduce((sum, p) => sum + p.stake, 0);

  return (
    <ul className={big ? "option-bars big" : "option-bars"}>
      {(call.options ?? []).map((o) => {
        const on = positions.filter((p) => p.side === o.id);
        const total = on.reduce((sum, p) => sum + p.stake, 0);
        const share = pot > 0 ? total / pot : 0;

        let right = { text: "—", className: "" };
        if (state === "settled" && isPush(call.outcome)) right = { text: "Push", className: "" };
        else if (state === "settled") right = call.outcome === o.id ? { text: "Called it", className: "win" } : { text: "Missed", className: "loss" };
        else if (on.length === 0 && !mine) right = state === "open" ? { text: "be first", className: "be-first" } : right;
        else {
          // with a stake typed in, each option's return counts it, as if you picked that one
          const m = sideMultiplier(positions, o.id, mine);
          if (m) right = { text: formatMultiplier(m), className: "mult" };
        }

        const row = (
          <>
            <div className="option-top">
              <Avatar face={optionFace(o, faceFor)} size={big ? 34 : 24} />
              <div className="option-name">
                <span className="option-label one-line">{o.label}</span>
                {big && (
                  <span className="option-meta">
                    {people(on.length)} · {total} tokens
                  </span>
                )}
              </div>
              <span className={`option-right ${right.className}`}>{right.text}</span>
            </div>
            <div className="option-track">
              <span className="option-fill" style={{ width: `${share * 100}%`, background: sideColor(call, o.id) }} />
            </div>
            {!big && (
              <span className="option-meta">
                {people(on.length)} · {total} tokens
              </span>
            )}
          </>
        );

        return (
          <li key={o.id}>
            {onPick ? (
              <button type="button" className={picked === o.id ? "option-row on" : "option-row"} onClick={() => onPick(o.id)}>
                {row}
              </button>
            ) : (
              <div className={call.outcome === o.id && state === "settled" ? "option-row won" : "option-row"}>{row}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
