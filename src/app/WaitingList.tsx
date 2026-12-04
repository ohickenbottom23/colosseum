"use client";

import { useState } from "react";
import SidePill from "./ui/SidePill";
import Link from "next/link";
import { formatGlory, shortTime, tokenProfit } from "@/format";
import { settle, tokensOnly } from "@/lib/resolve";
import { Position, Prediction } from "@/lib/types";
import { CallRing, SelfTag } from "./ui/SplitRing";
import { Face } from "./ui/Avatar";
import { ChevronIcon } from "./ui/Icons";
import BottomSheet from "./ui/BottomSheet";
import { SideFaces } from "./CallCard";
import { CallReactions } from "./ui/Reactions";

// "Waiting on results" on Home: open calls you've picked, one compact row each. tapping one
// slides up a sheet with your pick, what you'd get if you're right, the ring, who's where,
// quick reactions, and a way into the call
export default function WaitingList({
  calls,
  positionsByCall,
  myUid,
  faceFor,
  now,
}: {
  calls: Prediction[];
  positionsByCall: Record<string, Position[]>;
  myUid: string;
  faceFor: (uid: string) => Face;
  now: number;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const call = calls.find((c) => c.id === openId) ?? null;
  const positions = call ? positionsByCall[call.id] ?? [] : [];
  const mine = positions.find((p) => p.uid === myUid);
  // what you'd get if it settles your way, with everyone's picks as they are now
  const ifRight = call && mine ? settle(positions, mine.side, !!call.selfGlory).find((p) => p.uid === myUid) : null;
  // a pick on yourself only wins tokens if the creator turned off Glory for those
  const mineTokensOnly = !!call && !!mine && tokensOnly(call, mine);

  return (
    <>
      <ul className="waiting-list">
        {calls.map((c) => {
          const side = (positionsByCall[c.id] ?? []).find((p) => p.uid === myUid)?.side;
          return (
            <li key={c.id}>
              <button type="button" className="waiting-row" onClick={() => setOpenId(c.id)}>
                {side && <SidePill call={c} side={side} />}
                <span className="waiting-title">{c.text}</span>
                <span className="waiting-time">{c.deadline > now ? shortTime(c.deadline - now) : "Due"}</span>
                <ChevronIcon />
              </button>
            </li>
          );
        })}
      </ul>

      <BottomSheet open={!!call} onClose={() => setOpenId(null)} title={call?.text}>
        {call && mine && (
          <div className="waiting-sheet">
            <p className="waiting-mine">
              You picked <SidePill call={call} side={mine.side} />{" "}
              {mine.stake === 0 ? "with no stake" : `with ${mine.stake} tokens`} {mine.onSelf && <SelfTag />}
            </p>

            {ifRight && (
              <div className="estimate">
                <p className="estimate-label">If you&apos;re right</p>
                <div className="estimate-grid two">
                  <div>
                    <span className="big-number">{tokenProfit(ifRight.tokenChange - mine.stake).replace(/ tokens?$/, "")}</span>
                    <span className="estimate-unit">Tokens</span>
                  </div>
                  <div>
                    <span className="big-number glory">{mineTokensOnly ? "0" : `+${formatGlory(ifRight.gloryChange)}`}</span>
                    <span className="estimate-unit">Glory</span>
                  </div>
                </div>
                <p className="small-left">
                  {mineTokensOnly ? "Picks on yourself win tokens, not Glory, on this call." : "Estimate. It changes if more people pick a side."}
                </p>
              </div>
            )}

            <div className="panel sides">
              <CallRing call={call} positions={positions} now={now} faceFor={faceFor} />
              <SideFaces positions={positions} faceFor={faceFor} ring="var(--garnet-deep)" link />
            </div>

            <CallReactions callId={call.id} myUid={myUid} />

            <Link href={`/call/${call.id}`} className="button">
              Open the call
            </Link>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
