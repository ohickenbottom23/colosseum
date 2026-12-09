"use client";

import { auth } from "@/firebase";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useArenaCalls, useArenaMembers, useAuthUser, useMyArenas, useMyPositions, usePlayer, usePlayers } from "@/hooks";
import { arenaInviteUrl, formatGlory } from "@/format";
import { rankPlayers, Ranked } from "@/lib/glory";
import { rankName, rankNumeral } from "@/lib/ranks";
import { defaultArena } from "@/lib/arenas";
import { ArenaMember, User } from "@/lib/types";
import { newMember } from "@/lib/arenaStats";
import AppHeader from "../AppHeader";
import ArenaSettings from "../ArenaSettings";
import ArenaHistory from "../ArenaHistory";
import TabBar from "../TabBar";
import ShareButton from "../ShareButton";
import NewArenaForm from "../NewArenaForm";
import Avatar from "../ui/Avatar";
import AvatarStack from "../ui/AvatarStack";
import RankShield from "../ui/RankShield";
import PersonLink from "../ui/PersonLink";
import { CrownIcon, GearIcon, InfoIcon } from "../ui/Icons";
import BottomSheet from "../ui/BottomSheet";


// someone on an arena's board: who they are, with their Glory, rank, and record in that arena
type Standing = Omit<User, keyof ArenaMember> & ArenaMember;
const tierOf = (u: Standing) => u.rankTier;
const faceOfUser = (u: Pick<User, "uid" | "displayName" | "avatar">) => ({ uid: u.uid, name: u.displayName, avatar: u.avatar });

// the Arenas tab: one arena at a time. who's in it and how they rank, its settings, and every
// call that's happened in it. reading ?arena= needs a Suspense wrapper, or Next can't build this
// page ahead of time
export default function ArenasPage() {
  return (
    <Suspense fallback={<main><p>Loading...</p></main>}>
      <Arenas />
    </Suspense>
  );
}

function Arenas() {
  const router = useRouter();
  const { authUser, loading } = useAuthUser();
  const uid = authUser?.uid ?? null;
  const player = usePlayer(uid);
  const players = usePlayers(uid);
  const arenas = useMyArenas(uid);
  const myPositions = useMyPositions(uid);
  const [arenaId, setArenaId] = useState(useSearchParams().get("arena") ?? "");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [howOpen, setHowOpen] = useState(false); // "How it's ranked"

  // the arena you picked, or until you pick, the one you used last. if every arena is just you,
  // there's nothing better to show, so it's your first one (with a nudge to invite people)
  const startOn = defaultArena(arenas, [...myPositions.values()]);
  const arena = arenas.find((a) => a.id === arenaId) ?? arenas.find((a) => a.id === startOn) ?? arenas[0];
  const arenaCalls = useArenaCalls(arena?.id ?? null);
  const arenaStats = useArenaMembers(arena?.id ?? null);

  // this page is only for signed in players
  useEffect(() => {
    if (!loading && !authUser) router.replace("/");
  }, [loading, authUser, router]);

  if (!authUser) return <main><p>Loading...</p></main>;

  const justMe = !!arena && arena.memberIds.length === 1;

  // each arena has its own Glory and records, so this ranks the members by what they've done here.
  // someone with nothing saved here yet (before the migration) counts as a fresh start
  const members: Standing[] = players
    .filter((p) => arena?.memberIds.includes(p.uid))
    .map((p) => ({ ...p, ...(arenaStats.find((m) => m.uid === p.uid) ?? newMember(p.uid, arena!.id, 0)) }));
  const { ranked, notPlayed } = rankPlayers(members);
  const podium = ranked.slice(0, 3);
  const rest = ranked.slice(3);
  const nameFor = (u: Pick<User, "uid" | "displayName">) => (u.uid === authUser.uid ? "You" : u.displayName.split(" ")[0]);
  const nameOf = (id: string) => players.find((p) => p.uid === id)?.displayName ?? "Someone";

  // the podium order on screen is 2nd, 1st, 3rd so 1st stands in the middle
  const podiumOrder = [podium[1], podium[0], podium[2]].filter(Boolean) as Ranked<Standing>[];
  const callCount = arenaCalls.length >= 100 ? "100+" : String(arenaCalls.length);
  const notPlayedOther = notPlayed.find((u) => u.uid !== authUser.uid);

  return (
    <main className="with-tabs">
      <AppHeader uid={authUser.uid} tokens={player?.tokens ?? null} />

      {/* no arena yet: make one */}
      {arenas.length === 0 && (
        <>
          <h2>Start an arena</h2>
          <NewArenaForm main onMade={setArenaId} />
        </>
      )}

      {arena && (
        <div className="arena-top">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/colosseum-logo/svg/colosseum-icon-gold.svg" alt="" className="arena-top-icon" />
          <div className="arena-top-main">
            <label className="arena-switch">
              <select value={arena.id} onChange={(e) => setArenaId(e.target.value)} aria-label="Switch arena">
                {arenas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="muted one-line">
              {arena.memberIds.length} {arena.memberIds.length === 1 ? "member" : "members"} · {callCount}{" "}
              {callCount === "1" ? "call" : "calls"}
            </p>
          </div>
          <button type="button" className="settings-button" onClick={() => setSettingsOpen(true)}>
            <GearIcon size={18} /> Settings
          </button>
        </div>
      )}

      {/* nobody to rank against yet: the one thing to do here is bring people in */}
      {justMe && (
        <div className="just-me">
          <p>It&apos;s just you in here. Bring your people.</p>
          <ShareButton
            url={arenaInviteUrl(window.location.origin, arena.inviteCode, auth.currentUser?.uid)}
            text={`Join ${arena.name} on Colosseum`}
            label="Invite people"
            className="main"
            icon
          />
        </div>
      )}

      {/* the board isn't Glory alone, so a quiet way to find out why someone's above you */}
      {!justMe && podium.length > 0 && (
        <button type="button" className="board-how" onClick={() => setHowOpen(true)}>
          How it&apos;s ranked <InfoIcon />
        </button>
      )}

      {!justMe && podium.length > 0 && (
        <div className="podium">
          {podiumOrder.map((r) => (
            <div key={r.user.uid} className={`podium-spot place-${podium.indexOf(r) + 1}`}>
              {podium.indexOf(r) === 0 && (
                <span className="crown">
                  <CrownIcon />
                </span>
              )}
              <div className="podium-face">
                <Avatar face={faceOfUser(r.user)} size={podium.indexOf(r) === 0 ? 84 : 66} link />
                <span className="podium-shield">
                  <RankShield tier={tierOf(r.user)} size={podium.indexOf(r) === 0 ? 34 : 30} onTheLine={r.user.onTheLine} />
                </span>
              </div>
              <p className="podium-name">
                <PersonLink uid={r.user.uid}>{nameFor(r.user)}</PersonLink>
              </p>
              <p className="podium-glory">
                <span className="glory">{formatGlory(r.user.glory)}</span> ·{" "}
                {rankNumeral(tierOf(r.user))} {r.user.onTheLine ? "· On the line" : rankName(tierOf(r.user))}
              </p>
              <div className="podium-block">{r.rank}</div>
            </div>
          ))}
        </div>
      )}

      {!justMe && rest.length > 0 && (
        <ol className="board">
          {rest.map((r) => (
            <li key={r.user.uid} className={r.user.uid === authUser.uid ? "row me" : "row"}>
              <span className="row-rank">{r.rank}</span>
              <Avatar face={faceOfUser(r.user)} link />
              <div className="row-main">
                <p className="row-name">
                  <PersonLink uid={r.user.uid}>{nameFor(r.user)}</PersonLink>
                </p>
                <p className="row-meta">
                  {r.user.wins} of {r.user.calls} right
                </p>
              </div>
              {/* the score decides the order, but we show glory since that's what people know */}
              <div className="row-glory">
                <span className="row-score glory">{formatGlory(r.user.glory)}</span>
                <span className="row-glory-label">
                  {rankNumeral(tierOf(r.user))} · {rankName(tierOf(r.user))}
                </span>
              </div>
            </li>
          ))}
        </ol>
      )}

      {arena && !justMe && ranked.length === 0 && (
        <p className="muted">Nobody&apos;s on the board yet. You show up once a call you picked a side on is settled.</p>
      )}

      {/* people who haven't played yet, and a nudge to make a call about them */}
      {arena && !justMe && notPlayed.length > 0 && (
        <div className="not-played">
          <AvatarStack faces={notPlayed.map(faceOfUser)} size={34} max={3} link />
          <p className="one-line">
            <strong>{namesList(notPlayed.map(nameFor))}</strong>{" "}
            {notPlayed.length === 1 && nameFor(notPlayed[0]) !== "You" ? "hasn't" : "haven't"} played yet
          </p>
          {notPlayedOther && (
            <Link href={`/new?arena=${arena.id}&about=${notPlayedOther.uid}`} className="call-out-link">
              Call them out
            </Link>
          )}
        </div>
      )}

      {arena && !justMe && (
        <div className="arena-actions">
          <ShareButton
            url={arenaInviteUrl(window.location.origin, arena.inviteCode, auth.currentUser?.uid)}
            text={`Join ${arena.name} on Colosseum`}
            label="Invite people"
            className="secondary"
            icon
          />
          <p className="muted small">Tap anyone to see their record.</p>
        </div>
      )}

      {arena && (
        <ArenaHistory calls={arenaCalls} myPositions={myPositions} myUid={authUser.uid} nameOf={nameOf} />
      )}

      {arena && (
        <>
        <BottomSheet open={howOpen} onClose={() => setHowOpen(false)} title="How it's ranked">
          {/* matches leaderboardScore in src/lib/glory.ts: Glory x (wins + 5) / (calls + 10) */}
          <div className="board-how-sheet">
            <p>Ranked by Glory × how often you&apos;re right, not Glory alone.</p>
            <p>
              Your accuracy starts at 50% and moves as you settle more calls, so one lucky call won&apos;t put you on
              top. Go 1 for 1 and it&apos;s 55%. Go 10 for 10 and it&apos;s 75%.
            </p>
            <p className="quiet">That&apos;s why someone with less Glory can sit above you. Only calls in this arena count.</p>
          </div>
        </BottomSheet>
        <ArenaSettings
          key={arena.id}
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          arena={arena}
          players={players}
          myUid={authUser.uid}
          onLeft={() => {
            setSettingsOpen(false);
            setArenaId("");
          }}
          onMade={(id) => {
            setSettingsOpen(false);
            setArenaId(id);
          }}
        />
        </>
      )}

      <TabBar uid={authUser.uid} arenaIds={player?.arenaIds ?? []} />
    </main>
  );
}

// "Nora", "Nora and Ben", "Nora, Ben, and 2 more"
function namesList(names: string[]): string {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]}, and ${names[2]}`;
  return `${names[0]}, ${names[1]}, and ${names.length - 2} more`;
}
