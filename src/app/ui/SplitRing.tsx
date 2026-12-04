import { formatMultiplier } from "@/lib/ranks";
import { picksCloseAt } from "@/lib/resolve";
import { Position, Prediction, Side } from "@/lib/types";
import { kindOf, sideName } from "@/lib/kinds";
import OptionBars from "./OptionBars";
import { Face } from "./Avatar";

// YES vs NO as a ring: each side's share of the pot, with the pot in the middle, and a legend with
// one row per side ("4 people · 80" and its multiplier). replaces the old split bar everywhere.
// open calls show multipliers ("be first" on an empty side), closed ones never say "be first",
// and settled ones show who called it instead of multipliers
export default function SplitRing({
  yesCount,
  noCount,
  yesTotal,
  noTotal,
  state,
  outcome = null,
  big = false,
  yesLabel = "YES",
  noLabel = "NO",
}: {
  yesCount: number;
  noCount: number;
  yesTotal: number; // tokens on each side
  noTotal: number;
  state: "open" | "closed" | "settled"; // open = picks still open
  outcome?: Side | null; // for settled calls
  big?: boolean; // the call page version (about 150px), cards are about 76px
  yesLabel?: string; // "OVER" on an over/under
  noLabel?: string; // "UNDER"
}) {
  const pot = yesTotal + noTotal;

  // how much of the ring each side gets: by tokens, or by people if nobody put tokens in yet
  let yesShare = 0;
  let noShare = 0;
  if (pot > 0) {
    yesShare = yesTotal / pot;
    noShare = noTotal / pot;
  } else if (yesCount + noCount > 0) {
    yesShare = yesCount / (yesCount + noCount);
    noShare = noCount / (yesCount + noCount);
  }

  // the ring is two arcs on one circle, starting at the top, with a small gap where they meet
  const r = 40;
  const around = 2 * Math.PI * r;
  const gap = yesShare > 0 && noShare > 0 ? around * 0.025 : 0;
  const yesLength = Math.max(yesShare * around - gap, 0);
  const noLength = Math.max(noShare * around - gap, 0);

  // what goes on the right of each legend row
  function right(side: Side, count: number, total: number): { text: string; className: string } {
    if (state === "settled") {
      if (outcome === "push") return { text: "Push", className: "" };
      return outcome === side ? { text: "Called it", className: "win" } : { text: "Missed", className: "loss" };
    }
    if (count === 0) return state === "open" ? { text: "be first", className: "be-first" } : { text: "—", className: "" };
    if (total === 0) return { text: "—", className: "" };
    return { text: formatMultiplier(pot / total), className: "mult" };
  }

  const people = (n: number) => (n === 0 ? "Nobody yet" : `${n} ${n === 1 ? "person" : "people"}`);

  const row = (side: Side, count: number, total: number) => {
    const end = right(side, count, total);
    return (
      <div className="ring-row">
        <span className={`ring-dot ${side}`} />
        <span className="ring-side">{side === "yes" ? yesLabel : noLabel}</span>
        <span className="ring-meta">
          {people(count)}
          {count > 0 && ` · ${total}`}
        </span>
        <span className={`ring-right ${end.className}`}>{end.text}</span>
      </div>
    );
  };

  return (
    <div className={big ? "split-ring big" : "split-ring"}>
      <div className="ring" role="img" aria-label={`${yesLabel} ${yesCount} with ${yesTotal} tokens, ${noLabel} ${noCount} with ${noTotal} tokens`}>
        <svg viewBox="0 0 100 100">
          <circle className="ring-track" cx="50" cy="50" r={r} />
          {yesLength > 0 && (
            <circle
              className="ring-arc yes"
              cx="50"
              cy="50"
              r={r}
              strokeDasharray={`${yesLength} ${around - yesLength}`}
              strokeDashoffset={-gap / 2}
            />
          )}
          {noLength > 0 && (
            <circle
              className="ring-arc no"
              cx="50"
              cy="50"
              r={r}
              strokeDasharray={`${noLength} ${around - noLength}`}
              strokeDashoffset={-(yesShare * around + gap / 2)}
            />
          )}
        </svg>
        <div className="ring-center">
          <span className="ring-pot">{pot}</span>
          <span className="ring-pot-label">Pot</span>
        </div>
      </div>
      <div className="ring-legend">
        {row("yes", yesCount, yesTotal)}
        {row("no", noCount, noTotal)}
      </div>
    </div>
  );
}

// the little tag next to a pick made by the person the call is about
export function SelfTag() {
  return <span className="self-tag">On yourself</span>;
}

// which version of the ring a call gets: picks open, picks closed (not settled yet, or didn't count), or settled
export function ringState(call: Prediction, now: number): "open" | "closed" | "settled" {
  if (call.status === "resolved" || call.status === "disputed") return "settled";
  if (call.status === "open" && now < picksCloseAt(call)) return "open";
  return "closed";
}

// the ring for a call, from everyone's picks. multiple choice calls get a bar per option instead
export function CallRing({
  call,
  positions,
  now,
  big = false,
  faceFor,
}: {
  call: Prediction;
  positions: Position[];
  now: number;
  big?: boolean;
  faceFor?: (uid: string) => Face; // for the faces on person options
}) {
  if (kindOf(call) === "multi") return <OptionBars call={call} positions={positions} state={ringState(call, now)} faceFor={faceFor} />;
  const yes = positions.filter((p) => p.side === "yes");
  const no = positions.filter((p) => p.side === "no");
  const sum = (list: Position[]) => list.reduce((total, p) => total + p.stake, 0);
  return (
    <SplitRing
      yesCount={yes.length}
      noCount={no.length}
      yesTotal={sum(yes)}
      noTotal={sum(no)}
      state={ringState(call, now)}
      outcome={call.outcome}
      big={big}
      yesLabel={sideName(call, "yes")}
      noLabel={sideName(call, "no")}
    />
  );
}
