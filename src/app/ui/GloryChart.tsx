import { ArenaGloryPoint } from "@/lib/types";
import { rankFloor, rankName } from "@/lib/ranks";
import { RANKS } from "@/lib/constants";

// Glory over time: a simple line, with a dashed line at the next rank's floor.
// the last point is always "now", so the line reaches today even if nothing changed lately
export default function GloryChart({ points, glory, tier }: { points: ArenaGloryPoint[]; glory: number; tier: number }) {
  const now = Date.now();
  const line = [...points.filter((p) => p.at <= now), { at: now, glory }];
  if (line.length === 1) line.unshift({ at: now - 1, glory }); // just one point: a flat line

  // a Peasant's next rank is Recruit, which they get back to at 0 Glory
  const next = tier <= 0 ? 0 : tier < RANKS.length ? rankFloor(tier + 1) : null;
  const values = line.map((p) => p.glory).concat(next ?? []);
  const low = Math.min(...values) - 10;
  const high = Math.max(...values) + 10;
  const first = line[0].at;
  const span = Math.max(now - first, 1);

  // the chart's own coordinates: 300 wide, 120 tall
  const x = (at: number) => ((at - first) / span) * 300;
  const y = (g: number) => 120 - ((g - low) / (high - low)) * 120;
  const path = line.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.at).toFixed(1)},${y(p.glory).toFixed(1)}`).join(" ");

  return (
    <div className="glory-chart">
      <svg viewBox="0 0 300 120" preserveAspectRatio="none" role="img" aria-label={`Glory over time, now ${glory}`}>
        {next !== null && <line className="glory-next" x1="0" x2="300" y1={y(next)} y2={y(next)} />}
        <path className="glory-line" d={path} />
      </svg>
      {next !== null && (
        <span className="glory-next-label" style={{ top: `${(y(next) / 120) * 100}%` }}>
          {rankName(tier + 1)} · {next}
        </span>
      )}
    </div>
  );
}
