import type { Metadata } from "next";
import { getPreview } from "@/serverPreview";
import { previewSummary } from "@/lib/previews";
import CallView from "./CallView";

// the preview changes as people pick sides, so always read it fresh
export const dynamic = "force-dynamic";

// what iMessage, Discord and the rest show when someone texts a call link: the call, who it's
// about, the sides, the pot, and when it settles. built only from the public preview, so nothing
// private gets out. a call that's over (or taken down) has no preview and gets the plain card.
// the picture comes from opengraph-image.tsx next to this
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const preview = await getPreview(id);
  if (!preview) {
    return {
      title: "A call on Colosseum",
      description: "Make calls about your friends, pick a side, and earn Glory for being right.",
      openGraph: { title: "A call on Colosseum", siteName: "Colosseum" },
    };
  }
  const title = preview.text;
  const description = `${previewSummary(preview)} · ${preview.arenaName} on Colosseum`;
  return {
    title,
    description,
    openGraph: { title, description, siteName: "Colosseum", type: "website" },
    twitter: { card: "summary_large_image", title, description },
  };
}

export default function CallPage() {
  return <CallView />;
}
