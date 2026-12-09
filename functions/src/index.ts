import { initializeApp } from "firebase-admin/app";
import { getFirestore, DocumentReference, FieldValue, Transaction } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onDocumentCreated, onDocumentWritten } from "firebase-functions/v2/firestore";
import { defineSecret } from "firebase-functions/params";
import { AD_TOKENS, DEFAULT_TIME_ZONE, GIF_RATING, GIF_RESULTS, START_TOKENS, VOTE_WINDOW_MS } from "../../src/lib/constants";
import { Arena, ArenaMember, NotificationType, Payout, Position, Prediction, Profile, RankResult, Side, User, VoidReason } from "../../src/lib/types";
import { asPlayer, memberFrom, newMember } from "../../src/lib/arenaStats";
import { applyGlory } from "../../src/lib/glory";
import { canJoinArena, canLeaveArena, canMakeArena, canRemoveMember, canRenameArena, isMember, ownerAfterLeaving, validateArenaName } from "../../src/lib/arenas";
import { freeCallBackText, gearUnlockedText, pushText, onTheLineText, rankDownText, rankUpText, settledText, statsAfter, statsAfterFlip } from "../../src/lib/record";
import {
  canDelete,
  canResolve,
  isEarly,
  deletePayouts,
  canTakeSide,
  hasNoTakers,
  isAbout,
  playerAfter,
  refundAll,
  settle,
  sweepDecision,
} from "../../src/lib/resolve";
import { CloseChoice, closeTimeFor, NewCall, validateCloseTime, validateNewCall } from "../../src/lib/calls";
import { buildPreview } from "../../src/lib/previews";
import { mentionText, validMentions } from "../../src/lib/chat";
import { canDispute, canVote, disputeResult, disputeSideFor, flippedSide, isValidVote, openingVotes, payoutsAfterFlip, redoResult, voteIsOver } from "../../src/lib/disputes";
import { canWatchAd, isValidTimeZone, localDate, pickTimeZone, tokensToCollect } from "../../src/lib/tokens";
import { Gif, GiphyItem, gifFromGiphy, validateGifSearch } from "../../src/lib/gifs";
import { AvatarLook, checkAvatar, cleanAvatar, gearForTier, peakRankAfter, randomAvatar, withoutPlusGear } from "../../src/lib/avatars";
import { freeCallComesBack, plusCallAccess, referrerFor } from "../../src/lib/plus";
import { buildOptions, isPlusKind, isPush, NewOption, PUSH, sidesOf, validateKind } from "../../src/lib/kinds";
import { copyTimes, nextPostAt, repeatStops, WEEK_MS } from "../../src/lib/repeats";

initializeApp();
const db = getFirestore();

// every callable function has to be public at the Cloud Run level so the app can reach it (each
// one still checks who's signed in itself). heads up: firebase-functions 7.4 doesn't pass this
// through for onCall, and the CLI only makes a callable public when it first creates it, never
// on an update. so if one ever comes up on "Require authentication" (a 403 on every call),
// redeploying won't fix it. it has to be deleted and deployed again, or made public in Cloud Run
const callable = { invoker: "public" as const };

// ---------- records, profiles, and the bell ----------

// what anyone signed in can see about a player (profiles/{uid}): who they are and their best rank.
// never their picks, tokens, or anything from an arena (Glory and rank live in each arena)
function profileOf(user: User): Profile {
  return {
    uid: user.uid,
    name: user.displayName.split(" ")[0],
    avatar: user.avatar ?? null,
    peakRank: user.peakRank ?? 1,
  };
}

// someone's Glory, rank, and record in one arena
function memberRef(arenaId: string, uid: string) {
  return db.doc(`arenas/${arenaId}/members/${uid}`);
}

// a new member starts at 100, with the first point on their Glory chart there
function addMember(tx: Transaction, arenaId: string, uid: string, now: number) {
  tx.set(memberRef(arenaId, uid), newMember(uid, arenaId, now));
  tx.set(memberRef(arenaId, uid).collection("glory").doc("start"), { at: now, glory: newMember(uid, arenaId, now).glory });
}

// the app's own posts in an arena's chat (people can't write these, only Cloud Functions):
// a call was posted, a call settled, or a result is being disputed
function postToChat(tx: Transaction, arenaId: string, card: Record<string, unknown>) {
  tx.set(db.collection(`arenas/${arenaId}/messages`).doc(), { ...card, createdAt: FieldValue.serverTimestamp() });
}

// one row in someone's bell. arenaId says which arena a rank notice is about
function notify(tx: Transaction, uid: string, type: NotificationType, text: string, callId: string | null, at: number, arenaId?: string) {
  const row = { type, text, callId, at, read: false };
  tx.set(db.collection(`users/${uid}/notifications`).doc(), arenaId ? { ...row, arenaId } : row);
}

// after a call someone was in is settled (or a vote changes it): a point on their Glory chart in
// that arena if it moved, their public profile if their best rank went up, and the bell (the
// result, and any rank change there, naming the arena)
function recordResult(
  tx: Transaction,
  call: LoadedCall,
  user: User,
  before: ArenaMember,
  after: ArenaMember,
  peakRank: number,
  callId: string,
  text: string,
  rank: RankResult
) {
  const now = Date.now();
  const { arenaId } = call.prediction;
  const uid = user.uid;
  // one point per call, so a vote changing it just moves that point
  if (after.glory !== before.glory) tx.set(memberRef(arenaId, uid).collection("glory").doc(callId), { at: now, glory: after.glory });
  const peakBefore = user.peakRank ?? 1;
  if (peakRank !== peakBefore) tx.set(db.doc(`profiles/${uid}`), profileOf({ ...user, peakRank }));
  notify(tx, uid, "settled", text, callId, now);
  if (rank.after > rank.before) notify(tx, uid, "rank_up", rankUpText(rank.after, call.arenaName), null, now, arenaId);
  else if (rank.after < rank.before) notify(tx, uid, "rank_down", rankDownText(rank.after, call.arenaName), null, now, arenaId);
  else if (rank.onTheLine && !rank.onTheLineBefore) notify(tx, uid, "on_the_line", onTheLineText(rank.after, call.arenaName), null, now, arenaId);
  // the first time their best rank in any arena reaches Champion or Legend, that rank's avatar gear unlocks
  for (let tier = peakBefore + 1; tier <= peakRank; tier++) {
    const gear = gearForTier(tier);
    if (gear) notify(tx, uid, "gear_unlocked", gearUnlockedText(tier, gear.name), null, now);
  }
}

// the app calls this every time it opens. makes the player record the first time,
// and hands out the daily tokens once per day in the player's own timezone.
// safe to call as many times as you want
export const ensureUser = onCall(callable, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in first");
  }

  const uid = request.auth.uid;
  const token = request.auth.token;
  const ref = db.doc(`users/${uid}`);
  const fromPhone = request.data?.timeZone; // checked in pickTimeZone, junk gets ignored

  const profileRef = db.doc(`profiles/${uid}`);
  // who sent the invite link they signed up from (the app saves it from the link). checked below
  const referrer = request.data?.referrer;
  const referrerRef = typeof referrer === "string" && referrer && !referrer.includes("/") ? db.doc(`users/${referrer}`) : null;

  // transaction so two calls at once can't both create it
  await db.runTransaction(async (tx) => {
    const [snap, profileSnap, referrerSnap] = await Promise.all([tx.get(ref), tx.get(profileRef), referrerRef ? tx.get(referrerRef) : null]);
    const now = Date.now();

    if (!snap.exists) {
      // a brand new account from someone's invite link counts toward their Plus deal, once
      const referredBy = referrerFor(uid, referrer, !!referrerSnap?.exists);
      const { timeZone } = pickTimeZone(null, fromPhone, 0, now);
      const user: User = {
        uid,
        displayName: token.name ?? token.email ?? "Player",
        photoURL: token.picture ?? null,
        tokens: START_TOKENS,
        missedResolves: 0,
        overruled: 0,
        arenaIds: [], // they join or make one next (Glory and rank start there)
        lastGrantDate: localDate(now, timeZone), // starting tokens count as today's
        timeZone,
        timeZoneChangedAt: now,
        avatar: randomAvatar(), // a random free look. they can change it on the avatar page
        peakRank: 1,
        plusOwned: false,
        freePlusCall: "unused", // everyone gets one over/under or multiple choice call to try Plus
        referralCount: 0,
        createdAt: now,
      };
      if (referredBy) user.referredBy = referredBy;
      tx.set(ref, user);
      if (referredBy) tx.update(db.doc(`users/${referredBy}`), { referralCount: FieldValue.increment(1) });
      tx.set(profileRef, profileOf(user)); // their public profile
      return;
    }

    const user = snap.data() as User;

    // the timezone decides when their day starts for Collect (collectTokens)
    const tz = pickTimeZone(user.timeZone, fromPhone, user.timeZoneChangedAt ?? 0, now);

    const updates: Partial<User> = {};
    // players made before arenas or ranks existed don't have these yet
    if (!Array.isArray(user.arenaIds)) updates.arenaIds = [];
    if (typeof user.overruled !== "number") updates.overruled = 0;
    // players from before avatars get a random free one
    if (!user.avatar) updates.avatar = randomAvatar();
    if (typeof user.peakRank !== "number") updates.peakRank = user.rankTier ?? 1;
    if (tz.changed) {
      updates.timeZone = tz.timeZone;
      updates.timeZoneChangedAt = now;
    }

    if (Object.keys(updates).length > 0) tx.update(ref, updates);

    // players from before profiles existed get one now. one from before Glory was per arena still
    // has their Glory on it, so it's rewritten without it
    if (!profileSnap.exists || "glory" in (profileSnap.data() ?? {}) || updates.avatar || updates.peakRank) {
      tx.set(profileRef, profileOf({ ...user, ...updates }));
    }
  });

  return { ok: true };
});

// the daily tokens. they wait until the player taps Collect on home, once per day in their own
// timezone (ensureUser keeps that up to date). 50, but only up to 200. missed days don't add up
export const collectTokens = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const ref = db.doc(`users/${request.auth.uid}`);

  const granted = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("failed-precondition", "Your account isn't set up yet");
    const user = snap.data() as User;
    const today = localDate(Date.now(), isValidTimeZone(user.timeZone) ? user.timeZone : DEFAULT_TIME_ZONE);
    if (user.lastGrantDate === today) throw new HttpsError("failed-precondition", "You already collected today's tokens");
    const amount = tokensToCollect(user.tokens, user.lastGrantDate, today);
    if (amount <= 0) throw new HttpsError("failed-precondition", "You're at 200 tokens. Spend some, then collect today's");
    tx.update(ref, { tokens: user.tokens + amount, lastGrantDate: today });
    return amount;
  });

  return { granted };
});

// watched an ad: +10 tokens, once a day in their own timezone, not capped at 200.
// THIS IS A PROTOTYPE: there are no real ads, the app just shows a placeholder for a few seconds.
// there's nothing to check that an ad really played, which is why it's only once a day
export const watchAd = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const ref = db.doc(`users/${request.auth.uid}`);

  const granted = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("failed-precondition", "Your account isn't set up yet");
    const user = snap.data() as User;
    const today = localDate(Date.now(), isValidTimeZone(user.timeZone) ? user.timeZone : DEFAULT_TIME_ZONE);
    if (!canWatchAd(user.lastAdDate, today)) throw new HttpsError("failed-precondition", "You already watched one today. Come back tomorrow");
    tx.update(ref, { tokens: user.tokens + AD_TOKENS, lastAdDate: today });
    return AD_TOKENS;
  });

  return { granted };
});

// save your avatar. every piece is checked here: Plus gear needs Plus, rank gear needs your best
// rank to have reached it. the rules don't let the app write the user doc itself
export const saveAvatar = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const uid = request.auth.uid;
  const ref = db.doc(`users/${uid}`);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("failed-precondition", "Your account isn't set up yet");
    const user = snap.data() as User;
    const look = request.data?.avatar;
    const problem = checkAvatar(look, { plusOwned: user.plusOwned, peakRank: user.peakRank ?? 1 });
    if (problem) throw new HttpsError("invalid-argument", problem);
    const avatar = cleanAvatar(look as AvatarLook);
    tx.update(ref, { avatar });
    tx.set(db.doc(`profiles/${uid}`), profileOf({ ...user, avatar }));
  });

  return { ok: true };
});

// turn Plus on or off. THIS IS A PROTOTYPE: there's no payment anywhere, the store's button
// just calls this. { on: false } is the "Turn Plus off (testing)" switch. turning it off takes
// off any Plus gear they're wearing, and stops their repeat calls
export const buyPlus = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const uid = request.auth.uid;
  const on = request.data?.on !== false;
  const ref = db.doc(`users/${uid}`);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("failed-precondition", "Your account isn't set up yet");
    const user = snap.data() as User;
    if (on) {
      tx.update(ref, { plusOwned: true });
      return;
    }
    const avatar = user.avatar ? withoutPlusGear(user.avatar) : null;
    tx.update(ref, avatar ? { plusOwned: false, avatar } : { plusOwned: false });
    if (avatar) tx.set(db.doc(`profiles/${uid}`), profileOf({ ...user, avatar }));
  });

  if (!on) await stopRepeatsBy(uid);
  return { plusOwned: on };
});

// make a new call. the creator backs a side while posting it, so the call, their pick,
// and taking their tokens all happen in one transaction.
// the app works out the deadline in local time, we just check it's sensible
export const createCall = onCall(callable, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in first");
  }

  // anyone can send anything here, so only take the fields we expect, with the right types
  const data = request.data ?? {};
  const call: NewCall = {
    text: typeof data.text === "string" ? data.text : "",
    subjectId: typeof data.subjectId === "string" && data.subjectId ? data.subjectId : null,
    subjectLabel: typeof data.subjectLabel === "string" && data.subjectLabel.trim() ? data.subjectLabel : null,
    deadline: typeof data.deadline === "number" ? data.deadline : NaN,
    punishment: typeof data.punishment === "string" && data.punishment.trim() ? data.punishment.trim() : null,
  };
  const side = data.side;
  const stake = typeof data.stake === "number" ? data.stake : NaN;
  const arenaId = typeof data.arenaId === "string" ? data.arenaId : "";
  // when picks close: "halfway" (the default), "before" it settles, or a time they picked
  const closes: CloseChoice = data.closes === "before" || typeof data.closes === "number" ? data.closes : "halfway";
  // yes/no (the default), or the Plus kinds: over/under with a number, multiple choice with options
  const kind = data.kind ?? "yesNo";
  const number = data.number;
  const options = data.options;

  const uid = request.auth.uid;
  const now = Date.now();

  // no slashes, or the id could point somewhere else in the database
  if (!arenaId || arenaId.includes("/")) {
    throw new HttpsError("invalid-argument", "Pick an arena");
  }

  const problem = validateNewCall(call, uid, now, kind === "multi" ? "multi" : "yesNo");
  if (problem) {
    throw new HttpsError("invalid-argument", problem);
  }
  // saved on the call now and never changed after
  const closesAt = closeTimeFor(closes, now, call.deadline);
  const closeProblem = validateCloseTime(closesAt, now, call.deadline);
  if (closeProblem) {
    throw new HttpsError("invalid-argument", closeProblem);
  }
  if (typeof side !== "string") {
    throw new HttpsError("invalid-argument", "Pick your side");
  }

  const ref = db.collection("predictions").doc();
  const userRef = db.doc(`users/${uid}`);

  await db.runTransaction(async (tx) => {
    const [userSnap, arenaSnap] = await Promise.all([tx.get(userRef), tx.get(db.doc(`arenas/${arenaId}`))]);
    if (!userSnap.exists) throw new HttpsError("failed-precondition", "Your account isn't set up yet");

    // you can only post in an arena you're in, about someone who's in it too
    if (!arenaSnap.exists) throw new HttpsError("not-found", "That arena doesn't exist");
    const arena = arenaSnap.data() as Arena;
    if (!isMember(arena, uid)) throw new HttpsError("permission-denied", "You're not in this arena");
    if (call.subjectId && !isMember(arena, call.subjectId)) {
      throw new HttpsError("invalid-argument", "That person isn't in this arena");
    }

    // the kind of call: a real number on an over/under, 2 to 4 real options on multiple choice
    const kindProblem = validateKind(kind, number, options, arena.memberIds);
    if (kindProblem) throw new HttpsError("invalid-argument", kindProblem);
    const newOptions = kind === "multi" ? (options as NewOption[]) : [];
    // you can't be an option, same as you can't make a call about yourself
    if (newOptions.some((o) => o.uid === uid)) throw new HttpsError("invalid-argument", "You can't make a call about yourself");
    // person options show their first name, so look them up
    const optionUids = newOptions.filter((o) => o.uid).map((o) => o.uid as string);
    const optionUsers = optionUids.length ? await tx.getAll(...optionUids.map((u) => db.doc(`users/${u}`))) : [];
    const firstName = (u: string) => ((optionUsers.find((d) => d.id === u)?.data() as User | undefined)?.displayName ?? "Someone").split(" ")[0];

    // over/under and multiple choice need Plus, or their one free Plus call
    const user = userSnap.data() as User;
    const access = isPlusKind(kind) ? plusCallAccess(user) : null;
    if (isPlusKind(kind) && !access) throw new HttpsError("permission-denied", "That kind of call needs Plus");

    const prediction: Prediction = {
      id: ref.id,
      text: call.text.trim(),
      creatorId: uid,
      subjectId: call.subjectId,
      subjectLabel: call.subjectLabel?.trim() ?? null,
      arenaId,
      kind,
      deadline: call.deadline,
      status: "open",
      outcome: null,
      voidReason: null,
      createdAt: now,
      closesAt,
      resolvedAt: null,
    };
    if (kind === "overUnder") prediction.number = number;
    // picks on yourself win and lose Glory like anyone's, unless the creator ticked the box to turn it off
    prediction.selfGlory = data.selfGlory !== false;
    // Plus: a punishment for whoever gets it wrong (the free Plus call doesn't cover it)
    if (call.punishment) {
      if (!user.plusOwned) throw new HttpsError("permission-denied", "Punishments need Plus");
      prediction.punishment = call.punishment;
    }
    if (kind === "multi") prediction.options = buildOptions(newOptions, firstName);
    if (access === "free") prediction.usedFreePlusCall = true;
    // Plus: post a fresh copy every week. only for Plus owners, not the free Plus call
    if (data.repeat === true) {
      if (!user.plusOwned) throw new HttpsError("permission-denied", "Repeat calls need Plus");
      prediction.repeating = true;
      prediction.repeatNextAt = nextPostAt(now, closesAt, user.timeZone ?? DEFAULT_TIME_ZONE);
    }
    if (!sidesOf(prediction).includes(side)) throw new HttpsError("invalid-argument", "Pick your side");

    // same checks as anyone picking a side (whole tokens, enough of them, picks still open),
    // except the creator can back their own call with 0, so running out never stops a post
    const sideProblem = canTakeSide(prediction, user, stake, false, now, true);
    if (sideProblem) throw new HttpsError("failed-precondition", sideProblem);

    const position: Position = { uid, predictionId: ref.id, arenaId, side: side as Side, stake, createdAt: now };
    tx.set(ref, prediction);
    tx.set(ref.collection("positions").doc(uid), position);
    // the free Plus call is used up on this call (it comes back if the call doesn't count)
    tx.update(userRef, access === "free" ? { tokens: user.tokens - stake, freePlusCall: ref.id } : { tokens: user.tokens - stake });
    // so the app can tell which arena is busiest (for picking a default arena)
    tx.update(db.doc(`arenas/${arenaId}`), { lastCallAt: now });
    // and the arena's chat gets a card people can pick a side from
    postToChat(tx, arenaId, { kind: "call", uid, callId: ref.id });
  });

  return { id: ref.id };
});

// pick a side on a call. takes the tokens and saves your side in one transaction,
// so double taps or spending more than you have can't sneak through
export const takeSide = onCall(callable, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in first");
  }

  const data = request.data ?? {};
  const predictionId = typeof data.predictionId === "string" ? data.predictionId : "";
  const side = data.side;
  const stake = typeof data.stake === "number" ? data.stake : NaN;

  // no slashes, or the id could point somewhere else in the database
  if (!predictionId || predictionId.includes("/")) {
    throw new HttpsError("invalid-argument", "That call doesn't exist");
  }
  if (typeof side !== "string") {
    throw new HttpsError("invalid-argument", "Pick a side");
  }

  const uid = request.auth.uid;
  const predictionRef = db.doc(`predictions/${predictionId}`);
  const userRef = db.doc(`users/${uid}`);
  const positionRef = db.doc(`predictions/${predictionId}/positions/${uid}`);

  await db.runTransaction(async (tx) => {
    const [predictionSnap, userSnap, positionSnap] = await Promise.all([
      tx.get(predictionRef),
      tx.get(userRef),
      tx.get(positionRef),
    ]);

    if (!predictionSnap.exists) throw new HttpsError("not-found", "That call doesn't exist");
    if (!userSnap.exists) throw new HttpsError("failed-precondition", "Your account isn't set up yet");

    const prediction = predictionSnap.data() as Prediction;
    const user = userSnap.data() as User;
    const now = Date.now();

    // only members of the call's arena can pick a side
    if (!(user.arenaIds ?? []).includes(prediction.arenaId)) {
      throw new HttpsError("permission-denied", "You're not in this arena");
    }

    if (!sidesOf(prediction).includes(side)) throw new HttpsError("invalid-argument", "Pick a side");
    const problem = canTakeSide(prediction, user, stake, positionSnap.exists, now);
    if (problem) throw new HttpsError("failed-precondition", problem);

    const position: Position = { uid, predictionId, arenaId: prediction.arenaId, side: side as Side, stake, createdAt: now };
    // the person the call is about (or an option on multiple choice) can pick too. it only ever moves their tokens
    if (isAbout(prediction, uid)) position.onSelf = true;
    tx.set(positionRef, position);
    tx.update(userRef, { tokens: user.tokens - stake });
  });

  return { ok: true };
});

// ---------- arenas ----------

// a random code for invite links, like "Kx3_pQ9aLm2w". long enough that nobody can guess one
function makeInviteCode(): string {
  return randomBytes(9).toString("base64url");
}

// an invite code from the app, checked so it can't be used to poke at the database
function cleanCode(code: unknown): string {
  if (typeof code !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(code)) {
    throw new HttpsError("not-found", "That invite link doesn't work");
  }
  return code;
}

async function findArenaByCode(code: string) {
  const found = await db.collection("arenas").where("inviteCode", "==", code).limit(1).get();
  if (found.empty) throw new HttpsError("not-found", "That invite link doesn't work");
  return found.docs[0];
}

// make a new arena with you as the first member
export const createArena = onCall(callable, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in first");
  }

  const name = typeof request.data?.name === "string" ? request.data.name : "";
  const problem = validateArenaName(name);
  if (problem) throw new HttpsError("invalid-argument", problem);

  const uid = request.auth.uid;
  const userRef = db.doc(`users/${uid}`);
  const ref = db.collection("arenas").doc();
  const inviteCode = makeInviteCode();

  await db.runTransaction(async (tx) => {
    const userSnap = await tx.get(userRef);
    if (!userSnap.exists) throw new HttpsError("failed-precondition", "Your account isn't set up yet");
    const user = userSnap.data() as User;

    const tooMany = canMakeArena(user.arenaIds ?? []);
    if (tooMany) throw new HttpsError("failed-precondition", tooMany);

    const arena: Arena = { id: ref.id, name: name.trim(), ownerId: uid, memberIds: [uid], inviteCode, createdAt: Date.now() };
    tx.set(ref, arena);
    tx.update(userRef, { arenaIds: FieldValue.arrayUnion(ref.id) });
    addMember(tx, ref.id, uid, Date.now());
  });

  return { id: ref.id, inviteCode };
});

// join an arena from an invite link. joining one you're already in does nothing
export const joinArena = onCall(callable, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in first");
  }

  const code = cleanCode(request.data?.code);
  const uid = request.auth.uid;
  const arenaRef = (await findArenaByCode(code)).ref;
  const userRef = db.doc(`users/${uid}`);

  // the arena list and the member list always change together
  await db.runTransaction(async (tx) => {
    const [arenaSnap, userSnap, memberSnap] = await Promise.all([tx.get(arenaRef), tx.get(userRef), tx.get(memberRef(arenaRef.id, uid))]);
    if (!userSnap.exists) throw new HttpsError("failed-precondition", "Your account isn't set up yet");
    const arena = arenaSnap.data() as Arena;
    const user = userSnap.data() as User;

    const problem = canJoinArena(arena, uid, user.arenaIds ?? []);
    if (problem) throw new HttpsError("failed-precondition", problem);
    if (isMember(arena, uid)) return;

    tx.update(arenaRef, { memberIds: FieldValue.arrayUnion(uid) });
    tx.update(userRef, { arenaIds: FieldValue.arrayUnion(arenaRef.id) });
    // back in an arena you left: your Glory and rank there are right where you left them,
    // so leaving and coming back can't wipe a bad record
    if (memberSnap.exists) tx.update(memberSnap.ref, { left: FieldValue.delete() });
    else addMember(tx, arenaRef.id, uid, Date.now());
  });

  return { arenaId: arenaRef.id };
});

// what an arena invite link shows before you sign in: the arena's name and size.
// a call link's call comes from its public preview (below), not from here
export const previewInvite = onCall(callable, async (request) => {
  const code = cleanCode(request.data?.code);
  const arenaSnap = await findArenaByCode(code);
  const arena = arenaSnap.data() as Arena;
  return { arena: { name: arena.name, memberCount: arena.memberIds.length } };
});

// ---------- public previews of shared calls ----------

// rebuild previews/{callId} from the call as it is now, or remove it once the call isn't open.
// in a transaction so it reads the call again if it changes underneath (a settled call never
// gets a preview written back by a slower update)
async function refreshPreview(callId: string) {
  const callRef = db.doc(`predictions/${callId}`);
  const previewRef = db.doc(`previews/${callId}`);

  await db.runTransaction(async (tx) => {
    const callSnap = await tx.get(callRef);
    const call = callSnap.data() as Prediction | undefined;
    if (!call || call.status !== "open" || !call.text) {
      tx.delete(previewRef);
      return;
    }

    const [positionSnaps, arenaSnap, reactionSnaps] = await Promise.all([
      tx.get(callRef.collection("positions")),
      tx.get(db.doc(`arenas/${call.arenaId}`)),
      tx.get(callRef.collection("reactions")),
    ]);
    const positions = positionSnaps.docs.map((d) => d.data() as Position);
    const optionUids = (call.options ?? []).filter((o) => o.uid).map((o) => o.uid as string);
    const uids = [...new Set([...(call.subjectId ? [call.subjectId] : []), ...optionUids, ...positions.map((p) => p.uid)])];
    const userSnaps = uids.length ? await tx.getAll(...uids.map((u) => db.doc(`users/${u}`))) : [];
    const users = new Map(userSnaps.filter((u) => u.exists).map((u) => [u.id, u.data() as User]));
    // reactions are one doc each, "{uid}_{type}" (older one-per-person docs from before don't count)
    const reactionCount = reactionSnaps.docs.filter((d) => d.id.includes("_")).length;

    const preview = buildPreview(call, (arenaSnap.data() as Arena | undefined)?.name ?? "", positions, users, reactionCount);
    if (preview) tx.set(previewRef, preview);
    else tx.delete(previewRef);
  });
}

// the call changed (made, settled, voided, taken down), someone picked a side, or someone reacted
export const previewOnCall = onDocumentWritten("predictions/{callId}", (event) => refreshPreview(event.params.callId));
export const previewOnSide = onDocumentWritten("predictions/{callId}/positions/{uid}", (event) => refreshPreview(event.params.callId));
export const previewOnReaction = onDocumentWritten("predictions/{callId}/reactions/{reactionId}", (event) =>
  refreshPreview(event.params.callId)
);

// ---------- ending a call (settling or voiding) ----------

// everything we need to end a call, read inside a transaction
async function loadCall(tx: Transaction, ref: DocumentReference) {
  const snap = await tx.get(ref);
  if (!snap.exists) return null;
  const prediction = snap.data() as Prediction;

  const positionSnaps = await tx.get(ref.collection("positions"));
  const positions = positionSnaps.docs.map((d) => d.data() as Position);

  // everyone who played, plus the creator (they might need a missedResolves bump)
  const uids = new Set(positions.map((p) => p.uid));
  uids.add(prediction.creatorId);
  const userSnaps = await tx.getAll(...[...uids].map((uid) => db.doc(`users/${uid}`)));
  const users = new Map(userSnaps.filter((u) => u.exists).map((u) => [u.id, u.data() as User]));

  // everyone's Glory and rank in this arena, and its name for the bell. someone with no stats
  // here yet (from before Glory was per arena, until the migration runs) starts at 100
  const arenaSnap = await tx.get(db.doc(`arenas/${prediction.arenaId}`));
  const arenaName = arenaSnap.exists ? (arenaSnap.data() as Arena).name : "your arena";
  const memberSnaps = positions.length > 0 ? await tx.getAll(...positions.map((p) => memberRef(prediction.arenaId, p.uid))) : [];
  const members = new Map<string, ArenaMember>();
  positions.forEach((p, i) => {
    const snap = memberSnaps[i];
    members.set(p.uid, snap.exists ? (snap.data() as ArenaMember) : newMember(p.uid, prediction.arenaId, Date.now()));
  });

  return { prediction, positions, users, members, arenaName };
}

type LoadedCall = NonNullable<Awaited<ReturnType<typeof loadCall>>>;

// apply everyone's payout, save it on their position, and update the call
function finishCall(
  tx: Transaction,
  ref: DocumentReference,
  call: LoadedCall,
  payouts: Payout[],
  counted: boolean,
  callUpdate: Partial<Prediction>,
  missedResolve = false
) {
  // a push is a refund that still goes in the bell and the chat
  const push = isPush(callUpdate.outcome);
  // build each player's update first so nobody's record gets written twice.
  // tokens go on the user, Glory and rank on their stats in this arena
  const updates = new Map<string, Record<string, number | boolean | string>>();
  for (const payout of payouts) {
    const user = call.users.get(payout.uid);
    const member = call.members.get(payout.uid);
    if (!user || !member) continue;
    // a settled call can move your rank. voided ones and pushes (refunds) never do, so no rankResult
    const { player, rankResult } = playerAfter(asPlayer(user.tokens, member), payout, counted);
    tx.update(ref.collection("positions").doc(payout.uid), rankResult ? { result: payout, rankResult } : { result: payout });
    if (!counted || !rankResult) {
      updates.set(payout.uid, { tokens: player.tokens });
      if (push) notify(tx, payout.uid, "settled", pushText(call.prediction.text), ref.id, Date.now());
      continue;
    }

    // a settled pick also moves their streak and best win here, and goes on their record and in the bell
    const stake = call.positions.find((p) => p.uid === payout.uid)?.stake ?? 0;
    const after: ArenaMember = { ...memberFrom(member, player), ...statsAfter(member, payout, stake) };
    // their best rank ever, in any arena, only goes up (it unlocks rank gear for their avatar)
    const peakRank = peakRankAfter(user.peakRank, after.rankTier);
    updates.set(payout.uid, { tokens: player.tokens, peakRank });
    tx.set(memberRef(call.prediction.arenaId, payout.uid), after);
    const moved = rankResult.gloryAfter - rankResult.gloryBefore;
    recordResult(tx, call, user, member, after, peakRank, ref.id, settledText(call.prediction.text, payout, stake, moved), rankResult);
  }

  // a call posted with someone's free Plus call that didn't count gives it back (unless they
  // just didn't settle it in time). only if it's still this call's, so it can't come back twice
  const reason = callUpdate.voidReason ?? (push ? "push" : null);
  if (!counted && reason && freeCallComesBack(call.prediction, reason)) {
    const creatorId = call.prediction.creatorId;
    const creator = call.users.get(creatorId);
    if (creator && creator.freePlusCall === ref.id) {
      updates.set(creatorId, { ...updates.get(creatorId), freePlusCall: "unused" });
      notify(tx, creatorId, "plus_back", freeCallBackText(reason), ref.id, Date.now());
    }
  }

  if (missedResolve) {
    const creatorId = call.prediction.creatorId;
    const creator = call.users.get(creatorId);
    if (creator) {
      updates.set(creatorId, { ...updates.get(creatorId), missedResolves: creator.missedResolves + 1 });
    }
  }

  for (const [uid, fields] of updates) {
    tx.update(db.doc(`users/${uid}`), fields);
  }
  tx.update(ref, { ...callUpdate, resolvedAt: Date.now() });

  // a real settle goes in the arena's chat, with how it went for everyone. so does a push
  // (refunds from voiding post nothing)
  if ((counted || push) && callUpdate.outcome) {
    postToChat(tx, call.prediction.arenaId, {
      kind: "settled",
      uid: call.prediction.creatorId,
      callId: ref.id,
      outcome: callUpdate.outcome,
      byVote: false,
      results: settledLines(payouts, call.members),
    });
  }
}

// one line per person on a settled card: did they call it, and how much their Glory moved
// onSelf here means tokens only (a pick on yourself with Glory turned off)
function settledLines(payouts: Payout[], members: Map<string, ArenaMember>) {
  return payouts.map((payout) => {
    const member = members.get(payout.uid);
    // what really moved (rounded to one decimal, like everywhere else)
    const moved = member && !payout.onSelf ? applyGlory(member.glory, payout.gloryChange) - member.glory : 0;
    return { uid: payout.uid, won: payout.won, glory: Math.round(moved * 10) / 10, onSelf: !!payout.onSelf };
  });
}

function voidCall(tx: Transaction, ref: DocumentReference, call: LoadedCall, reason: VoidReason) {
  // everyone gets their stake back, and it doesn't count as a played call
  finishCall(tx, ref, call, refundAll(call.positions), false, { status: "void", voidReason: reason }, reason === "not_resolved");
}

// the creator says what happened. pays everyone out in one transaction
export const resolveCall = onCall(callable, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in first");
  }

  const data = request.data ?? {};
  const predictionId = typeof data.predictionId === "string" ? data.predictionId : "";
  const outcome = data.outcome;

  if (!predictionId || predictionId.includes("/")) {
    throw new HttpsError("invalid-argument", "That call doesn't exist");
  }
  if (typeof outcome !== "string") {
    throw new HttpsError("invalid-argument", "Pick what happened");
  }

  const uid = request.auth.uid;
  const ref = db.doc(`predictions/${predictionId}`);

  const status = await db.runTransaction(async (tx) => {
    const call = await loadCall(tx, ref);
    if (!call) throw new HttpsError("not-found", "That call doesn't exist");

    const now = Date.now();
    const problem = canResolve(call.prediction, uid, now);
    if (problem) throw new HttpsError("failed-precondition", problem);
    // settling before the deadline closes picks right away: this transaction changes the status,
    // so a takeSide running at the same time gets retried and turned down ("isn't open anymore")
    const early = isEarly(call.prediction, now) ? { settledEarly: true } : {};

    // a push works on every kind of call. "none" is what multiple choice's old "It didn't happen" sent
    const push = isPush(outcome) || (call.prediction.kind === "multi" && outcome === "none");
    if (!push && !sidesOf(call.prediction).includes(outcome)) throw new HttpsError("invalid-argument", "Pick what happened");

    // nobody else joined, so there's nothing to settle
    if (hasNoTakers(call.prediction, call.positions)) {
      voidCall(tx, ref, call, "no_takers");
      return "void";
    }

    // a push: nobody wins or loses. everyone gets their stake back, no Glory or rank moves, and it
    // doesn't count as a played call. it's settled (so it can be disputed) with "push" as the outcome
    if (push) {
      finishCall(tx, ref, call, refundAll(call.positions), false, { status: "resolved", outcome: PUSH, ...early });
      return "resolved";
    }

    const payouts = settle(call.positions, outcome as Side, !!call.prediction.selfGlory);
    finishCall(tx, ref, call, payouts, true, { status: "resolved", outcome: outcome as Side, ...early });
    return "resolved";
  });

  return { status };
});

// the person a call is about takes it down. everyone else gets their tokens back,
// and the text is wiped so the words about them are gone
export const deleteCall = onCall(callable, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in first");
  }

  const data = request.data ?? {};
  const predictionId = typeof data.predictionId === "string" ? data.predictionId : "";
  if (!predictionId || predictionId.includes("/")) {
    throw new HttpsError("invalid-argument", "That call doesn't exist");
  }

  const uid = request.auth.uid;
  const ref = db.doc(`predictions/${predictionId}`);

  await db.runTransaction(async (tx) => {
    const call = await loadCall(tx, ref);
    if (!call) throw new HttpsError("not-found", "That call doesn't exist");

    const problem = canDelete(call.prediction, uid);
    if (problem) throw new HttpsError("failed-precondition", problem);

    finishCall(tx, ref, call, deletePayouts(call.positions, uid), false, {
      status: "void",
      voidReason: "subject_killed",
      text: "",
      repeating: false,
    });
  });

  return { ok: true };
});

// ---------- disputes ----------

function cleanCallId(id: unknown): string {
  const callId = typeof id === "string" ? id : "";
  if (!callId || callId.includes("/")) throw new HttpsError("invalid-argument", "That call doesn't exist");
  return callId;
}

// the members of a call's arena, who all get a vote on a dispute. read inside the transaction
async function arenaMembers(tx: Transaction, arenaId: string): Promise<string[]> {
  const snap = await tx.get(db.doc(`arenas/${arenaId}`));
  return snap.exists ? (snap.data() as Arena).memberIds : [];
}

// a vote is over. a majority against the creator flips the result: everyone's first result is
// taken back and the other side's applied, and the creator gets an overruled mark.
// otherwise (including a tie) the creator's result stands and nothing changes
function finishVote(tx: Transaction, ref: DocumentReference, call: LoadedCall, votes: Record<string, Side>) {
  const prediction = { ...call.prediction, votes };
  if (disputeResult(prediction) === "upheld") {
    tx.update(ref, { status: "resolved", votes, disputeResult: "upheld" });
    return;
  }

  // build each player's update first so the creator's record only gets written once
  const updates = new Map<string, Record<string, number | boolean | string>>();
  const moves = new Map<string, number>(); // how much each person's Glory moved, for the chat
  const payouts = payoutsAfterFlip(call.positions, prediction);
  for (const position of call.positions) {
    const user = call.users.get(position.uid);
    const member = call.members.get(position.uid);
    const payout = payouts.find((p) => p.uid === position.uid);
    if (!user || !member || !payout || !position.result) continue;

    // from a push (no rankResult, it never counted) the new result is like settling it fresh
    const { player, rankResult } = redoResult(asPlayer(user.tokens, member), { result: position.result, rankResult: position.rankResult }, payout);
    const stats = position.rankResult
      ? statsAfterFlip(member, position.result, payout, position.stake)
      : statsAfter(member, payout, position.stake);
    const after: ArenaMember = { ...memberFrom(member, player), ...stats };
    const peakRank = peakRankAfter(user.peakRank, after.rankTier);
    updates.set(position.uid, { tokens: player.tokens, peakRank });
    moves.set(position.uid, after.glory - member.glory);
    tx.set(memberRef(prediction.arenaId, position.uid), after);
    const moved = rankResult.gloryAfter - rankResult.gloryBefore;
    const text = `A vote changed the result. ${settledText(call.prediction.text, payout, position.stake, moved)}`;
    recordResult(tx, call, user, member, after, peakRank, ref.id, text, rankResult);
    tx.update(ref.collection("positions").doc(position.uid), { result: payout, rankResult });
    // so home shows them the result screen again with the new result
    tx.delete(db.doc(`users/${position.uid}/seen/${ref.id}`));
  }

  const creatorId = prediction.creatorId;
  const creator = call.users.get(creatorId);
  if (creator) updates.set(creatorId, { ...updates.get(creatorId), overruled: (creator.overruled ?? 0) + 1 });
  for (const [uid, fields] of updates) tx.update(db.doc(`users/${uid}`), fields);

  const outcome: Side = flippedSide(prediction);
  tx.update(ref, { status: "resolved", outcome, votes, disputeResult: "flipped", resolvedAt: Date.now() });

  // the chat hears the new result too
  const results = call.positions.map((position) => {
    const payout = payouts.find((p) => p.uid === position.uid)!;
    const moved = !payout.onSelf ? moves.get(position.uid) ?? 0 : 0;
    return { uid: position.uid, won: payout.won, glory: Math.round(moved * 10) / 10, onSelf: !!payout.onSelf };
  });
  postToChat(tx, prediction.arenaId, { kind: "settled", uid: creatorId, callId: ref.id, outcome, byVote: true, results });
}

// someone who picked a side says the result is wrong. starts a vote for the whole arena
export const disputeCall = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const uid = request.auth.uid;
  const ref = db.doc(`predictions/${cleanCallId(request.data?.predictionId)}`);

  const status = await db.runTransaction(async (tx) => {
    const call = await loadCall(tx, ref);
    if (!call) throw new HttpsError("not-found", "That call doesn't exist");
    const members = await arenaMembers(tx, call.prediction.arenaId);
    const pickedASide = call.positions.some((p) => p.uid === uid);
    const problem = canDispute(call.prediction, uid, pickedASide, Date.now());
    if (problem) throw new HttpsError("failed-precondition", problem);

    const now = Date.now();
    // what they say really happened: the other side, or on multiple choice the option they pick
    const disputeSide = disputeSideFor(call.prediction, request.data?.side);
    if (!disputeSide) throw new HttpsError("invalid-argument", "Pick what really happened");
    const votes = openingVotes(call.prediction, uid, disputeSide);
    const disputed: Prediction = { ...call.prediction, status: "disputed", disputedBy: uid, disputedAt: now, votes, disputeSide };
    // in a two person arena both have already voted, so it's over right away (a tie, so the result stands)
    if (voteIsOver(disputed, members, now)) {
      finishVote(tx, ref, { ...call, prediction: disputed }, votes);
      return "finished";
    }
    tx.update(ref, { status: "disputed", disputedBy: uid, disputedAt: now, votes, disputeSide });
    // everyone in the arena votes, so the chat gets a card to vote from
    postToChat(tx, call.prediction.arenaId, { kind: "dispute", uid, callId: ref.id });
    return "disputed";
  });

  return { status };
});

// a vote on what really happened, from anyone in the arena. ends the vote once everyone's in
export const voteOnDispute = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const uid = request.auth.uid;
  const ref = db.doc(`predictions/${cleanCallId(request.data?.predictionId)}`);
  const side = request.data?.side;

  const status = await db.runTransaction(async (tx) => {
    const call = await loadCall(tx, ref);
    if (!call) throw new HttpsError("not-found", "That call doesn't exist");
    const members = await arenaMembers(tx, call.prediction.arenaId);
    const problem = canVote(call.prediction, uid, members.includes(uid), Date.now());
    if (problem) throw new HttpsError("failed-precondition", problem);
    // the vote is between the creator's result and the disputer's, nothing else
    if (!isValidVote(call.prediction, side)) throw new HttpsError("invalid-argument", "Pick what really happened");

    const votes = { ...call.prediction.votes, [uid]: side as Side };
    if (voteIsOver({ ...call.prediction, votes }, members, Date.now())) {
      finishVote(tx, ref, call, votes);
      return "finished";
    }
    tx.update(ref, { votes });
    return "voted";
  });

  return { status };
});

// ---------- repeat calls ----------

// stop every repeating call someone made (they turned Plus off). only the newest copy in a chain
// has repeating on, so that's the one that gets switched off
async function stopRepeatsBy(uid: string, arenaId?: string) {
  let q = db.collection("predictions").where("creatorId", "==", uid).where("repeating", "==", true);
  if (arenaId) q = q.where("arenaId", "==", arenaId);
  const found = await q.get();
  await Promise.all(found.docs.map((d) => d.ref.update({ repeating: false })));
}

// post the next copy of one repeating call, if it's time. in a transaction so it only happens once.
// the copy takes over the chain (only the newest copy has repeating on)
async function postRepeat(ref: DocumentReference): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return false;
    const old = snap.data() as Prediction;
    if (!old.repeating || (old.repeatNextAt ?? Infinity) > Date.now()) return false;

    const [creatorSnap, arenaSnap, pickSnap] = await Promise.all([
      tx.get(db.doc(`users/${old.creatorId}`)),
      tx.get(db.doc(`arenas/${old.arenaId}`)),
      tx.get(ref.collection("positions").doc(old.creatorId)),
    ]);
    const creator = creatorSnap.data() as User | undefined;
    const arena = arenaSnap.data() as Arena | undefined;
    // it stops if the creator lost Plus, left, or the person it's about left
    if (!creator || !arena || repeatStops(old, !!creator.plusOwned, arena.memberIds)) {
      tx.update(ref, { repeating: false });
      return false;
    }

    const now = Date.now();
    const copyRef = db.collection("predictions").doc();
    const times = copyTimes(old);
    const copy: Prediction = {
      id: copyRef.id,
      text: old.text,
      creatorId: old.creatorId,
      subjectId: old.subjectId,
      subjectLabel: old.subjectLabel,
      arenaId: old.arenaId,
      kind: old.kind ?? "yesNo",
      deadline: times.deadline,
      closesAt: times.closesAt,
      status: "open",
      outcome: null,
      voidReason: null,
      createdAt: now,
      resolvedAt: null,
      repeating: true,
      repeatNextAt: (old.repeatNextAt ?? now) + WEEK_MS,
    };
    if (old.number !== undefined) copy.number = old.number;
    if (old.options) copy.options = old.options;
    if (old.punishment) copy.punishment = old.punishment;
    if (old.selfGlory !== undefined) copy.selfGlory = old.selfGlory;
    // the creator's pick on the copy is the same side or option, at 0 tokens
    const side = (pickSnap.data() as Position | undefined)?.side ?? sidesOf(old)[0];
    tx.set(copyRef, copy);
    tx.set(copyRef.collection("positions").doc(old.creatorId), {
      uid: old.creatorId,
      predictionId: copyRef.id,
      arenaId: old.arenaId,
      side,
      stake: 0,
      createdAt: now,
    } as Position);
    tx.update(ref, { repeating: false });
    tx.update(db.doc(`arenas/${old.arenaId}`), { lastCallAt: now });
    postToChat(tx, old.arenaId, { kind: "call", uid: old.creatorId, callId: copyRef.id });
    return true;
  });
}

// every repeating call whose next copy is due
async function runRepeatsNow(): Promise<number> {
  const due = await db.collection("predictions").where("repeating", "==", true).where("repeatNextAt", "<=", Date.now()).limit(200).get();
  let posted = 0;
  for (const doc of due.docs) if (await postRepeat(doc.ref)) posted++;
  return posted;
}

export const repeatCalls = onSchedule("every 1 hours", async () => {
  await runRepeatsNow();
});

// the emulator doesn't run scheduled functions, so this runs them by hand. never deployed
export const runRepeats =
  process.env.FUNCTIONS_EMULATOR === "true" ? onCall(callable, async () => ({ posted: await runRepeatsNow() })) : undefined;

// the creator turns repeating off from the call page
export const stopRepeat = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const ref = db.doc(`predictions/${cleanCallId(request.data?.predictionId)}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError("not-found", "That call doesn't exist");
    if ((snap.data() as Prediction).creatorId !== request.auth!.uid) {
      throw new HttpsError("permission-denied", "Only the person who made the call can stop it repeating");
    }
    tx.update(ref, { repeating: false });
  });
  return { ok: true };
});

// ---------- leaving and removing ----------

// take someone out of an arena: off both lists in one transaction, ownership handed on if the
// owner left. then the open calls they made or that are about them get voided (refunding
// everyone), since nobody could settle them or the person they're about isn't there anymore
async function takeOutOfArena(arenaId: string, targetUid: string, byUid: string, removing: boolean) {
  const arenaRef = db.doc(`arenas/${arenaId}`);
  const userRef = db.doc(`users/${targetUid}`);

  await db.runTransaction(async (tx) => {
    const [arenaSnap, memberSnap] = await Promise.all([tx.get(arenaRef), tx.get(memberRef(arenaId, targetUid))]);
    if (!arenaSnap.exists) throw new HttpsError("not-found", "That arena doesn't exist");
    const arena = arenaSnap.data() as Arena;

    const problem = removing ? canRemoveMember(arena, byUid, targetUid) : canLeaveArena(arena, targetUid);
    if (problem) throw new HttpsError("failed-precondition", problem);

    const arenaUpdate: Record<string, unknown> = { memberIds: FieldValue.arrayRemove(targetUid) };
    const owner = ownerAfterLeaving(arena, targetUid);
    if (owner) arenaUpdate.ownerId = owner;
    if (removing) arenaUpdate.removedIds = FieldValue.arrayUnion(targetUid);
    tx.update(arenaRef, arenaUpdate);
    tx.update(userRef, { arenaIds: FieldValue.arrayRemove(arenaId) });
    // their stats here stay (off the leaderboard), for their picks still to settle and in case they come back
    if (memberSnap.exists) tx.update(memberSnap.ref, { left: true });
    else tx.set(memberSnap.ref, { ...newMember(targetUid, arenaId, Date.now()), left: true });
  });

  // repeat calls they made here, or that are about them, stop
  const repeating = await db.collection("predictions").where("arenaId", "==", arenaId).where("repeating", "==", true).get();
  await Promise.all(
    repeating.docs.filter((d) => d.data().creatorId === targetUid || isAbout(d.data() as Prediction, targetUid)).map((d) => d.ref.update({ repeating: false }))
  );

  const open = await db.collection("predictions").where("arenaId", "==", arenaId).where("status", "==", "open").get();
  let voided = 0;
  for (const doc of open.docs) {
    const p = doc.data() as Prediction;
    if (p.creatorId !== targetUid && !isAbout(p, targetUid)) continue;

    // each in its own transaction, checking it's still open
    const did = await db.runTransaction(async (tx) => {
      const call = await loadCall(tx, doc.ref);
      if (!call || call.prediction.status !== "open") return false;
      // a call about someone who's gone gets its text wiped, like when they take it down
      const about = isAbout(call.prediction, targetUid);
      finishCall(tx, doc.ref, call, refundAll(call.positions), false, {
        status: "void",
        voidReason: "member_left",
        ...(about ? { text: "" } : {}),
      });
      return true;
    });
    if (did) voided++;
  }
  return voided;
}

function cleanArenaId(id: unknown): string {
  if (typeof id !== "string" || !id || id.includes("/")) throw new HttpsError("invalid-argument", "That arena doesn't exist");
  return id;
}

// leave an arena you're in
// the arena's owner renames it. open calls' public previews show the arena's name, so they're redone
export const renameArena = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const arenaId = cleanArenaId(request.data?.arenaId);
  const name = typeof request.data?.name === "string" ? request.data.name : "";
  const arenaRef = db.doc(`arenas/${arenaId}`);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(arenaRef);
    if (!snap.exists) throw new HttpsError("not-found", "That arena doesn't exist");
    const problem = canRenameArena(snap.data() as Arena, request.auth!.uid, name);
    if (problem) throw new HttpsError("failed-precondition", problem);
    tx.update(arenaRef, { name: name.trim() });
  });

  const open = await db.collection("predictions").where("arenaId", "==", arenaId).where("status", "==", "open").get();
  await Promise.all(open.docs.map((d) => refreshPreview(d.id)));
  return { ok: true };
});

export const leaveArena = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const arenaId = cleanArenaId(request.data?.arenaId);
  const voided = await takeOutOfArena(arenaId, request.auth.uid, request.auth.uid, false);
  return { voided };
});

// the owner removes someone. they can't rejoin with the invite link
export const removeMember = onCall(callable, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const arenaId = cleanArenaId(request.data?.arenaId);
  const target = request.data?.uid;
  if (typeof target !== "string" || !target || target.includes("/")) throw new HttpsError("invalid-argument", "Pick someone");
  const voided = await takeOutOfArena(arenaId, target, request.auth.uid, true);
  return { voided };
});

// ---------- @ mentions in chat ----------

// someone sent a chat message that @mentions people: each of them gets a bell notice that opens
// the arena's chat. only when a message is made (messages can't be edited, and deleting one does
// nothing). the rules already checked the list, this checks it again against the arena.
// the notice's id is the message's, so if this runs twice nobody gets it twice
export const notifyMentions = onDocumentCreated("arenas/{arenaId}/messages/{messageId}", async (event) => {
  const message = event.data?.data();
  if (!message || message.kind !== "text" || !Array.isArray(message.mentions) || message.mentions.length === 0) return;
  const { arenaId, messageId } = event.params;

  const [arenaSnap, senderSnap] = await Promise.all([db.doc(`arenas/${arenaId}`).get(), db.doc(`users/${message.uid}`).get()]);
  const arena = arenaSnap.data() as Arena | undefined;
  if (!arena) return;
  const sender = senderSnap.data() as User | undefined;
  const targets = validMentions(message.mentions, arena.memberIds, message.uid);

  const text = mentionText(sender?.displayName ?? "Someone", arena.name, message.text ?? "");
  const at = Date.now();
  await Promise.all(
    targets.map((uid) =>
      db
        .doc(`users/${uid}/notifications/mention_${messageId}`)
        .create({ type: "mention", text, callId: null, arenaId, at, read: false })
        .catch(() => {}) // already there: this ran before
    )
  );
});

// ---------- GIFs in chat ----------

// GIPHY's key lives in Secret Manager (firebase functions:secrets:set GIPHY_API_KEY),
// or in functions/.secret.local for the emulators. it never goes to the app
const giphyKey = defineSecret("GIPHY_API_KEY");

// GIPHY's free key only allows about 100 searches an hour, so the same search (and
// trending) is kept for 10 minutes. each server copy keeps its own, which is fine
const GIF_CACHE_MS = 10 * 60 * 1000;
const gifCache = new Map<string, { at: number; gifs: Gif[] }>();

// search GIPHY for the GIF picker. an empty search shows what's trending.
// GIFs are Plus only, and only for people in an arena, since that's the only place GIFs go
export const searchGifs = onCall({ ...callable, secrets: [giphyKey] }, async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in first");
  const search = typeof request.data?.search === "string" ? request.data.search.trim().toLowerCase() : "";
  const problem = validateGifSearch(search);
  if (problem) throw new HttpsError("invalid-argument", problem);

  const user = await db.doc(`users/${request.auth.uid}`).get();
  if (((user.data()?.arenaIds as string[] | undefined) ?? []).length === 0) {
    throw new HttpsError("failed-precondition", "Join an arena first");
  }
  if (user.data()?.plusOwned !== true) throw new HttpsError("permission-denied", "GIFs come with Plus");

  const cached = gifCache.get(search);
  if (cached && Date.now() - cached.at < GIF_CACHE_MS) return { gifs: cached.gifs };

  const key = giphyKey.value();
  if (!key) throw new HttpsError("failed-precondition", "GIFs aren't set up yet");
  // no "bundle" here: GIPHY's smaller bundles leave out the still frames we need
  const params = new URLSearchParams({ api_key: key, limit: String(GIF_RESULTS), rating: GIF_RATING });
  if (search) params.set("q", search);
  const res = await fetch(`https://api.giphy.com/v1/gifs/${search ? "search" : "trending"}?${params}`);
  if (!res.ok) {
    console.error("GIPHY said", res.status, await res.text().catch(() => ""));
    throw new HttpsError("unavailable", "Couldn't load GIFs right now");
  }
  const body = (await res.json()) as { data?: GiphyItem[] };
  const gifs = (body.data ?? []).map(gifFromGiphy).filter((g): g is Gif => g !== null);

  if (gifs.length > 0) gifCache.set(search, { at: Date.now(), gifs }); // an empty answer might be a hiccup, so ask again next time
  if (gifCache.size > 500) gifCache.clear(); // don't let it grow forever
  return { gifs };
});

// ---------- voiding calls nobody settled ----------

// finds open calls past their deadline and voids the ones that need it (returns how many),
// and decides disputes whose voting time is up
async function sweep(): Promise<number> {
  const due = await db
    .collection("predictions")
    .where("status", "==", "open")
    .where("deadline", "<", Date.now())
    .limit(200)
    .get();

  let voided = 0;
  for (const doc of due.docs) {
    // each call gets its own transaction, and we check again inside it
    const didVoid = await db.runTransaction(async (tx) => {
      const call = await loadCall(tx, doc.ref);
      if (!call) return false;
      const reason = sweepDecision(call.prediction, call.positions, Date.now());
      if (!reason) return false;
      voidCall(tx, doc.ref, call, reason);
      return true;
    });
    if (didVoid) voided++;
  }

  // disputes whose 24 hours of voting are up get decided with the votes they have
  const votesDue = await db
    .collection("predictions")
    .where("status", "==", "disputed")
    .where("disputedAt", "<", Date.now() - VOTE_WINDOW_MS)
    .limit(200)
    .get();
  for (const doc of votesDue.docs) {
    await db.runTransaction(async (tx) => {
      const call = await loadCall(tx, doc.ref);
      if (!call) return;
      const members = await arenaMembers(tx, call.prediction.arenaId);
      if (!voteIsOver(call.prediction, members, Date.now())) return;
      finishVote(tx, doc.ref, call, call.prediction.votes ?? {});
    });
  }
  return voided;
}

export const sweepCalls = onSchedule("every 15 minutes", async () => {
  await sweep();
});

// the emulator doesn't run scheduled functions, so this lets us run the sweep by hand.
// it only exists in the emulator, so it never gets deployed
export const runSweep =
  process.env.FUNCTIONS_EMULATOR === "true"
    ? onCall(callable, async () => ({ voided: await sweep() }))
    : undefined;
