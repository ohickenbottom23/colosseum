"use client";

import { useId } from "react";
import { TopicIcon } from "./Icons";
import PersonLink from "./PersonLink";
import { AvatarLook, avatarFromUid, SKINS } from "@/lib/avatars";

// "Jake Kim" -> "JK", "Maya" -> "MA"
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export type Face = { uid: string; name: string; avatar?: AvatarLook | null };

// a Face from a player record. if we don't have them loaded, show "?" for now
export function faceOf(uid: string, players: { uid: string; displayName: string; avatar?: AvatarLook | null }[]): Face {
  const p = players.find((x) => x.uid === uid);
  return { uid, name: p?.displayName ?? "?", avatar: p?.avatar ?? null };
}

const INK = "#2A0A0C";

// ---------- the drawing (ported from docs/mockups/avatar-reference.py, 100x100 box) ----------

function Hair({ style, color }: { style: string; color: string }) {
  if (style === "short") return <path d="M24 50 C22 28 38 18 52 18 C68 18 80 28 77 50 C72 38 62 33 50 33 C38 33 29 38 24 50Z" fill={color} />;
  if (style === "messy")
    return <path d="M23 50 C20 30 32 16 50 16 C68 16 81 28 78 50 L72 38 L66 44 L60 34 L52 42 L46 33 L39 42 L33 35 L28 44Z" fill={color} />;
  if (style === "buzz")
    return <path d="M26 46 C26 30 38 22 50 22 C62 22 75 30 74 46 C68 38 60 35 50 35 C40 35 32 38 26 46Z" fill={color} opacity={0.85} />;
  if (style === "curly") {
    const spots = [[30, 38], [38, 28], [50, 24], [62, 28], [70, 38], [44, 30], [56, 30]];
    return <>{spots.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={8} fill={color} />)}</>;
  }
  if (style === "long")
    return <path d="M22 70 C16 40 30 16 50 16 C70 16 84 40 78 70 L72 70 C74 50 68 36 50 34 C32 36 26 50 28 70Z" fill={color} />;
  return null;
}

function Eyes({ style }: { style: string }) {
  const line = { stroke: INK, strokeWidth: 3, fill: "none", strokeLinecap: "round" as const };
  if (style === "happy")
    return (
      <>
        <path d="M38 55 q4 -5 8 0" {...line} />
        <path d="M55 55 q4 -5 8 0" {...line} />
      </>
    );
  if (style === "sly")
    return (
      <>
        <circle cx={42} cy={55} r={3.4} fill={INK} />
        <path d="M55 55 h8" {...line} />
      </>
    );
  return (
    <>
      <circle cx={42} cy={55} r={3.6} fill={INK} />
      <circle cx={59} cy={55} r={3.6} fill={INK} />
    </>
  );
}

function Mouth({ style }: { style: string }) {
  const line = { stroke: INK, strokeWidth: 3, fill: "none", strokeLinecap: "round" as const };
  if (style === "grin") return <path d="M41 66 q9 9 18 0 z" fill={INK} />;
  if (style === "smirk") return <path d="M43 68 q8 4 15 -3" {...line} />;
  return <path d="M42 66 q8 7 16 0" {...line} />;
}

function Gear({ id }: { id: string }) {
  if (id === "cap_back")
    return (
      <>
        <path d="M26 44 C26 26 40 18 52 18 C66 18 76 28 75 44 Z" fill="#73000A" />
        <rect x={40} y={38} width={22} height={5} rx={2.5} fill="#5A0008" />
        <circle cx={51} cy={19} r={2.5} fill="#C9A227" />
      </>
    );
  if (id === "shades")
    return (
      <>
        <rect x={33} y={50} width={15} height={9} rx={3} fill="#1B1410" />
        <rect x={52} y={50} width={15} height={9} rx={3} fill="#1B1410" />
        <rect x={47} y={52} width={6} height={2.5} fill="#1B1410" />
      </>
    );
  if (id === "headband") return <rect x={25} y={38} width={51} height={7} rx={3} fill="#5B8FC7" />;
  if (id === "helmet")
    return (
      <>
        <path d="M24 52 C22 28 36 16 50 16 C64 16 78 28 76 52 L68 52 L66 40 L34 40 L32 52Z" fill="#C9A227" />
        <path d="M50 4 C58 6 62 12 62 18 L38 18 C38 12 42 6 50 4Z" fill="#B3001B" />
      </>
    );
  if (id === "chain") return <path d="M34 86 q16 10 32 0" stroke="#C9A227" strokeWidth={3.5} fill="none" />;
  if (id === "beanie")
    return (
      <>
        <path d="M25 46 C25 24 40 15 50 15 C62 15 76 24 75 46 Z" fill="#F2A65A" />
        <rect x={24} y={40} width={52} height={8} rx={3} fill="#D98A3E" />
        <circle cx={50} cy={13} r={5} fill="#F7F0E3" />
      </>
    );
  if (id === "laurel") {
    const leaves = [[30, 30, -40], [25, 40, -70], [24, 51, -90], [70, 30, 40], [75, 40, 70], [76, 51, 90]];
    return (
      <>
        {leaves.map(([x, y, r]) => (
          <ellipse key={`${x}-${y}`} cx={x} cy={y} rx={5} ry={2.6} transform={`rotate(${r} ${x} ${y})`} fill="#C9A227" />
        ))}
      </>
    );
  }
  return null;
}

const HATS = ["cap_back", "helmet", "beanie"];

// just the picture, no link. the builder uses this for its previews
export function AvatarArt({ look, size }: { look: AvatarLook; size: number }) {
  // useId has characters like ":" that break url(#...), so keep just letters and numbers
  const clip = "av" + useId().replace(/[^a-zA-Z0-9]/g, "");
  const skin = SKINS[look.skin] ?? look.skin;
  const items = look.items ?? [];
  // a hat hides short hair. long hair still shows underneath it
  const hatOn = items.some((i) => HATS.includes(i));
  const showHair = !hatOn || look.hair === "long";

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ flexShrink: 0, display: "block" }} aria-hidden="true">
      <defs>
        <clipPath id={clip}>
          <circle cx={50} cy={50} r={50} />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect width={100} height={100} fill={look.bg} />
        <rect x={44} y={70} width={12} height={12} fill={skin} />
        <path d="M20 100 C22 84 34 78 50 78 C66 78 78 84 80 100Z" fill={look.shirt} />
        {items.includes("chain") && <Gear id="chain" />}
        <circle cx={50} cy={54} r={26} fill={skin} />
        <circle cx={24} cy={56} r={5} fill={skin} />
        <circle cx={76} cy={56} r={5} fill={skin} />
        {showHair && <Hair style={look.hair} color={look.hairColor} />}
        <Eyes style={look.eyes} />
        <Mouth style={look.mouth} />
        {items.filter((i) => i !== "chain" && i !== "laurel" && i !== "ring").map((i) => <Gear key={i} id={i} />)}
      </g>
      {items.includes("laurel") && <Gear id="laurel" />}
      {items.includes("ring") && <circle cx={50} cy={50} r={48} fill="none" stroke="#C9A227" strokeWidth={4} />}
    </svg>
  );
}

// someone's cartoon avatar. people who haven't saved one yet get a stand-in from their uid.
// link = tapping it opens their Record
export default function Avatar({ face, size = 36, link = false }: { face: Face; size?: number; link?: boolean }) {
  // a call about a thing, not a person ("the weather"): an icon instead of a face
  if (face.uid.startsWith("label:")) {
    return (
      <span className="avatar topic" style={{ width: size, height: size }} title={face.name} role="img" aria-label={face.name}>
        <TopicIcon size={Math.round(size * 0.5)} />
      </span>
    );
  }

  const circle = (
    <span className="avatar" style={{ width: size, height: size }} title={face.name} role="img" aria-label={face.name}>
      <AvatarArt look={face.avatar ?? avatarFromUid(face.uid)} size={size} />
    </span>
  );
  return link ? <PersonLink uid={face.uid}>{circle}</PersonLink> : circle;
}
