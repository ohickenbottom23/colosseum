"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/firebase";
import { useAuthUser, usePlayer } from "@/hooks";
import { AvatarLook, avatarFromUid, BGS, EYES, GEAR, HAIR_COLORS, HAIRS, HEADWEAR, MOUTHS, SHIRTS, SKINS } from "@/lib/avatars";
import { rankName } from "@/lib/ranks";
import { errorText } from "@/format";
import { AvatarArt } from "../ui/Avatar";
import { BackIcon } from "../ui/Icons";
import RankShield from "../ui/RankShield";

type Tab = "skin" | "hair" | "face" | "gear" | "colors";
const TABS: { value: Tab; label: string }[] = [
  { value: "skin", label: "Skin" },
  { value: "hair", label: "Hair" },
  { value: "face", label: "Face" },
  { value: "gear", label: "Gear" },
  { value: "colors", label: "Colors" },
];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// build your avatar. the preview updates as you tap, and nothing's saved until Save.
// the server checks every piece again (Plus gear needs Plus, rank gear needs the rank)
export default function AvatarPage() {
  const router = useRouter();
  const { authUser, loading } = useAuthUser();
  const player = usePlayer(authUser?.uid ?? null);
  const [look, setLook] = useState<AvatarLook | null>(null);
  const [tab, setTab] = useState<Tab>("skin");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!loading && !authUser) router.replace("/");
  }, [loading, authUser, router]);

  // start from what they have saved
  useEffect(() => {
    if (player && !look) setLook(player.avatar ?? avatarFromUid(player.uid));
  }, [player, look]);

  if (!authUser || !player || !look) return <main><p>Loading...</p></main>;

  const plus = !!player.plusOwned;
  const peak = player.peakRank ?? player.rankTier ?? 1;
  const change = (part: Partial<AvatarLook>) => {
    setNote("");
    setLook({ ...look, ...part });
  };

  // putting on gear. one thing on your head at a time, so a new hat swaps out the old one
  function toggleGear(id: string) {
    if (!look) return;
    const gear = GEAR.find((g) => g.id === id)!;
    if (gear.kind === "plus" && !plus) {
      router.push("/plus");
      return;
    }
    if (gear.kind === "rank" && peak < (gear.tier ?? 99)) {
      setNote(`Reach ${rankName(gear.tier ?? 5)} to unlock the ${gear.name.toLowerCase()}. It can't be bought.`);
      return;
    }
    if (look.items.includes(id)) change({ items: look.items.filter((i) => i !== id) });
    else {
      const others = HEADWEAR.includes(id) ? look.items.filter((i) => !HEADWEAR.includes(i)) : look.items;
      change({ items: [...others, id] });
    }
  }

  async function save() {
    setSaving(true);
    setNote("");
    try {
      await httpsCallable(functions, "saveAvatar")({ avatar: look });
      router.back();
    } catch (err) {
      setNote(errorText(err, "Couldn't save your avatar"));
      setSaving(false);
    }
  }

  // one tile: a small preview of you with that piece, and its name
  const tile = (key: string, part: Partial<AvatarLook>, label: string, on: boolean, extra?: React.ReactNode, onClick?: () => void) => (
    <button key={key} type="button" className={on ? "avatar-tile on" : "avatar-tile"} onClick={onClick ?? (() => change(part))}>
      <span className="avatar-tile-face">
        <AvatarArt look={{ ...look, ...part }} size={56} />
        {extra}
      </span>
      <span className="avatar-tile-name">{label}</span>
    </button>
  );

  // a plain color dot, for hair, shirt, and background colors
  const swatch = (key: string, color: string, on: boolean, onClick: () => void) => (
    <button key={key} type="button" className={on ? "swatch on" : "swatch"} style={{ background: color }} onClick={onClick} aria-label="Color" />
  );

  const gearSection = (kind: "free" | "plus" | "rank", title: string) => (
    <section className="avatar-section">
      <div className="section-head">
        <h2>{title}</h2>
        {kind === "plus" && plus && <span className="owned">Owned</span>}
      </div>
      <div className="avatar-grid">
        {kind === "free" &&
          tile("none", { items: look.items.filter((i) => !HEADWEAR.includes(i)) }, "None", !look.items.some((i) => HEADWEAR.includes(i)))}
        {GEAR.filter((g) => g.kind === kind).map((g) => {
          const locked = (g.kind === "plus" && !plus) || (g.kind === "rank" && peak < (g.tier ?? 99));
          const others = HEADWEAR.includes(g.id) ? look.items.filter((i) => !HEADWEAR.includes(i)) : look.items;
          const badge =
            g.kind === "plus" ? (
              <span className="plus-tag on-tile">PLUS</span>
            ) : g.kind === "rank" && locked ? (
              <span className="tile-shield">
                <RankShield tier={g.tier ?? 5} size={22} />
              </span>
            ) : null;
          const label = g.kind === "rank" ? `${g.name} · ${rankName(g.tier ?? 5)}` : g.name;
          return (
            <span key={g.id} className={locked ? "locked" : ""}>
              {tile(g.id, { items: [...others.filter((i) => i !== g.id), g.id] }, label, look.items.includes(g.id), badge, () => toggleGear(g.id))}
            </span>
          );
        })}
      </div>
    </section>
  );

  return (
    <main className="avatar-page">
      <div className="top-bar">
        <button type="button" className="icon-button" onClick={() => router.back()} aria-label="Back">
          <BackIcon />
        </button>
        <h1 className="avatar-title">Your avatar</h1>
        <button type="button" className="text-button" onClick={save} disabled={saving}>
          {saving ? "Saving..." : "Save"}
        </button>
      </div>

      <div className="avatar-preview">
        <AvatarArt look={look} size={150} />
      </div>
      <p className="avatar-caption">Shows up on every call, leaderboard, and chat message</p>

      <div className="chips one-row avatar-tabs">
        {TABS.map((t) => (
          <button key={t.value} type="button" className={tab === t.value ? "chip on" : "chip"} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>

      {note && <p className="error">{note}</p>}

      {tab === "skin" && (
        <section className="avatar-section">
          <div className="avatar-grid">
            {Object.keys(SKINS).map((s) => tile(s, { skin: s }, cap(s), look.skin === s))}
          </div>
        </section>
      )}

      {tab === "hair" && (
        <>
          <section className="avatar-section">
            <h2>Style</h2>
            <div className="avatar-grid">{HAIRS.map((h) => tile(h, { hair: h }, cap(h), look.hair === h))}</div>
          </section>
          <section className="avatar-section">
            <h2>Color</h2>
            <div className="swatches">{HAIR_COLORS.map((c) => swatch(c, c, look.hairColor === c, () => change({ hairColor: c })))}</div>
          </section>
        </>
      )}

      {tab === "face" && (
        <>
          <section className="avatar-section">
            <h2>Eyes</h2>
            <div className="avatar-grid">{EYES.map((e) => tile(e, { eyes: e }, cap(e), look.eyes === e))}</div>
          </section>
          <section className="avatar-section">
            <h2>Mouth</h2>
            <div className="avatar-grid">{MOUTHS.map((m) => tile(m, { mouth: m }, cap(m), look.mouth === m))}</div>
          </section>
        </>
      )}

      {tab === "gear" && (
        <>
          {gearSection("free", "Free")}
          {gearSection("plus", "Plus")}
          {gearSection("rank", "Earned by rank")}
          <p className="avatar-note">
            Every player builds an avatar for free. Plus adds more gear. Rank gear can only be earned, never bought.
          </p>
        </>
      )}

      {tab === "colors" && (
        <>
          <section className="avatar-section">
            <h2>Shirt</h2>
            <div className="swatches">{SHIRTS.map((c) => swatch(c, c, look.shirt === c, () => change({ shirt: c })))}</div>
          </section>
          <section className="avatar-section">
            <h2>Background</h2>
            <div className="swatches">{BGS.map((c) => swatch(c, c, look.bg === c, () => change({ bg: c })))}</div>
          </section>
        </>
      )}
    </main>
  );
}
