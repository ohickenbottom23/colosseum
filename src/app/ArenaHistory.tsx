"use client";

import { useState } from "react";
import SidePill from "./ui/SidePill";
import { sideName } from "@/lib/kinds";
import Link from "next/link";
import { useCallPositions } from "@/hooks";
import { formatGlory, statusLine } from "@/format";
import { picksCloseAt, tokensOnly } from "@/lib/resolve";
import { joinNames } from "@/lib/chat";
import { Position, Prediction } from "@/lib/types";

// every call in the arena, even ones you sat out, newest first.
// each row says whose call it was, how it came out, and what it did for you
export default function ArenaHistory({
  calls,
  myPositions,
  myUid,
  nameOf,
}: {
  calls: Prediction[];
  myPositions: Map<string, Position>;
  myUid: string;
  nameOf: (uid: string) => string;
}) {
  const [filter, setFilter] = useState<"all" | "settled" | "open">("all");
  const isSettled = (c: Prediction) => c.status !== "open";
  const shown = calls.filter((c) => filter === "all" || (filter === "settled" ? isSettled(c) : !isSettled(c))).slice(0, 50);
  // who picked what, for "Riley and Maya called it"
  const positionsByCall = useCallPositions(shown.filter((c) => c.status === "resolved").map((c) => c.id));
  const now = Date.now();
  const first = (uid: string) => (uid === myUid ? "You" : nameOf(uid).split(" ")[0]);

  // "Sam's call · NO · Riley and Maya called it"
  function detail(c: Prediction): string {
    const whose = c.creatorId === myUid ? "Your call" : `${first(c.creatorId)}'s call`;
    if (c.status === "void") return `${whose} · Didn't count`;
    if (c.status === "open") return `${whose} · ${statusLine(c, picksCloseAt(c), now, nameOf(c.creatorId))}`;
    if (c.outcome === "push") return `${whose} · Push · Everyone got their tokens back`;
    const right = (positionsByCall[c.id] ?? []).filter((p) => p.side === c.outcome).map((p) => first(p.uid));
    const who = right.length ? `${joinNames(right)} called it` : "Nobody called it";
    return `${whose} · ${sideName(c, c.outcome)} · ${who}`;
  }

  // what it did for you: Glory, "Sat out", "Refunded". tokens-only picks on yourself show nothing here
  function mine(c: Prediction) {
    const pick = myPositions.get(c.id);
    if (!pick) return c.status === "open" ? null : <span className="history-result muted-on-cream">Sat out</span>;
    if (tokensOnly(c, pick)) return null;
    if (c.status === "void") return <span className="history-result muted-on-cream">Refunded</span>;
    if (c.status === "open") return <SidePill call={c} side={pick.side} />;
    if (!pick.rankResult) return null;
    const moved = Math.round((pick.rankResult.gloryAfter - pick.rankResult.gloryBefore) * 10) / 10;
    // nothing on it moved nothing: a gray 0
    if (moved === 0) return <span className="history-result zero">0</span>;
    return (
      <span className={`history-result ${pick.result?.won ? "win" : "loss"}`}>
        {moved > 0 ? "+" : "−"}
        {formatGlory(Math.abs(moved))}
      </span>
    );
  }

  const chip = (value: typeof filter, label: string) => (
    <button type="button" className={filter === value ? "chip on" : "chip"} onClick={() => setFilter(value)}>
      {label}
    </button>
  );

  return (
    <section className="arena-history">
      <h2>Arena history</h2>
      <div className="chips">
        {chip("settled", "Settled")}
        {chip("open", "Open")}
        {chip("all", "All")}
      </div>
      {shown.length === 0 && <p className="muted">No calls here yet.</p>}
      <ul className="record-list">
        {shown.map((c) => (
          <li key={c.id}>
            <Link href={`/call/${c.id}`} className="record-row">
              <span className="record-main">
                <span className="record-title one-line">{c.text || "Removed by the person it was about"}</span>
                <span className="record-detail one-line">{detail(c)}</span>
              </span>
              <span className="record-numbers">{mine(c)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
