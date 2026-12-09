"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { formatGlory } from "@/format";
import { progressToNext, rankName } from "@/lib/ranks";
import { ArenaMember } from "@/lib/types";
import RankShield from "./ui/RankShield";
import RankBar from "./ui/RankBar";

// your rank at a glance on home, in one arena (ranks are per arena). tapping it opens Record
export default function RankStrip({ member, arenaName }: { member: ArenaMember; arenaName: string }) {
  const tier = member.rankTier;
  const onTheLine = member.onTheLine;
  const next = progressToNext(member.glory, tier);

  // a rank up while you're looking flips the shield. changing the key replays the animation
  const lastTier = useRef(tier);
  const [flips, setFlips] = useState(0);
  useEffect(() => {
    if (tier > lastTier.current) setFlips((n) => n + 1);
    lastTier.current = tier;
  }, [tier]);

  return (
    <Link href="/record" className="panel rank-strip">
      <RankShield key={flips} tier={tier} size={34} onTheLine={onTheLine} flip={flips > 0} />
      <div className="rank-strip-main">
        <p className="rank-name one-line">
          {rankName(tier)} <span className="rank-arena">· {arenaName}</span>
        </p>
        <p className="rank-meta one-line">
          <strong className="glory">{formatGlory(member.glory)} Glory</strong> · {member.wins} of {member.calls} right
        </p>
      </div>
      <div className="rank-strip-side">
        <RankBar tier={tier} progress={next.progress} onTheLine={onTheLine} />
        <p className="rank-next one-line">{onTheLine ? "On the line" : next.nextName ? `${next.toGo} to ${next.nextName}` : "Top rank"}</p>
      </div>
    </Link>
  );
}
