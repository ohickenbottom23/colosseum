"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { useAuthUser, usePlayer, usePlayers } from "@/hooks";
import { FRIENDS_FOR_DEAL, PLUS_FRIEND_PRICE, PLUS_PRICE } from "@/lib/constants";
import { hasFreePlusCall } from "@/lib/plus";
import { errorText } from "@/format";
import Avatar, { faceOf } from "../ui/Avatar";
import { BackIcon, RepeatIcon } from "../ui/Icons";

// the Colosseum Plus store. THIS IS A PROTOTYPE: there's no payment anywhere. "Get Plus" just
// turns Plus on for testing (buyPlus), and the line under the button says so
export default function PlusPage() {
  const router = useRouter();
  const { authUser, loading } = useAuthUser();
  const uid = authUser?.uid ?? null;
  const player = usePlayer(uid);
  const players = usePlayers(uid);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!loading && !authUser) router.replace("/");
  }, [loading, authUser, router]);

  if (!authUser || !player) return <main><p>Loading...</p></main>;

  const friends = player.referralCount ?? 0;
  const dealReady = friends >= FRIENDS_FOR_DEAL;
  const price = dealReady ? PLUS_FRIEND_PRICE : PLUS_PRICE;
  // the friends we can see (people who share an arena with you) who signed up from your links
  const friendFaces = players.filter((p) => p.referredBy === authUser.uid).slice(0, FRIENDS_FOR_DEAL);
  const empty = Math.max(FRIENDS_FOR_DEAL - Math.max(friendFaces.length, friends), 0);

  async function getPlus() {
    setBusy(true);
    setError("");
    try {
      await httpsCallable(functions, "buyPlus")({ on: true });
    } catch (err) {
      setError(errorText(err, "Couldn't turn Plus on"));
    }
    setBusy(false);
  }

  // what Plus gets you. none of it helps you win a call
  const perks = [
    { icon: <span className="perk-icon">O/U</span>, title: "Over/under calls", text: "“Flags pulled Thursday, over or under 4.5?”" },
    { icon: <span className="perk-icon">ABC</span>, title: "Multiple choice calls", text: "“Who leaves the party first?” with up to 4 options" },
    { icon: <span className="perk-icon"><RepeatIcon size={20} /></span>, title: "Repeat calls", text: "Post the same call every week automatically" },
    {
      icon: <Avatar face={{ uid: authUser.uid, name: player.displayName, avatar: player.avatar && { ...player.avatar, items: ["shades"] } }} size={44} />,
      title: "Plus avatar gear",
      text: "Shades, gold chain, gladiator helmet, and more",
    },
    { icon: <span className="perk-icon">!</span>, title: "Taunts and emotes", text: "Big Plus taunt cards in your arena chat" },
  ];

  return (
    <main className="plus-page">
      <div className="top-bar">
        <button type="button" className="icon-button" onClick={() => router.back()} aria-label="Back">
          <BackIcon />
        </button>
      </div>

      <div className="plus-hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/colosseum-logo/svg/colosseum-icon-gold.svg" alt="" className="plus-logo" />
        <h1 className="plus-title">Colosseum Plus</h1>
        <p className="plus-price">{PLUS_PRICE} once. Yours for good.</p>
        <p className="plus-sub">No monthly bill. Plus never helps you win a call.</p>
      </div>

      <ul className="perks">
        {perks.map((p) => (
          <li key={p.title}>
            {p.icon}
            <div>
              <p className="perk-title">{p.title}</p>
              <p className="perk-text">{p.text}</p>
            </div>
          </li>
        ))}
        <li className="perk-note">Free players keep everything else: making calls, picking sides, Glory, ranks, and rank gear.</li>
      </ul>

      {/* bring friends, and Plus costs less */}
      <div className="friend-deal">
        <div className="friend-deal-top">
          <p>
            Bring {FRIENDS_FOR_DEAL} friends, get Plus for {PLUS_FRIEND_PRICE}
          </p>
          <span className="friend-count">
            {Math.min(friends, FRIENDS_FOR_DEAL)}/{FRIENDS_FOR_DEAL}
          </span>
        </div>
        <div className="friend-faces">
          {friendFaces.map((p) => (
            <Avatar key={p.uid} face={faceOf(p.uid, players)} size={36} />
          ))}
          {/* friends who signed up but don't share an arena with you count, they just don't show a face */}
          {Array.from({ length: Math.max(Math.min(friends, FRIENDS_FOR_DEAL) - friendFaces.length, 0) }).map((_, i) => (
            <span key={`f${i}`} className="friend-slot filled" />
          ))}
          {Array.from({ length: empty }).map((_, i) => (
            <span key={`e${i}`} className="friend-slot" />
          ))}
        </div>
        <p className="friend-note">Friends count once they sign up from your invite link.</p>
      </div>

      {!player.plusOwned && (
        <p className="free-call-status">
          Your free Plus call: <strong>{hasFreePlusCall(player) ? "not used yet" : "used"}</strong>
        </p>
      )}

      {error && <p className="error">{error}</p>}

      {player.plusOwned ? (
        <p className="plus-owned">You have Plus. Thanks for backing Colosseum.</p>
      ) : (
        <>
          <button type="button" className="main" onClick={getPlus} disabled={busy}>
            {busy ? "Turning on..." : `Get Plus · ${price}`}
          </button>
          <p className="prototype-note">Prototype: no real payment. Tapping this turns Plus on for testing.</p>
        </>
      )}
    </main>
  );
}
