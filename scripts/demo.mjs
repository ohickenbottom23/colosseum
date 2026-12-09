// builds the demo world for the presentation: Chad, his Pike brothers, and his high school
// friends (OG Spartans), with six weeks of history, open calls, a chat, and a dispute vote.
//
// WIPES the emulators first (every account, call, and message), then builds it all fresh.
// run it with the emulators on (npm run emulators in another terminal): npm run demo
//
// everything goes through the real Cloud Functions as each person (making calls, picking,
// settling, disputing), so Glory, ranks, records, and chat cards come out exactly like real play.
// then the times get moved back so the history is spread over the last six weeks.
// only the chat texts, reactions, and avatars are written straight to the database.
import { createRequire } from "module";

const PROJECT = "demo-colosseum";
process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
process.env.METADATA_SERVER_DETECTION ??= "none"; // no Google Cloud here, skip looking for it
const AUTH_HOST = "127.0.0.1:9099";
const FUNCTIONS = `http://127.0.0.1:5001/${PROJECT}/us-central1`;

// firebase-admin is already installed for the functions, so use that copy
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp, FieldValue } = require("firebase-admin/firestore");
initializeApp({ projectId: PROJECT });
const db = getFirestore();

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.now();
const ago = (days, hours = 0, mins = 0) => NOW - days * DAY - hours * HOUR - mins * MIN;
const fromNow = (days, hours = 0, mins = 0) => NOW + days * DAY + hours * HOUR + mins * MIN;
const TZ = "America/Chicago";

// 11:59pm tonight in Chad's timezone, like the "Tonight" preset. 8 hours out if that's too soon
function tonight() {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(NOW));
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: TZ, timeZoneName: "longOffset" }).formatToParts(new Date(NOW));
  const offset = zone.find((p) => p.type === "timeZoneName").value.replace("GMT", "");
  const at = Date.parse(`${day}T23:59:00${offset}`);
  return at - NOW > 3 * HOUR ? at : fromNow(0, 8);
}
const TONIGHT = tonight();

// ---------- the people ----------

// key -> name and cartoon look. Chad is free (no Plus gear)
const PEOPLE = {
  chad: { name: "Chad", look: ["light", "short", "#5A3A22", "sly", "grin", "#73000A", "#C9A227", ["headband"]] },
  squid: { name: "Squid Weasley", look: ["fair", "messy", "#E8C25A", "happy", "smile", "#F2A65A", "#5B8FC7", []] },
  aron: { name: "Aron", look: ["deep", "short", "#1B1410", "dot", "smile", "#3A4A5C", "#F2A65A", []] },
  ben: { name: "Ben", look: ["tan", "short", "#3B2618", "happy", "smirk", "#73000A", "#8C6A2E", []] },
  jake: { name: "Jake", look: ["fair", "curly", "#B5532A", "dot", "grin", "#F7F0E3", "#3D6B35", []] },
  tyler: { name: "Tyler", look: ["light", "buzz", "#3B2618", "sly", "smirk", "#2A0A0C", "#5B4A8B", ["beanie"]] },
  brody: { name: "Brody", look: ["brown", "curly", "#1B1410", "happy", "grin", "#3D6B35", "#5B8FC7", []] },
  mason: { name: "Mason", look: ["light", "messy", "#5A3A22", "dot", "smile", "#3A4A5C", "#3D6B35", ["headband"]] },
  tanner: { name: "Tanner", look: ["fair", "short", "#E8C25A", "sly", "grin", "#2A0A0C", "#F2A65A", ["beanie"]] },
  cole: { name: "Cole", look: ["tan", "long", "#3B2618", "happy", "smile", "#F7F0E3", "#5B4A8B", []] },
  dylan: { name: "Dylan", look: ["deep", "buzz", "#1B1410", "dot", "grin", "#F2A65A", "#3D6B35", []] },
  nate: { name: "Nate", look: ["light", "curly", "#5A3A22", "sly", "smile", "#73000A", "#5B8FC7", []] },
  brett: { name: "Brett", look: ["brown", "short", "#1B1410", "happy", "smirk", "#3A4A5C", "#8C6A2E", []] },
};

const PIKE = ["chad", "squid", "aron", "ben", "jake", "tyler", "brody", "mason"];
const SPARTANS = ["chad", "tanner", "cole", "dylan", "nate", "brett"];

// filled in as we go: key -> { uid, token }
const who = {};
const arenas = {}; // "pike" / "spartans" -> { id, inviteCode }
const joinedAt = {}; // when each person "signed up", backdated

// ---------- talking to the emulators ----------

async function wipe() {
  const fs = await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  const auth = await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  if (!fs.ok || !auth.ok) throw new Error("Couldn't wipe the emulators. Are they running? (npm run emulators)");
}

// a fake Google sign-in. the same sub every time, so they show up in the emulator's account picker
async function signIn(key) {
  const name = PEOPLE[key].name;
  const idToken = JSON.stringify({ sub: `demo-${key}`, email: `${key}@example.com`, name, email_verified: true });
  const res = await fetch(`http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ postBody: `id_token=${idToken}&providerId=google.com`, requestUri: "http://localhost", returnSecureToken: true }),
  });
  const body = await res.json();
  if (!body.idToken) throw new Error(`Couldn't sign in ${name}: ${JSON.stringify(body)}`);
  return { uid: body.localId, token: body.idToken };
}

// call a Cloud Function as someone, like the app does
async function call(name, key, data) {
  const res = await fetch(`${FUNCTIONS}/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${who[key].token}` },
    body: JSON.stringify({ data }),
  });
  const body = await res.json();
  if (body.error) throw new Error(`${name} as ${key}: ${body.error.message}`);
  return body.result;
}

// make sure someone has enough tokens for the picks we script (the real game would have given
// them daily tokens over six weeks)
async function topUp(key, atLeast) {
  const ref = db.doc(`users/${who[key].uid}`);
  const tokens = (await ref.get()).data().tokens;
  if (tokens < atLeast) await ref.update({ tokens: atLeast });
}

function lookOf(key) {
  const [skin, hair, hairColor, eyes, mouth, shirt, bg, items] = PEOPLE[key].look;
  return { skin, hair, hairColor, eyes, mouth, shirt, bg, items };
}

// ---------- moving times back ----------

// everything the functions just wrote "now" (Glory chart points and bell notices) gets moved to `at`
async function backdateSince(since, at) {
  const glory = await db.collectionGroup("glory").where("at", ">=", since).get();
  const bell = await db.collectionGroup("notifications").where("at", ">=", since).get();
  const batch = db.batch();
  glory.docs.forEach((d) => batch.update(d.ref, { at }));
  bell.docs.forEach((d) => batch.update(d.ref, { at, read: at < ago(1) }));
  await batch.commit();
}

// the chat cards the functions posted for one call
async function backdateCards(arenaKey, callId, times) {
  const cards = await db.collection(`arenas/${arenas[arenaKey].id}/messages`).where("callId", "==", callId).get();
  const batch = db.batch();
  for (const d of cards.docs) {
    const at = times[d.data().kind];
    if (at) batch.update(d.ref, { createdAt: Timestamp.fromMillis(at) });
  }
  await batch.commit();
}

// the call's own times, and when each person picked (in the order they picked)
async function backdateCall(id, fields, posted, pickKeys) {
  await db.doc(`predictions/${id}`).update(fields);
  const batch = db.batch();
  pickKeys.forEach((key, i) => {
    batch.update(db.doc(`predictions/${id}/positions/${who[key].uid}`), { createdAt: posted + i * 9 * MIN });
  });
  await batch.commit();
}

// ---------- making calls ----------

// post a call and have everyone pick. picks[0] is the creator's own pick.
// c: { arena, text, about, label, kind, number, options, picks: [[key, side, stake], ...] }
async function post(c) {
  const [creator, side, stake] = c.picks[0];
  for (const [key, , s] of c.picks) await topUp(key, s + 20);
  const data = {
    text: c.text,
    subjectId: c.about ? who[c.about].uid : null,
    subjectLabel: c.label ?? null,
    arenaId: arenas[c.arena].id,
    deadline: fromNow(30), // moved to the real time afterward
    closes: "before",
    side,
    stake,
  };
  if (c.kind) data.kind = c.kind;
  if (c.number) data.number = c.number;
  if (c.options) data.options = c.options.map((o) => (PEOPLE[o] ? { uid: who[o].uid, text: null } : { uid: null, text: o }));
  const { id } = await call("createCall", creator, data);
  for (const [key, s, n] of c.picks.slice(1)) await call("takeSide", key, { predictionId: id, side: s, stake: n });
  return id;
}

// a call from the past: posted `daysAgo`, settled a day later as `outcome`
async function settled(c, daysAgo, outcome) {
  const since = Date.now() - 2000;
  const id = await post(c);
  await call("resolveCall", c.picks[0][0], { predictionId: id, outcome });

  const posted = ago(daysAgo, 2);
  const settleAt = posted + DAY - 3 * HOUR;
  await backdateCall(
    id,
    { createdAt: posted, closesAt: posted + 12 * HOUR, deadline: settleAt, resolvedAt: settleAt, settledEarly: FieldValue.delete() },
    posted,
    c.picks.map((p) => p[0])
  );
  await backdateCards(c.arena, id, { call: posted, settled: settleAt });
  await backdateSince(since, settleAt);
  await db.doc(`arenas/${arenas[c.arena].id}`).update({ lastCallAt: posted });
  // everyone's already seen the result screen for these
  for (const [key] of c.picks) await db.doc(`users/${who[key].uid}/seen/${id}`).set({ seenAt: settleAt + HOUR });
  return { id, posted, settleAt };
}

// a call that's still going: posted at `posted`, picks close at `closesAt`, settles at `deadline`
async function open(c, posted, closesAt, deadline) {
  const id = await post(c);
  await backdateCall(id, { createdAt: posted, closesAt, deadline }, posted, c.picks.map((p) => p[0]));
  await backdateCards(c.arena, id, { call: posted });
  // the app opens the arena with the newest call, so keep this honest (Pike's is newest)
  const arenaRef = db.doc(`arenas/${arenas[c.arena].id}`);
  const last = (await arenaRef.get()).data().lastCallAt;
  await arenaRef.update({ lastCallAt: last > NOW ? posted : Math.max(last, posted) });
  return id;
}

// ---------- chat ----------

async function say(arenaKey, key, text, at, reactions = []) {
  const ref = await db.collection(`arenas/${arenas[arenaKey].id}/messages`).add({ kind: "text", uid: who[key].uid, text, createdAt: Timestamp.fromMillis(at) });
  await react(`arenas/${arenas[arenaKey].id}/messages/${ref.id}`, reactions);
}

// reactions: [[key, type], ...] on a call or message path
async function react(path, reactions) {
  for (const [key, type] of reactions) {
    const uid = who[key].uid;
    await db.doc(`${path}/reactions/${uid}_${type}`).set({ uid, type });
  }
}

// react to a chat card (the call posted / settled card) for a call
async function reactToCard(arenaKey, callId, kind, reactions) {
  const cards = await db.collection(`arenas/${arenas[arenaKey].id}/messages`).where("callId", "==", callId).where("kind", "==", kind).get();
  for (const d of cards.docs) await react(d.ref.path, reactions);
}

// ---------- the world ----------

async function main() {
  console.log("Wiping the emulators...");
  await wipe();

  console.log("Making everyone...");
  for (const key of Object.keys(PEOPLE)) {
    who[key] = await signIn(key);
    await call("ensureUser", key, { timeZone: TZ });
    const joined = ago(55 - Object.keys(who).length);
    const look = lookOf(key);
    await db.doc(`users/${who[key].uid}`).update({ avatar: look, createdAt: joined, timeZoneChangedAt: joined });
    await db.doc(`profiles/${who[key].uid}`).update({ avatar: look });
    joinedAt[key] = joined;
  }

  console.log("Making the arenas...");
  arenas.pike = await call("createArena", "chad", { name: "Pike" });
  for (const key of PIKE.slice(1)) await call("joinArena", key, { code: arenas.pike.inviteCode });
  arenas.spartans = await call("createArena", "chad", { name: "OG Spartans" });
  for (const key of SPARTANS.slice(1)) await call("joinArena", key, { code: arenas.spartans.inviteCode });
  // Glory is per arena: everyone's stats there, and the first point on their chart there, start when they joined
  for (const [arena, keys] of [["pike", PIKE], ["spartans", SPARTANS]]) {
    for (const key of keys) {
      const member = db.doc(`arenas/${arenas[arena].id}/members/${who[key].uid}`);
      await member.update({ joinedAt: joinedAt[key] });
      await member.collection("glory").doc("start").update({ at: joinedAt[key] });
    }
  }
  await db.doc(`arenas/${arenas.pike.id}`).update({ createdAt: ago(50) });
  await db.doc(`arenas/${arenas.spartans.id}`).update({ createdAt: ago(48) });

  // ----- six weeks of settled calls, oldest first (both arenas mixed, so streaks and the chart are in order) -----
  console.log("Playing six weeks of calls...");
  const h = {};
  h.alarm8am = await settled({ arena: "pike", text: "Squid wakes up for his 8am", about: "squid",
    picks: [["jake", "no", 15], ["chad", "no", 12], ["squid", "yes", 10], ["ben", "yes", 15], ["aron", "no", 10]] }, 40, "no");
  h.burrito = await settled({ arena: "pike", text: "Ben finishes the whole Chipotle burrito challenge", about: "ben",
    picks: [["aron", "yes", 20], ["chad", "no", 15], ["ben", "yes", 15], ["tyler", "no", 10]] }, 37, "yes");
  h.carded = await settled({ arena: "spartans", text: "Cole gets carded at the bar this weekend", about: "cole",
    picks: [["tanner", "yes", 15], ["chad", "yes", 12], ["cole", "no", 15], ["dylan", "no", 10], ["nate", "no", 10]] }, 35, "yes");
  h.ticket = await settled({ arena: "pike", text: "Jake gets a parking ticket this week", about: "jake",
    picks: [["chad", "yes", 12], ["jake", "no", 15], ["brody", "no", 20], ["mason", "yes", 10]] }, 34, "yes");
  h.ex = await settled({ arena: "pike", text: "Tyler texts his ex before Saturday", about: "tyler",
    picks: [["squid", "yes", 15], ["chad", "yes", 12], ["tyler", "no", 10], ["aron", "no", 15], ["ben", "no", 10]] }, 30, "yes");
  h.fiveK = await settled({ arena: "spartans", text: "Nate runs a 5K under 25 minutes", about: "nate",
    picks: [["dylan", "no", 15], ["chad", "yes", 12], ["nate", "yes", 15], ["brett", "no", 15]] }, 28, "yes");
  h.chapter = await settled({ arena: "pike", text: "Mason shows up to chapter on time", about: "mason",
    picks: [["brody", "no", 10], ["chad", "yes", 9], ["mason", "yes", 20], ["jake", "no", 15]] }, 27, "no");
  h.oneVone = await settled({ arena: "pike", text: "Chad beats Aron 1v1 at the Rec", about: "chad",
    picks: [["ben", "yes", 15], ["chad", "yes", 15], ["aron", "no", 30], ["squid", "no", 15], ["jake", "no", 10]] }, 23, "yes");
  h.fantasy = await settled({ arena: "spartans", text: "Brett's fantasy team makes the playoffs", about: "brett",
    picks: [["chad", "no", 12], ["brett", "yes", 20], ["tanner", "yes", 10], ["cole", "no", 10]] }, 21, "no");
  h.lab = await settled({ arena: "pike", text: "Jake finishes his lab report before the deadline", about: "jake",
    picks: [["chad", "no", 15], ["jake", "yes", 20], ["ben", "no", 10]] }, 20, "yes");
  h.fifa = await settled({ arena: "pike", text: "Aron beats Ben at FIFA tonight", about: "aron",
    picks: [["jake", "no", 15], ["chad", "no", 12], ["ben", "no", 10], ["aron", "yes", 20], ["tyler", "yes", 10]] }, 16, "no");
  h.krillion = await settled({ arena: "spartans", text: "Dylan beats his Krillion score from yesterday", about: "dylan",
    picks: [["cole", "no", 10], ["chad", "yes", 9], ["dylan", "no", 10], ["tanner", "no", 10]] }, 14, "no");
  h.orgo = await settled({ arena: "pike", text: "Brody gets over a 90 on the orgo exam", about: "brody",
    picks: [["mason", "no", 15], ["chad", "no", 12], ["brody", "yes", 25], ["squid", "yes", 10]] }, 12, "no");
  h.flagWin = await settled({ arena: "pike", text: "Pike wins the intramural flag football game", label: "Pike flag football",
    picks: [["squid", "yes", 20], ["chad", "yes", 15], ["aron", "yes", 15], ["jake", "no", 10], ["ben", "yes", 10]] }, 8, "yes");
  h.lift = await settled({ arena: "spartans", text: "Tanner actually goes to the 6am lift", about: "tanner",
    picks: [["nate", "no", 15], ["chad", "no", 15], ["tanner", "yes", 20], ["brett", "yes", 10], ["cole", "no", 10]] }, 6, "no");
  h.alarm = await settled({ arena: "pike", text: "Squid sleeps through his alarm again", about: "squid",
    picks: [["chad", "yes", 15], ["squid", "no", 20], ["aron", "no", 15], ["mason", "no", 10]] }, 5, "yes");

  // settled yesterday, and Ben says it's wrong: the arena's voting on it now (Chad hasn't voted)
  console.log("Starting a dispute...");
  const gymSince = Date.now() - 2000;
  const gymPicks = [["aron", "no", 20], ["ben", "yes", 15], ["chad", "no", 12], ["squid", "yes", 10], ["jake", "no", 10]];
  const gym = await post({ arena: "pike", text: "Ben makes it to the gym every day this week", about: "ben", picks: gymPicks });
  await call("resolveCall", "aron", { predictionId: gym, outcome: "no" });
  await call("disputeCall", "ben", { predictionId: gym, side: "yes" });
  await call("voteOnDispute", "squid", { predictionId: gym, side: "yes" });
  await call("voteOnDispute", "jake", { predictionId: gym, side: "no" });
  const gymPosted = ago(7);
  const gymSettled = ago(0, 20);
  const gymDisputed = ago(0, 14);
  await backdateCall(gym, { createdAt: gymPosted, closesAt: gymPosted + 3 * DAY, deadline: gymSettled, resolvedAt: gymSettled, disputedAt: gymDisputed, settledEarly: FieldValue.delete() }, gymPosted, gymPicks.map((p) => p[0]));
  await backdateCards("pike", gym, { call: gymPosted, settled: gymSettled, dispute: gymDisputed });
  await backdateSince(gymSince, gymSettled);
  for (const [key] of gymPicks) await db.doc(`users/${who[key].uid}/seen/${gym}`).set({ seenAt: gymSettled + HOUR });

  // ----- what's going on right now -----
  console.log("Posting open calls...");
  // Chad's own call, past its deadline: the "Settle it" card on Home
  const bench = await open({ arena: "pike", text: "Mason hits a new bench PR at the Rec", about: "mason",
    picks: [["chad", "yes", 20], ["mason", "yes", 15], ["brody", "no", 15], ["jake", "no", 10]] }, ago(3), ago(1, 12), ago(0, 3));

  // Chad's call from the paper, waiting on results
  const nuggets = await open({ arena: "pike", text: "Squid can't eat 60 Chick-fil-A nuggets in one sitting", about: "squid",
    picks: [["chad", "yes", 25], ["squid", "no", 30], ["aron", "yes", 15], ["ben", "no", 10], ["jake", "yes", 10], ["brody", "no", 15]] },
    ago(1, 4), fromNow(0, 20), fromNow(2, 4));

  // Chad picked this one, picks already closed
  const gym9 = await open({ arena: "pike", text: "Squid hits the gym before 9am", about: "squid",
    picks: [["mason", "no", 15], ["chad", "yes", 15], ["squid", "yes", 20], ["tyler", "no", 10]] }, ago(0, 7), ago(0, 2), fromNow(0, 18));

  // open calls Chad hasn't picked yet
  const squidTonight = await open({ arena: "pike", text: "Will Squid Weasley go home with a girl tonight?", about: "squid",
    picks: [["ben", "yes", 15], ["jake", "no", 20], ["aron", "yes", 10], ["squid", "yes", 25], ["tyler", "no", 10], ["brody", "no", 15]] },
    ago(0, 2), ago(0, 2) + (TONIGHT - ago(0, 2)) / 2, TONIGHT);
  const eightAms = await open({ arena: "pike", text: "Squid makes it to every 8am this week", about: "squid",
    picks: [["aron", "no", 25], ["jake", "yes", 10], ["ben", "yes", 10]] }, ago(1), fromNow(0, 20), fromNow(4));
  const leaves = await open({ arena: "pike", text: "Who leaves the party first on Friday?", kind: "multi", options: ["squid", "ben", "jake"],
    picks: [["aron", "a", 15], ["tyler", "a", 10], ["mason", "a", 15], ["brody", "b", 15], ["ben", "c", 10]] }, ago(0, 5), fromNow(2), fromNow(3));
  const flags = await open({ arena: "pike", text: "Flags Squid pulls in Thursday's flag football game", about: "squid", kind: "overUnder", number: 4.5,
    picks: [["jake", "yes", 15], ["squid", "yes", 20], ["mason", "no", 10]] }, ago(0, 8), fromNow(1, 6), fromNow(2, 4));

  // about Chad: the "Called out" card
  const pong = await open({ arena: "pike", text: "Will Chad jump on the pong table WWE style?", about: "chad",
    picks: [["squid", "no", 20], ["jake", "no", 15], ["ben", "no", 10], ["aron", "no", 10], ["tyler", "yes", 10]] }, ago(0, 3), ago(0, 3) + (TONIGHT - ago(0, 3)) / 2, TONIGHT);

  // OG Spartans
  const krillionToday = await open({ arena: "spartans", text: "Who scores higher in today's Krillion?", kind: "multi", options: ["chad", "cole", "dylan"],
    picks: [["tanner", "b", 10], ["nate", "a", 15], ["brett", "c", 10], ["cole", "b", 15]] }, ago(0, 4), fromNow(0, 4), fromNow(0, 10));
  const textBack = await open({ arena: "spartans", text: "Nate texts back within an hour", about: "nate",
    picks: [["dylan", "no", 15], ["chad", "yes", 15], ["nate", "yes", 10], ["tanner", "no", 10]] }, ago(1, 8), ago(0, 6), fromNow(0, 5));

  console.log("Filling in the chats and reactions...");
  // reactions on calls
  await react(`predictions/${squidTonight}`, [["jake", "laugh"], ["tyler", "laugh"], ["brody", "skull"], ["mason", "noshot"], ["aron", "fire"]]);
  await react(`predictions/${pong}`, [["squid", "eyes"], ["jake", "laugh"], ["ben", "lockit"], ["mason", "fire"]]);
  await react(`predictions/${nuggets}`, [["squid", "cap"], ["aron", "laugh"], ["ben", "skull"]]);
  await react(`predictions/${eightAms}`, [["aron", "noshot"], ["mason", "laugh"]]);
  await react(`predictions/${leaves}`, [["squid", "sob"], ["jake", "laugh"]]);
  await react(`predictions/${flags}`, [["squid", "lockit"], ["brody", "fire"]]);
  await react(`predictions/${krillionToday}`, [["cole", "fire"], ["nate", "eyes"]]);
  await reactToCard("pike", h.oneVone.id, "settled", [["ben", "fire"], ["tyler", "skull"], ["squid", "sob"]]);
  await reactToCard("pike", h.alarm.id, "settled", [["aron", "laugh"], ["jake", "skull"]]);
  await reactToCard("pike", squidTonight, "call", [["jake", "laugh"], ["brody", "skull"]]);
  await reactToCard("pike", pong, "call", [["mason", "fire"], ["ben", "lockit"]]);

  // Pike chat, a few older moments then today
  await say("pike", "aron", "rematch next week. no excuses", h.oneVone.settleAt + 20 * MIN, [["chad", "laugh"], ["ben", "eyes"]]);
  await say("pike", "chad", "bring your A game this time", h.oneVone.settleAt + 26 * MIN, [["squid", "fire"], ["tyler", "skull"]]);
  await say("pike", "jake", "who parks in the loading zone for 10 minutes and gets a ticket. me apparently", h.ticket.settleAt + 30 * MIN, [["chad", "laugh"], ["mason", "laugh"]]);
  await say("pike", "squid", "my alarm was on silent that doesn't count", h.alarm.settleAt + 15 * MIN, [["chad", "cap"], ["aron", "laugh"]]);
  await say("pike", "chad", "the receipts are right there bro", h.alarm.settleAt + 18 * MIN, [["jake", "fire"], ["mason", "skull"]]);
  await say("pike", "ben", "i went every day. vote yes", gymDisputed + 5 * MIN, [["aron", "cap"]]);
  await say("pike", "aron", "you went to the dining hall every day", gymDisputed + 9 * MIN, [["chad", "laugh"], ["jake", "skull"], ["tyler", "laugh"]]);
  await say("pike", "mason", "new PR incoming. chad settle it already", ago(0, 2, 40), [["brody", "eyes"]]);
  await say("pike", "ben", "had to do it to him", ago(0, 1, 55), [["jake", "laugh"]]);
  await say("pike", "jake", "squid is NOT pulling tonight 💀", ago(0, 1, 50), [["tyler", "skull"], ["brody", "laugh"]]);
  await say("pike", "squid", "y'all are gonna owe me so many tokens", ago(0, 1, 45), [["aron", "noshot"]]);
  await say("pike", "tyler", "who's driving tonight", ago(0, 1, 10));
  await say("pike", "mason", "not me", ago(0, 1, 8), [["tyler", "sob"]]);
  await say("pike", "squid", "chad you know what you gotta do tonight", ago(0, 0, 50), [["jake", "fire"], ["ben", "eyes"]]);
  await say("pike", "brody", "he's not doing it", ago(0, 0, 45));

  // OG Spartans chat
  await say("spartans", "tanner", "5am lift? who said that", h.lift.settleAt + 40 * MIN, [["chad", "laugh"], ["cole", "skull"]]);
  await say("spartans", "cole", "bro you're right like half the time", ago(0, 5, 30), [["tanner", "laugh"]]);
  await say("spartans", "chad", "check my record", ago(0, 5, 25), [["nate", "fire"], ["dylan", "eyes"]]);
  await say("spartans", "dylan", "krillion today was brutal", ago(0, 3, 50), [["cole", "sob"]]);
  await say("spartans", "nate", "i got 6 of 7 don't talk to me", ago(0, 3, 40), [["brett", "eyes"]]);

  // ----- Chad's last touches -----
  console.log("Finishing up...");
  const yesterday = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(NOW - DAY));
  // Today's tokens are waiting on Home (Collect +50), and the ad for tokens is there too
  await db.doc(`users/${who.chad.uid}`).update({ tokens: 135, lastGrantDate: yesterday, lastAdDate: FieldValue.delete() });
  // everyone else: a believable balance
  for (const key of Object.keys(PEOPLE).filter((k) => k !== "chad")) {
    await db.doc(`users/${who[key].uid}`).update({ tokens: 60 + ((key.length * 37) % 110), lastGrantDate: yesterday });
  }
  // Chad last opened each chat a little while ago, so a few are unread
  await db.doc(`users/${who.chad.uid}/chatReads/${arenas.pike.id}`).set({ readAt: Timestamp.fromMillis(ago(0, 1, 30)) });
  await db.doc(`users/${who.chad.uid}/chatReads/${arenas.spartans.id}`).set({ readAt: Timestamp.fromMillis(ago(0, 4)) });

  // Glory and rank are per arena, so this shows Pike's
  const inPike = async (key) => (await db.doc(`arenas/${arenas.pike.id}/members/${who[key].uid}`).get()).data();
  const chad = await inPike("chad");
  const chadTokens = (await db.doc(`users/${who.chad.uid}`).get()).data().tokens;
  console.log("");
  console.log(`Done. Chad in Pike: ${chad.glory} Glory, rank ${chad.rankTier}, ${chad.wins} of ${chad.calls} right, streak ${chad.streak}, ${chadTokens} tokens`);
  for (const key of PIKE.slice(1)) {
    const u = await inPike(key);
    console.log(`  ${PEOPLE[key].name}: ${u.glory} Glory, ${u.wins} of ${u.calls}`);
  }
  console.log("");
  console.log('Sign in as "Chad" (chad@example.com) from the emulator\'s Google picker.');
  console.log("Times are relative to now, so run this again right before recording.");
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err.message ?? err);
    process.exit(1);
  });
