"use client";

import { useEffect, useState } from "react";
import { sideName } from "@/lib/kinds";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth, functions } from "@/firebase";
import { httpsCallable } from "firebase/functions";
import { useArenaGloryHistory, useArenaMember, useAuthUser, useCalls, useMyArenas, useMyPositions, usePicks, usePlayer, usePlayers, useProfile } from "@/hooks";
import { defaultArena } from "@/lib/arenas";
import { newMember } from "@/lib/arenaStats";
import { formatGlory, statusLine, tokenProfit } from "@/format";
import { formatMultiplier, progressToNext, rankName } from "@/lib/ranks";
import { picksCloseAt } from "@/lib/resolve";
import { Position, Prediction } from "@/lib/types";
import AppHeader from "./AppHeader";
import TabBar from "./TabBar";
import Avatar from "./ui/Avatar";
import RankShield from "./ui/RankShield";
import GloryChart from "./ui/GloryChart";
import BottomSheet from "./ui/BottomSheet";
import { SelfTag } from "./ui/SplitRing";
import { BackIcon, CheckIcon, CrossIcon, GearIcon, RefundIcon } from "./ui/Icons";

type Row = { pick: Position; call: Prediction };

// Record: your settled calls and how you're doing, or someone else's, one arena at a time
// (Glory and rank are per arena). uid = null is yours. anyone else's shows only what the rules let
// you see: their stats and picks in arenas you share with them. with no arena in common it's
// just who they are and their best rank
export default function RecordView({ uid }: { uid: string | null }) {
  const router = useRouter();
  const { authUser, loading } = useAuthUser();
  const me = authUser?.uid ?? null;
  const target = uid ?? me;
  const isMe = !uid || uid === me;

  const player = usePlayer(me);
  const players = usePlayers(me);
  const myArenas = useMyArenas(me);
  const profile = useProfile(target);
  const myPositions = useMyPositions(me);

  // the arenas you share with them (all of yours when it's you)
  const shared = isMe ? myArenas : myArenas.filter((a) => target && a.memberIds.includes(target));
  const picks = usePicks(target, isMe ? null : shared.map((a) => a.id));
  const calls = useCalls(picks.map((p) => p.predictionId));

  // which arena: the one you picked, or until you pick, the one you used last (like Home)
  const [arenaId, setArenaId] = useState("");
  const startOn = defaultArena(shared, [...myPositions.values()]);
  const arena = shared.find((a) => a.id === arenaId) ?? shared.find((a) => a.id === startOn) ?? shared[0] ?? null;
  const savedMember = useArenaMember(arena?.id ?? null, target);
  const history = useArenaGloryHistory(arena?.id ?? null, target);

  const [filter, setFilter] = useState<"all" | "won" | "lost" | "mine" | "settled" | "open" | "theirs">(isMe ? "all" : "settled");
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (!loading && !authUser) router.replace("/");
  }, [loading, authUser, router]);

  if (!authUser || !target) return <main><p>Loading...</p></main>;

  const nameOf = (u: string) => players.find((p) => p.uid === u)?.displayName ?? profile?.name ?? "Someone";
  const firstName = (profile?.name ?? nameOf(target)).split(" ")[0];
  const now = Date.now();

  // every pick we can see, with its call, newest first
  const rows: Row[] = picks
    .map((pick) => ({ pick, call: calls[pick.predictionId] }))
    .filter((r): r is Row => !!r.call)
    .filter((r) => r.call.arenaId === arena?.id)
    .sort((a, b) => (b.call.resolvedAt ?? b.call.createdAt) - (a.call.resolvedAt ?? a.call.createdAt));

  const settled = rows.filter((r) => r.pick.result);
  let shown: Row[];
  if (filter === "won") shown = settled.filter((r) => r.pick.rankResult && r.pick.result!.won);
  else if (filter === "lost") shown = settled.filter((r) => r.pick.rankResult && !r.pick.result!.won);
  else if (filter === "mine" || filter === "theirs") shown = rows.filter((r) => r.call.creatorId === target);
  else if (filter === "open") shown = rows.filter((r) => !r.pick.result && r.call.status === "open");
  else shown = settled;

  // rank and stats in that arena (nothing saved there yet, before the migration, is a fresh start).
  // with no arena in common there are none, just their best rank from their profile
  const stats = arena ? savedMember ?? newMember(target, arena.id, 0) : null;
  const glory = stats?.glory ?? 100;
  const tier = stats ? stats.rankTier : profile?.peakRank ?? 1;
  const next = progressToNext(glory, tier);
  const wins = stats?.wins ?? 0;
  const calledCount = stats?.calls ?? 0;
  const losses = calledCount - wins;

  const chip = (value: typeof filter, label: string) => (
    <button type="button" className={filter === value ? "chip on" : "chip"} onClick={() => setFilter(filter === value && isMe ? "all" : value)}>
      {label}
    </button>
  );

  return (
    <main className="with-tabs">
      <AppHeader uid={authUser.uid} tokens={player?.tokens ?? null} />

      <div className="title-bar">
        {!isMe && (
          <button type="button" className="icon-button" onClick={() => router.back()} aria-label="Back">
            <BackIcon />
          </button>
        )}
        <h1>Record</h1>
        {isMe && (
          <span className="record-actions">
            <Link href="/avatar" className="pill-link">
              Edit avatar
            </Link>
            <button type="button" className="icon-button" onClick={() => setSettingsOpen(true)} aria-label="Account settings">
              <GearIcon />
            </button>
          </span>
        )}
      </div>

      {/* which arena all of this is for */}
      {arena && (
        <div className="record-arena">
          {shared.length > 1 ? (
            <label className="arena-pill small">
              <select value={arena.id} onChange={(e) => setArenaId(e.target.value)} aria-label="Arena">
                {shared.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span className="label">{arena.name}</span>
          )}
        </div>
      )}

      {/* who it is, their rank, and how far to the next one */}
      <div className="panel record-you">
        <div className="record-face">
          <Avatar face={{ uid: target, name: nameOf(target), avatar: profile?.avatar ?? null }} size={64} />
          <span className="record-shield">
            <RankShield tier={tier} size={28} onTheLine={stats?.onTheLine} />
          </span>
        </div>
        <div className="record-who">
          <p className="record-name one-line">{isMe ? player?.displayName ?? profile?.name : nameOf(target)}</p>
          {stats ? (
            <>
              <p className="record-rank one-line">
                <span className="rank-name-inline">{rankName(tier)}</span> · <span className="glory">{formatGlory(glory)}</span>
              </p>
              <p className="muted one-line">
                {stats.onTheLine ? "On the line" : next.nextName ? `${next.toGo} Glory to ${next.nextName}` : "Top rank"}
              </p>
            </>
          ) : (
            <p className="record-rank one-line">
              Best rank · <span className="rank-name-inline">{rankName(tier)}</span>
            </p>
          )}
        </div>
      </div>

      {stats && (
        <>
          <h2>Glory over time</h2>
          <div className="panel record-chart">
            <GloryChart points={history} glory={glory} tier={tier} />
          </div>
        </>
      )}

      {/* picks on yourself don't count in any of these */}
      {stats && (
      <div className="stat-boxes">
        <div className="stat-box">
          <span className="big-number">
            {wins}–{losses}
          </span>
          <span className="stat-label">{calledCount > 0 ? `${Math.round((wins / calledCount) * 100)}% right` : "No calls yet"}</span>
        </div>
        <div className="stat-box">
          <span className="big-number">{stats?.bestWin ? `+${stats.bestWin}` : "—"}</span>
          <span className="stat-label">Best win</span>
        </div>
        <div className="stat-box">
          <span className="big-number">{stats?.streak ?? 0}</span>
          <span className="stat-label">Streak</span>
        </div>
      </div>
      )}

      {!isMe && shared.length === 0 && (
        <p className="muted record-private">You&apos;re not in an arena together, so {firstName}&apos;s Glory and picks stay private.</p>
      )}

      {arena && (
        <>
          <div className="record-list-head">
            <h2 className="one-line">{isMe ? "Settled" : `${firstName} in ${arena.name}`}</h2>
          </div>

          <div className="chips record-chips">
            {isMe ? (
              <>
                {chip("won", "Won")}
                {chip("lost", "Lost")}
                {chip("mine", "My calls")}
              </>
            ) : (
              <>
                {chip("settled", "Settled")}
                {chip("open", "Open")}
                {chip("theirs", `${firstName}'s calls`)}
              </>
            )}
          </div>

          {shown.length === 0 && <p className="muted">Nothing here yet.</p>}
          <ul className="record-list">
            {shown.map((r) => (
              <RecordRow key={r.pick.predictionId} row={r} now={now} creatorName={nameOf(r.call.creatorId)} />
            ))}
          </ul>
        </>
      )}

      {/* the gear: your account and signing out */}
      <BottomSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} title="Account">
        <div className="account-sheet">
          <p>
            <strong>{player?.displayName}</strong>
          </p>
          <p className="muted">Signed in with Google</p>
          <Link href="/avatar" className="sheet-link">
            Edit avatar
          </Link>
          {player?.plusOwned ? (
            <>
              <p>
                <span className="plus-tag">PLUS</span> You have Colosseum Plus
              </p>
              {/* the store is a prototype, so Plus can be switched off again to test the free side */}
              <button type="button" className="link-button on-cream" onClick={() => httpsCallable(functions, "buyPlus")({ on: false })}>
                Turn Plus off (testing)
              </button>
            </>
          ) : (
            <Link href="/plus" className="sheet-link">
              Colosseum Plus
            </Link>
          )}
          <button type="button" className="secondary" onClick={() => signOut(auth).then(() => router.replace("/"))}>
            Sign out
          </button>
        </div>
      </BottomSheet>

      <TabBar uid={authUser.uid} arenaIds={player?.arenaIds ?? []} />
    </main>
  );
}

// one call on a Record: ✓ called it, ✕ missed, ↺ didn't count, or still open
function RecordRow({ row, now, creatorName }: { row: Row; now: number; creatorName: string }) {
  const { pick, call } = row;
  const result = pick.result;
  const counted = !!pick.rankResult && call.status !== "void";
  const side = sideName(call, pick.side);

  // "NO · 20 tokens · 1.8x"
  const multiplier = result?.multiplier ?? (result?.won && pick.stake > 0 ? result.tokenChange / pick.stake : null);
  const detail = [
    side,
    `${pick.stake} ${pick.stake === 1 ? "token" : "tokens"}`,
    counted && multiplier ? formatMultiplier(multiplier) : null,
    result && call.settledEarly ? "Settled early" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  let icon = null;
  let tone = "";
  if (!result) tone = "open";
  else if (!counted) {
    icon = <RefundIcon />;
    tone = "void";
  } else if (result.won) {
    icon = <CheckIcon />;
    tone = "win";
  } else {
    icon = <CrossIcon />;
    tone = "loss";
  }

  const gloryMoved = pick.rankResult ? Math.round((pick.rankResult.gloryAfter - pick.rankResult.gloryBefore) * 10) / 10 : 0;

  return (
    <li>
      <Link href={`/call/${call.id}`} className={`record-row ${tone}`}>
        <span className={`record-icon ${tone}`}>{icon}</span>
        <span className="record-main">
          <span className="record-title one-line">{call.text || "Removed by the person it was about"}</span>
          {/* the tag sits outside the part that gets cut off with "..." */}
          <span className="record-detail">
            <span className="one-line">{detail}</span>
            {pick.onSelf && <SelfTag />}
          </span>
        </span>
        <span className="record-numbers">
          {!result ? (
            <span className="record-status">{statusLine(call, picksCloseAt(call), now, creatorName).replace("Picks close in ", "")}</span>
          ) : !counted ? (
            <span className="record-status">Refunded</span>
          ) : (
            <>
              {/* a pick on yourself never moves Glory (and nothing on it moves nothing), so that's a gray 0 */}
              <span className={result.onSelf || gloryMoved === 0 ? "record-glory zero" : `record-glory ${tone}`}>
                {result.onSelf || gloryMoved === 0 ? "0" : `${gloryMoved > 0 ? "+" : "−"}${formatGlory(Math.abs(gloryMoved))}`}
              </span>
              <span className="record-tokens">{tokenProfit(result.tokenChange - pick.stake)}</span>
            </>
          )}
        </span>
      </Link>
    </li>
  );
}
