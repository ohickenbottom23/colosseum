import { rankNumeral } from "@/lib/ranks";

// a gold shield with the rank's roman numeral. when you're on the line it's just a dashed outline.
// the secret Peasant rank (under 0 Glory) is a plain outline with a "P"
// flip: spin in once, for a rank up
export default function RankShield({
  tier,
  size = 40,
  onTheLine = false,
  flip = false,
}: {
  tier: number;
  size?: number;
  onTheLine?: boolean;
  flip?: boolean;
}) {
  const numeral = rankNumeral(tier);
  const peasant = tier <= 0;
  const outline = onTheLine || peasant;

  return (
    <svg className={flip ? "shield flip" : "shield"} width={size} height={size * 1.15} viewBox="0 0 40 46" role="img" aria-label={`Rank ${numeral}`}>
      <path
        d="M20 2 L37 8 V22 C37 33 29 41 20 44 C11 41 3 33 3 22 V8 Z"
        fill={outline ? "none" : "var(--gold)"}
        stroke={peasant ? "var(--cream-muted)" : "var(--gold)"}
        strokeWidth={outline ? 2 : 0}
        strokeDasharray={onTheLine ? "4 3" : undefined}
      />
      <text
        x="20"
        y="30"
        textAnchor="middle"
        fontFamily="var(--font-anton), Impact, sans-serif"
        fontSize={numeral.length > 2 ? 13 : 16}
        fill={peasant ? "var(--cream-muted)" : onTheLine ? "var(--gold)" : "var(--garnet-deep)"}
      >
        {numeral}
      </text>
    </svg>
  );
}
