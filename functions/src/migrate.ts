import { BulkWriter, CollectionReference, FieldValue, Firestore } from "firebase-admin/firestore";
import { Arena, Position, Prediction, User } from "../../src/lib/types";
import { replayArena, ReplayCall } from "../../src/lib/arenaStats";
import { profileOf } from "../../src/lib/record";

// ---------- the one-time move to Glory per arena ----------
// works out everyone's Glory, rank, and record in each arena again from its settled calls, with
// today's Glory formula and rank rules, everyone starting at 100. it only ever starts from scratch
// and overwrites, so running it twice gives the same thing. tokens are never touched.
//
// for each arena it writes:
// - arenas/{id}/members/{uid} for everyone in it, and everyone who picked a side there and left
// - their Glory chart there (a "start" point at 100, then one per call that moved it)
// - each settled pick's result and rankResult, so Record and the result screen match
// then for every player: peakRank (never lower than it was, so nobody loses rank gear), the old
// Glory fields taken off their record, and their public profile without them
export async function migrateArenaGlory(db: Firestore) {
  const writer = db.bulkWriter();
  const peaks = new Map<string, number>();
  let members = 0;
  let picks = 0;

  const arenas = await db.collection("arenas").get();
  for (const arenaDoc of arenas.docs) {
    const arena = arenaDoc.data() as Arena;

    // every call in the arena with its picks (replayArena skips the ones that didn't settle)
    const callDocs = await db.collection("predictions").where("arenaId", "==", arenaDoc.id).get();
    const calls: ReplayCall[] = [];
    for (const callDoc of callDocs.docs) {
      const call = callDoc.data() as Prediction;
      const positions = (await callDoc.ref.collection("positions").get()).docs.map((d) => d.data() as Position);
      calls.push({ id: callDoc.id, status: call.status, outcome: call.outcome, selfGlory: call.selfGlory, resolvedAt: call.resolvedAt, positions });
    }

    const result = replayArena(arenaDoc.id, arena.memberIds ?? [], arena.createdAt ?? 0, calls);

    // clear out any chart points already here, so a second run doesn't leave old ones behind
    const existing = await arenaDoc.ref.collection("members").get();
    for (const m of existing.docs) await deleteAll(writer, m.ref.collection("glory"));
    await writer.flush();

    for (const member of result.members.values()) {
      const ref = arenaDoc.ref.collection("members").doc(member.uid);
      writer.set(ref, member);
      writer.set(ref.collection("glory").doc("start"), { at: member.joinedAt, glory: 100 });
      members++;
    }
    for (const point of result.points) {
      writer.set(arenaDoc.ref.collection("members").doc(point.uid).collection("glory").doc(point.callId), { at: point.at, glory: point.glory });
    }
    for (const [key, pick] of result.picks) {
      const [callId, uid] = key.split("/");
      writer.update(db.doc(`predictions/${callId}/positions/${uid}`), { result: pick.result, rankResult: pick.rankResult });
      picks++;
    }
    for (const [uid, tier] of result.peaks) peaks.set(uid, Math.max(peaks.get(uid) ?? 1, tier));
  }

  // every player: best rank, no more Glory on their own record, and a profile without it
  const users = await db.collection("users").get();
  for (const userDoc of users.docs) {
    const user = userDoc.data() as User;
    const peakRank = Math.max(user.peakRank ?? 1, peaks.get(userDoc.id) ?? 1);
    writer.update(userDoc.ref, {
      peakRank,
      glory: FieldValue.delete(),
      wins: FieldValue.delete(),
      calls: FieldValue.delete(),
      rankTier: FieldValue.delete(),
      onTheLine: FieldValue.delete(),
      bestWin: FieldValue.delete(),
      streak: FieldValue.delete(),
    });
    // set, not update, so the old Glory fields on it are gone too
    writer.set(db.doc(`profiles/${userDoc.id}`), profileOf({ ...user, uid: userDoc.id, peakRank }));
    await deleteAll(writer, db.collection(`profiles/${userDoc.id}/glory`));
  }

  await writer.close();
  return { arenas: arenas.size, members, picks, users: users.size };
}

async function deleteAll(writer: BulkWriter, collection: CollectionReference) {
  const docs = await collection.listDocuments();
  for (const d of docs) writer.delete(d);
}
