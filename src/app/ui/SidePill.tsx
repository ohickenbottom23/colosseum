import { kindOf, sideColor, sideName } from "@/lib/kinds";
import { Prediction, Side } from "@/lib/types";

// a side's name in its color: YES / NO, OVER / UNDER, or an option on a multiple choice call
export default function SidePill({ call, side }: { call: Pick<Prediction, "kind" | "number" | "options">; side: Side | null | undefined }) {
  if (!side) return null;
  if (kindOf(call) !== "multi") return <span className={`side-pill ${side}`}>{sideName(call, side)}</span>;
  // options 3 and 4 are darker colors, so they get light text
  const i = (call.options ?? []).findIndex((o) => o.id === side);
  return (
    <span className="side-pill option" style={{ background: sideColor(call, side), color: i >= 2 ? "var(--cream)" : "var(--on-side)" }}>
      {sideName(call, side)}
    </span>
  );
}
