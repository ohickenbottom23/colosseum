import { auth } from "@/firebase";
import Link from "next/link";
import { callInviteUrl, formatGlory, tokenProfit } from "@/format";
import { PickNames } from "./CallCard";
import { SelfTag } from "./ui/SplitRing";
import SidePill from "./ui/SidePill";
import { sideName } from "@/lib/kinds";
import { Arena, Position, Prediction } from "@/lib/types";
import ShareButton from "./ShareButton";
import AvatarStack from "./ui/AvatarStack";
import { Face } from "./ui/Avatar";

// a settled call on the call page: a smaller version of the result screen.
// the result, who called it and who missed, what it did to your glory, and sharing it
export default function ResultSummary({
  call,
  positions,
  arena,
  myUid,
  nameOf,
  faceFor,
}: {
  call: Prediction;
  positions: Position[];
  arena: Arena | null;
  myUid: string;
  nameOf: (uid: string) => string;
  faceFor: (uid: string) => Face;
}) {
  const mine = positions.find((p) => p.uid === myUid);
  const right = positions.filter((p) => p.side === call.outcome);
  const wrong = positions.filter((p) => p.side !== call.outcome);
  const won = mine?.result?.won;

  // what it did to you, from what the server saved
  const rank = mine?.rankResult;
  const gloryChange = rank ? Math.round((rank.gloryAfter - rank.gloryBefore) * 10) / 10 : null;
  // tokens as profit: what came back minus what you put in
  const tokenLine = !mine?.result ? "" : mine.stake === 0 ? "No tokens on this one" : tokenProfit(mine.result.tokenChange - mine.stake);

  return (
    <div className="result result-summary">
      <p className="label result-summary-label">
        {call.status === "disputed" ? "Disputed" : call.settledEarly ? "Settled early" : "Settled"} · <SidePill call={call} side={call.outcome} />
      </p>
      {/* the same headline as the result screen, or just the result if you weren't in it.
          a push has no winners or losers */}
      {call.outcome === "push" ? (
        <>
          <h3>Push.</h3>
          <p className="result-summary-mine">Nobody won or lost. Everyone got their tokens back, and nobody&apos;s Glory moved.</p>
        </>
      ) : (
        <h3>{!mine ? `${call.settledEarly ? "Settled early" : "Settled"} · ${sideName(call, call.outcome)}` : won ? "Called it." : "Not this time."}</h3>
      )}

      {/* a pick on yourself only ever moves tokens */}
      {gloryChange !== null && mine?.result?.onSelf && (
        <p className="result-summary-mine">
          <span className={`big-number ${won ? "win" : "loss"}`}>{tokenLine}</span>
          <span className="result-summary-tokens">
            <SelfTag />
          </span>
        </p>
      )}
      {gloryChange !== null && !mine?.result?.onSelf && (
        <p className="result-summary-mine">
          <span className={`big-number ${won ? "win" : "loss"}`}>
            {gloryChange >= 0 ? "+" : "−"}
            {formatGlory(Math.abs(gloryChange))}
          </span>{" "}
          <span className="estimate-unit">Glory</span>
          <span className={`result-summary-tokens ${won ? "win" : "loss"}`}>{tokenLine}</span>
        </p>
      )}

      {call.outcome !== "push" && (
      <div className="result-who small">
        <AvatarStack faces={right.map((p) => faceFor(p.uid))} size={26} max={4} ring="var(--cream)" link />
        <strong className="win">Called it</strong>
        <span className="result-names">{right.length ? <PickNames picks={right} myUid={myUid} nameOf={nameOf} /> : "Nobody"}</span>
      </div>
      )}
      {call.outcome !== "push" && wrong.length > 0 && (
        <div className="result-who small">
          <AvatarStack faces={wrong.map((p) => faceFor(p.uid))} size={26} max={4} ring="var(--cream)" link />
          <strong className="loss">Missed</strong>
          <span className="result-names">
            <PickNames picks={wrong} myUid={myUid} nameOf={nameOf} />
          </span>
        </div>
      )}

      <div className="result-summary-actions">
        {arena && call.text && (
          <ShareButton
            url={callInviteUrl(window.location.origin, call.id, arena.inviteCode, auth.currentUser?.uid)}
            text={won ? `Called it: ${call.text}` : `${call.text}. Settled.`}
            label="Share result"
            className="main"
            icon
          />
        )}
        {rank && (
          <Link href={`/result/${call.id}`} className="card-link">
            See the full result
          </Link>
        )}
      </div>
    </div>
  );
}
