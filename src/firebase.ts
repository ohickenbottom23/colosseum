import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, connectAuthEmulator } from "firebase/auth";
import { getFirestore, connectFirestoreEmulator } from "firebase/firestore";
import { getFunctions, connectFunctionsEmulator } from "firebase/functions";
import { getStorage, connectStorageEmulator } from "firebase/storage";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET, // where chat photos go
};

// hot reload runs this file again, so reuse the app if it already exists
// (by name, since the server keeps its own small app for link previews, see serverPreview.ts)
const app = getApps().some((a) => a.name === "[DEFAULT]") ? getApp() : initializeApp(config);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app);
export const storage = getStorage(app);

// only connect once, connecting twice throws. globalThis survives hot reload
const g = globalThis as { emulatorsConnected?: boolean };

if (process.env.NEXT_PUBLIC_USE_EMULATORS === "true" && !g.emulatorsConnected) {
  // "localhost", not 127.0.0.1, so the emulator counts as the same site as the app (localhost:3000).
  // browsers wall off storage between different sites, which breaks redirect sign-in
  // the ports can be moved (NEXT_PUBLIC_EMULATOR_PORTS="9199,8180,5101" for auth, firestore,
  // functions, plus an optional 4th for storage) when another project's emulators are already
  // using the usual ones. storage stays on 9199 unless a 4th port is given
  const [authPort, firestorePort, functionsPort, storagePort = 9199] = (process.env.NEXT_PUBLIC_EMULATOR_PORTS ?? "9099,8080,5001,9199").split(",").map(Number);
  connectAuthEmulator(auth, `http://localhost:${authPort}`, { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", firestorePort);
  connectFunctionsEmulator(functions, "127.0.0.1", functionsPort);
  connectStorageEmulator(storage, "127.0.0.1", storagePort);
  g.emulatorsConnected = true;
}
