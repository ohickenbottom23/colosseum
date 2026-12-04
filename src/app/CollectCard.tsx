"use client";

import { useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { errorText } from "@/format";
import { localDate, tokensToCollect } from "@/lib/tokens";
import { DEFAULT_TIME_ZONE, TOKEN_CAP } from "@/lib/constants";
import { User } from "@/lib/types";

// today's tokens on home. they wait until you tap Collect (once a day, in your timezone), and
// missed days don't add up. the server (collectTokens) decides what you really get
export default function CollectCard({ player }: { player: User }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [justGot, setJustGot] = useState(0);

  const today = localDate(Date.now(), player.timeZone || DEFAULT_TIME_ZONE);
  const amount = tokensToCollect(player.tokens, player.lastGrantDate, today);

  async function collect() {
    setBusy(true);
    setError("");
    try {
      const res = await httpsCallable<object, { granted: number }>(functions, "collectTokens")({});
      setJustGot(res.data.granted);
    } catch (err) {
      setError(errorText(err, "Couldn't collect your tokens"));
    } finally {
      setBusy(false);
    }
  }

  // collected: a quick "+50" until they leave home
  if (justGot > 0) return <p className="banner">+{justGot} tokens collected</p>;
  if (player.lastGrantDate === today) return null;

  // at 200 or more there's nothing to collect until they spend some
  if (amount <= 0) {
    return <p className="collect-full">You&apos;re at {TOKEN_CAP}+ tokens. Spend some to collect today&apos;s.</p>;
  }

  return (
    <div className="panel collect-card">
      <div>
        <p className="collect-title">Today&apos;s tokens</p>
        <p className="collect-text">Collect them before the day ends. They don&apos;t stack up.</p>
        {error && <p className="error">{error}</p>}
      </div>
      <button type="button" className="main collect-button" onClick={collect} disabled={busy}>
        {busy ? "..." : `Collect +${amount}`}
      </button>
    </div>
  );
}
