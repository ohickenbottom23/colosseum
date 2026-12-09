// the one-time move to Glory per arena, run by hand against the real database (see migrate.ts).
// safe to run more than once. from the repo root, signed in with gcloud:
//   gcloud auth application-default login
//   npm --prefix functions run build
//   GOOGLE_CLOUD_PROJECT=your-project-id node functions/lib/functions/src/scripts/migrateArenaGlory.js
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { migrateArenaGlory } from "../migrate";

initializeApp();
migrateArenaGlory(getFirestore())
  .then((done) => console.log("Done:", done))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
