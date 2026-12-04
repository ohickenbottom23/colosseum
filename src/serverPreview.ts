import { cache } from "react";
import { getApp, getApps, initializeApp } from "firebase/app";
import { connectFirestoreEmulator, doc, getDoc, getFirestore } from "firebase/firestore/lite";
import { PublicPreview } from "@/lib/types";

// reads a call's public preview (previews/{callId}) on the server, for the card iMessage, Discord
// and the rest show when someone texts a call link. it's the same doc the signed-out shared link
// screen uses: anyone can read one by id, and it only has what that screen shows.
// its own small Firebase app (the "lite" Firestore, no live updates) so it never touches the app's
const app = getApps().some((a) => a.name === "server")
  ? getApp("server")
  : initializeApp(
      {
        apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
      },
      "server"
    );
const db = getFirestore(app);

// locally, use the emulator. the page and its picture each get their own copy of this file, so
// this can run twice on the same Firestore, and connecting twice throws. that just means it's done
if (process.env.NEXT_PUBLIC_USE_EMULATORS === "true") {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
  try {
    connectFirestoreEmulator(db, host, Number(port));
  } catch {
    // already connected
  }
}

// null when there isn't one: the call is settled, voided, taken down, or the id is junk.
// cache() so the page's metadata and its image share one read per request
export const getPreview = cache(async (callId: string): Promise<PublicPreview | null> => {
  if (!callId || callId.includes("/") || callId.length > 100) return null;
  try {
    const snap = await getDoc(doc(db, "previews", callId));
    return snap.exists() ? (snap.data() as PublicPreview) : null;
  } catch (err) {
    console.error("Reading a call preview failed", err);
    return null;
  }
});
