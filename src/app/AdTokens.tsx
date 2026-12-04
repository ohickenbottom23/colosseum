"use client";

import { useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { errorText } from "@/format";
import { canWatchAd, localDate } from "@/lib/tokens";
import { AD_SECONDS, AD_TOKENS, DEFAULT_TIME_ZONE } from "@/lib/constants";
import { User } from "@/lib/types";
import BottomSheet from "./ui/BottomSheet";

// watch an ad for +10 tokens, once a day. THIS IS A PROTOTYPE: there are no real ads. the sheet
// just counts down for a few seconds where an ad would play, then the server (watchAd) gives the tokens
export default function AdTokens({ player }: { player: User }) {
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(AD_SECONDS); // seconds until you can collect
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [justGot, setJustGot] = useState(0);

  // the countdown, only while the sheet is open
  useEffect(() => {
    if (!open || left <= 0) return;
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [open, left]);

  const today = localDate(Date.now(), player.timeZone || DEFAULT_TIME_ZONE);
  if (justGot > 0) return <p className="banner">+{justGot} tokens from the ad</p>;
  if (!canWatchAd(player.lastAdDate, today)) return null;

  function start() {
    setLeft(AD_SECONDS);
    setError("");
    setOpen(true);
  }

  async function collect() {
    setBusy(true);
    setError("");
    try {
      const res = await httpsCallable<object, { granted: number }>(functions, "watchAd")({});
      setJustGot(res.data.granted);
      setOpen(false);
    } catch (err) {
      setError(errorText(err, "Couldn't add your tokens"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="secondary ad-button" onClick={start}>
        Watch an ad · +{AD_TOKENS} tokens
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Watch an ad">
        <div className="ad-sheet">
          <div className="ad-placeholder">
            <p>An ad would play here.</p>
            <p className="muted">This is a prototype, so there&apos;s no real ad yet.</p>
          </div>
          {left > 0 ? (
            <p className="ad-wait">You can collect in {left}s</p>
          ) : (
            <button type="button" className="main" onClick={collect} disabled={busy}>
              {busy ? "..." : `Collect +${AD_TOKENS} tokens`}
            </button>
          )}
          {error && <p className="error">{error}</p>}
          <p className="muted small">One ad a day.</p>
        </div>
      </BottomSheet>
    </>
  );
}
