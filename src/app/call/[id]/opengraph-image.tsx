import { ImageResponse } from "next/og";
import { getPreview } from "@/serverPreview";
import { previewPot, previewSides, settlesLabel } from "@/lib/previews";

// the picture on the card when someone texts a call link. only from the public preview.
// a call that's over or taken down gets a plain Colosseum card
export const alt = "A call on Colosseum";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const dynamic = "force-dynamic";

const GARNET = "#73000A";
const DEEP = "#5A0008";
const GOLD = "#C9A227";
const CREAM = "#F7F0E3";
const QUIET = "#E6CFC9";
const SIDE_COLORS = ["#5B8FC7", "#F2A65A", "#3D6B35", "#8C6A2E"]; // YES, NO, then options 3 and 4

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const preview = await getPreview(id);

  if (!preview) {
    return new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: GARNET }}>
          <div style={{ fontSize: 110, fontWeight: 800, letterSpacing: 6, color: GOLD }}>COLOSSEUM</div>
          <div style={{ marginTop: 20, fontSize: 38, color: QUIET }}>Make calls about your friends. Be right, earn Glory.</div>
        </div>
      ),
      size
    );
  }

  const sides = previewSides(preview);
  const about = preview.subject ? `About ${preview.subject.name}` : preview.subjectLabel ? `About ${preview.subjectLabel}` : "";
  // long calls get a smaller font so they fit
  const textSize = preview.text.length > 120 ? 44 : preview.text.length > 60 ? 56 : 68;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", padding: "56px 64px", background: GARNET, color: CREAM }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 30 }}>
          <div style={{ display: "flex", fontWeight: 800, letterSpacing: 4, color: GOLD }}>COLOSSEUM</div>
          <div style={{ display: "flex", color: QUIET }}>{preview.arenaName}</div>
        </div>

        <div style={{ display: "flex", marginTop: 40, fontSize: textSize, fontWeight: 800, lineHeight: 1.15 }}>{preview.text}</div>
        {about && <div style={{ display: "flex", marginTop: 14, fontSize: 32, color: QUIET }}>{about}</div>}
        {preview.punishment && <div style={{ display: "flex", marginTop: 10, fontSize: 28, color: QUIET }}>{`Punishment: ${preview.punishment}`}</div>}

        <div style={{ display: "flex", marginTop: "auto", gap: 18 }}>
          {sides.map((s, i) => (
            <div
              key={s.label}
              style={{ display: "flex", flexDirection: "column", padding: "14px 22px", borderRadius: 18, background: SIDE_COLORS[i % 4], color: i >= 2 ? CREAM : "#1B1410" }}
            >
              <div style={{ display: "flex", fontSize: 30, fontWeight: 800 }}>{s.label}</div>
              <div style={{ display: "flex", fontSize: 24 }}>{`${s.people} ${s.people === 1 ? "person" : "people"} · ${s.total}`}</div>
            </div>
          ))}
          <div style={{ display: "flex", flexDirection: "column", justifyContent: "center", marginLeft: "auto", padding: "14px 22px", borderRadius: 18, background: DEEP }}>
            <div style={{ display: "flex", fontSize: 30, fontWeight: 800, color: CREAM }}>{`Pot ${previewPot(preview)}`}</div>
            {preview.deadline ? <div style={{ display: "flex", fontSize: 24, color: QUIET }}>{settlesLabel(preview.deadline)}</div> : null}
          </div>
        </div>
      </div>
    ),
    size
  );
}
