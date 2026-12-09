"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db } from "@/firebase";
import { useArenaMember, useAuthUser, useCallPositions, useMyArenas, useMyPositions, usePlayer, usePlayers, useSeenResults } from "@/hooks";
import { defaultArena } from "@/lib/arenas";
import { newMember } from "@/lib/arenaStats";
import { Prediction } from "@/lib/types";
import { isAbout, picksCloseAt } from "@/lib/resolve";
import { canVote } from "@/lib/disputes";
import CallCard from "./CallCard";
import CalledOutCard from "./CalledOutCard";
import TabBar from "./TabBar";
import Landing from "./Landing";
import NewArenaForm from "./NewArenaForm";
import RankStrip from "./RankStrip";
import CollectCard from "./CollectCard";
import AdTokens from "./AdTokens";
import AppHeader from "./AppHeader";
import SettleItCard from "./SettleItCard";
import WaitingList from "./WaitingList";
import { faceOf } from "./ui/Avatar";
import Link from "next/link";
import { hasFreePlusCall } from "@/lib/plus";

export default function Home() {
  const { authUser, loading, setupError } = useAuthUser();
  const uid = authUser?.uid ?? null;
  const players = usePlayers(authUser?.uid ?? null);
  const player = usePlayer(uid);
  const myPositions = useMyPositions(uid);
  const arenas = useMyArenas(uid);
  const [calls, setCalls] = useState<Prediction[]>([]);
  const [finished, setFinished] = useState<Prediction[]>([]);
  const router = useRouter();
  const seen = useSeenResults(uid);
  // Glory and rank are per arena: the strip shows the one you used last
  const rankArena = arenas.find((a) => a.id === defaultArena(arenas, [...myPositions.values()])) ?? arenas[0] ?? null;
  const rankMember = useArenaMember(rankArena?.id ?? null, uid);
  // nothing saved there yet (before the migration) looks like a fresh start
  const member = rankArena && uid ? rankMember ?? newMember(uid, rankArena.id, 0) : null;

  // your arenas, from your own record (the rules check against the same list).
  // joined into a string so the effects below only rerun when it really changes
  const arenaKey = (player?.arenaIds ?? []).join(",");

  // open calls from all your arenas, newest first
  useEffect(() => {
    if (!arenaKey) {
      setCalls([]);
      return;
    }
    const q = query(
      collection(db, "predictions"),
      where("arenaId", "in", arenaKey.split(",")),
      where("status", "==", "open"),
      orderBy("createdAt", "desc"),
      limit(200)
    );
    return onSnapshot(
      q,
      (snap) => setCalls(snap.docs.map((d) => d.data() as Prediction)),
      () => setCalls([])
    );
  }, [arenaKey]);

  // calls in your arenas that just finished (settled, voided, or being disputed), newest first.
  // they don't show on Home anymore (that's Record), but disputes to vote on and the result
  // screen come from here. open calls have no resolvedAt, so "after 0" leaves them out
  useEffect(() => {
    if (!arenaKey) {
      setFinished([]);
      return;
    }
    const q = query(
      collection(db, "predictions"),
      where("arenaId", "in", arenaKey.split(",")),
      where("resolvedAt", ">", 0),
      orderBy("resolvedAt", "desc"),
      limit(30)
    );
    return onSnapshot(
      q,
      (snap) => setFinished(snap.docs.map((d) => d.data() as Prediction)),
      () => setFinished([])
    );
  }, [arenaKey]);

  // disputed calls in your arenas you haven't voted on yet (everyone in the arena votes)
  const needsVote = authUser ? finished.filter((c) => !canVote(c, authUser.uid, true, Date.now())) : [];

  // a call you were in just got settled and you haven't seen how it went: show the result screen.
  // one at a time, newest first, and only from the last week so old ones don't pile up
  const unseenResult = seen
    ? finished.find((c) => {
        const mine = myPositions.get(c.id);
        return c.status === "resolved" && mine?.rankResult && !seen.has(c.id) && (c.resolvedAt ?? 0) > Date.now() - 7 * 24 * 60 * 60 * 1000;
      })
    : undefined;
  const unseenId = unseenResult?.id;
  useEffect(() => {
    if (unseenId) router.push(`/result/${unseenId}`);
  }, [unseenId, router]);

  // who picked what on every call on this screen, for the split bars and faces
  const onScreen = [...calls, ...needsVote].map((c) => c.id);
  const positionsByCall = useCallPositions(onScreen);

  if (loading) return <main><p>Loading...</p></main>;

  // signed out with no shared link: the same look as the shared-link screen, minus the call
  if (!authUser) return <Landing tagline="Call it. Get proven right in front of your friends." />;

  const nameOf = (id: string) => players.find((p) => p.uid === id)?.displayName ?? "Someone";
  const arenaName = (id: string) => arenas.find((a) => a.id === id)?.name ?? "";
  const faceFor = (id: string) => faceOf(id, players);
  const now = Date.now();
  const hasArenas = !!player && player.arenaIds?.length > 0;

  // what's going on right now, in this order (empty sections don't show):
  // 1. your calls past their deadline, waiting on you to say what happened
  const settleIt = calls
    .filter((c) => c.creatorId === authUser.uid && c.deadline <= now)
    .sort((a, b) => a.deadline - b.deadline);
  // 2. calls about you
  const calledOut = calls.filter((c) => isAbout(c, authUser.uid));
  // 3. calls you can still pick a side on
  const openToPick = calls.filter((c) => !isAbout(c, authUser.uid) && !myPositions.has(c.id) && now < picksCloseAt(c));
  // 4. disputes waiting on your vote (needsVote, above)
  // 5. open calls you've picked, waiting on how they turn out
  const shown = new Set([...settleIt, ...calledOut].map((c) => c.id));
  const waiting = calls
    .filter((c) => myPositions.has(c.id) && !shown.has(c.id))
    .sort((a, b) => a.deadline - b.deadline);
  const nothingGoingOn = !settleIt.length && !calledOut.length && !openToPick.length && !needsVote.length && !waiting.length;

  const card = (c: Prediction, note?: string, action?: { label: string; href: string }) => (
    <CallCard
      key={c.id}
      call={c}
      positions={positionsByCall[c.id] ?? []}
      nameOf={nameOf}
      faceFor={faceFor}
      arenaName={arenaName(c.arenaId)}
      note={note}
      now={now}
      myUid={authUser.uid}
      action={action}
    />
  );

  return (
    <main className="with-tabs">
      <AppHeader uid={authUser.uid} tokens={player?.tokens ?? null} />

      {setupError && <p className="error">{setupError}</p>}
      {!player && !setupError && <p className="muted">Setting up your account...</p>}

      {player && (
        <>
          {rankArena && member && <RankStrip member={member} arenaName={rankArena.name} />}
          <CollectCard player={player} />
          <AdTokens player={player} />
          {/* new players get a reminder of what's what, until they've had a few calls settle */}
          {(member?.calls ?? 0) < 3 && (
            <p className="explainer">Tokens are what you put behind a call. Glory is your record for being right.</p>
          )}
        </>
      )}

      {/* everyone gets one free Plus call to try an over/under or multiple choice call */}
      {player && hasArenas && !player.plusOwned && hasFreePlusCall(player) && (
        <div className="free-plus-card">
          <span className="plus-tag">PLUS</span>
          <div>
            <p className="free-plus-title">You have 1 free Plus call</p>
            <p className="free-plus-text">Try an over/under or multiple choice call on your arena</p>
          </div>
          <Link href="/new?kind=overUnder" className="button small">
            Try it
          </Link>
        </div>
      )}

      {/* brand new players need an arena before anything else works */}
      {player && !hasArenas && (
        <>
          <h2>Start an arena</h2>
          <p className="muted">
            An arena is your friend group. Calls, sides, and the leaderboard all happen inside one. Make one and send
            the invite link to your group chat, or open an invite link a friend sent you.
          </p>
          <NewArenaForm main />
        </>
      )}

      {settleIt.length > 0 && (
        <>
          <h2>Settle it</h2>
          <ul className="calls">
            {settleIt.map((c) => (
              <SettleItCard
                key={c.id}
                call={c}
                positions={positionsByCall[c.id] ?? []}
                myUid={authUser.uid}
                nameOf={nameOf}
                faceFor={faceFor}
                now={now}
              />
            ))}
          </ul>
        </>
      )}

      {calledOut.length > 0 && (
        <>
          <h2>Called out</h2>
          <ul className="calls">
            {calledOut.map((c) => (
              <CalledOutCard
                key={c.id}
                call={c}
                positions={positionsByCall[c.id] ?? []}
                myUid={authUser.uid}
                nameOf={nameOf}
                faceFor={faceFor}
                now={now}
              />
            ))}
          </ul>
        </>
      )}

      {openToPick.length > 0 && (
        <>
          <h2>Open calls</h2>
          <ul className="calls">{openToPick.map((c) => card(c, undefined, { label: "Pick a side", href: `/call/${c.id}` }))}</ul>
        </>
      )}

      {needsVote.length > 0 && (
        <>
          <h2>Vote</h2>
          <ul className="calls">
            {needsVote.map((c) => card(c, `${nameOf(c.disputedBy ?? "").split(" ")[0]} disputed it`, { label: "Vote", href: `/call/${c.id}` }))}
          </ul>
        </>
      )}

      {waiting.length > 0 && (
        <>
          <h2>Waiting on results</h2>
          <WaitingList calls={waiting} positionsByCall={positionsByCall} myUid={authUser.uid} faceFor={faceFor} now={now} />
        </>
      )}

      {hasArenas && nothingGoingOn && <p className="muted">Nothing going on right now. Tap + to make a call.</p>}

      <TabBar uid={authUser.uid} arenaIds={player?.arenaIds ?? []} />
    </main>
  );
}
