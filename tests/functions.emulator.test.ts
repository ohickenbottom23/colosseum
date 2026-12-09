// calls the real Cloud Functions on the emulators, the same way the app does:
// arenas (make, join, invite previews), picking a side (members only, not after halfway),
// and ranks moving when a call is settled.
// needs the auth, firestore, and functions emulators, so run it with: npm run test:functions
import { describe, it, expect } from "vitest";

const PROJECT = "demo-colosseum";
// emulators:exec sets these hosts. the functions port can be moved with FUNCTIONS_EMULATOR_PORT
const AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099"}/identitytoolkit.googleapis.com/v1`;
const FUNCTIONS = `http://127.0.0.1:${process.env.FUNCTIONS_EMULATOR_PORT ?? 5001}/${PROJECT}/us-central1`;
const FIRESTORE = `http://${process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080"}/v1/projects/${PROJECT}/databases/(default)/documents`;
const DAY = 24 * 60 * 60 * 1000;

// "owner" is the emulator's admin token, it skips the security rules.
// we only use it to set things up and look at the results, never to pick a side
const ADMIN = { Authorization: "Bearer owner", "Content-Type": "application/json" };

// a fake Google sign-in on the auth emulator. a random id so every run gets fresh players
async function signIn(name: string) {
  const sub = `test-${name}-${Math.random().toString(36).slice(2)}`;
  const idToken = JSON.stringify({ sub, email: `${sub}@example.com`, name });
  const res = await fetch(`${AUTH}/accounts:signInWithIdp?key=demo-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      postBody: `id_token=${idToken}&providerId=google.com`,
      requestUri: "http://localhost",
      returnSecureToken: true,
    }),
  });
  const body = await res.json();
  return { token: body.idToken as string, uid: body.localId as string };
}

// call a Cloud Function like the app does. returns the result, or the error message.
// no token means calling it signed out
async function callFunction(name: string, token: string | null, data: object) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${FUNCTIONS}/${name}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ data }),
  });
  const body = await res.json();
  return body.error ? { error: body.error.message as string } : { result: body.result };
}

async function readDoc(path: string) {
  const res = await fetch(`${FIRESTORE}/${path}`, { headers: ADMIN });
  return res.status === 404 ? null : res.json();
}

// pretend the call was posted earlier, so we can be past halfway without waiting
async function setCreatedAt(callId: string, createdAt: number) {
  await fetch(`${FIRESTORE}/predictions/${callId}?updateMask.fieldPaths=createdAt`, {
    method: "PATCH",
    headers: ADMIN,
    body: JSON.stringify({ fields: { createdAt: { integerValue: String(createdAt) } } }),
  });
}

async function tokensOf(uid: string) {
  const user = await readDoc(`users/${uid}`);
  return Number(user.fields.tokens.integerValue);
}

// a new signed-in player with their record set up
async function newPlayer(name: string) {
  const player = await signIn(name);
  await callFunction("ensureUser", player.token, { timeZone: "America/Chicago" });
  return player;
}

// make a call look like one from before close times were a choice (those close halfway)
async function makeOldStyle(callId: string) {
  await fetch(`${FIRESTORE}/predictions/${callId}?updateMask.fieldPaths=closesAt`, {
    method: "PATCH",
    headers: ADMIN,
    body: JSON.stringify({ fields: {} }),
  });
}

// maya makes an arena, jake joins it, and maya posts a call in it with a deadline tomorrow
async function setUp() {
  const maya = await newPlayer("Maya");
  const jake = await newPlayer("Jake");
  const made = await callFunction("createArena", maya.token, { name: "Third Floor" });
  const arenaId = made.result.id as string;
  const inviteCode = made.result.inviteCode as string;
  await callFunction("joinArena", jake.token, { code: inviteCode });
  const call = await callFunction("createCall", maya.token, {
    arenaId,
    text: "It snows this weekend",
    subjectLabel: "the weather",
    deadline: Date.now() + DAY,
    side: "yes",
    stake: 10,
  });
  return { maya, jake, arenaId, inviteCode, callId: call.result.id as string };
}

async function arenaIdsOf(uid: string): Promise<string[]> {
  const user = await readDoc(`users/${uid}`);
  return (user.fields.arenaIds.arrayValue.values ?? []).map((v: { stringValue: string }) => v.stringValue);
}

async function membersOf(arenaId: string): Promise<string[]> {
  const arena = await readDoc(`arenas/${arenaId}`);
  return (arena.fields.memberIds.arrayValue.values ?? []).map((v: { stringValue: string }) => v.stringValue);
}

describe("arenas", { timeout: 30000 }, () => {
  it("making one puts you in it", async () => {
    const maya = await newPlayer("Maya");
    const made = await callFunction("createArena", maya.token, { name: "  Third Floor  " });
    const arenaId = made.result.id;
    expect(await membersOf(arenaId)).toEqual([maya.uid]);
    expect(await arenaIdsOf(maya.uid)).toEqual([arenaId]);
    expect((await readDoc(`arenas/${arenaId}`)).fields.name.stringValue).toBe("Third Floor");
  });

  it("needs a name", async () => {
    const maya = await newPlayer("Maya");
    expect(await callFunction("createArena", maya.token, { name: " " })).toEqual({ error: "Give your arena a name" });
    expect(await callFunction("createArena", null, { name: "Sneaky" })).toEqual({ error: "Sign in first" });
  });

  it("joining with the invite code puts you on both lists, and joining twice does nothing", async () => {
    const { jake, arenaId, inviteCode, maya } = await setUp();
    expect(await membersOf(arenaId)).toEqual([maya.uid, jake.uid]);
    expect(await arenaIdsOf(jake.uid)).toEqual([arenaId]);

    await callFunction("joinArena", jake.token, { code: inviteCode });
    expect(await membersOf(arenaId)).toEqual([maya.uid, jake.uid]);
    expect(await arenaIdsOf(jake.uid)).toEqual([arenaId]);
  });

  it("a made up or junk invite code doesn't work", async () => {
    const sam = await newPlayer("Sam");
    expect(await callFunction("joinArena", sam.token, { code: "nope-not-real" })).toEqual({ error: "That invite link doesn't work" });
    expect(await callFunction("joinArena", sam.token, { code: "../users/x" })).toEqual({ error: "That invite link doesn't work" });
    expect(await arenaIdsOf(sam.uid)).toEqual([]);
  });
});

describe("arena invite previews (seen before joining, even signed out)", { timeout: 30000 }, () => {
  it("shows the arena with the right code", async () => {
    const { inviteCode } = await setUp();
    expect((await callFunction("previewInvite", null, { code: inviteCode })).result).toEqual({
      arena: { name: "Third Floor", memberCount: 2 },
    });
  });

  it("a made up code shows nothing, and it never sends a call", async () => {
    const { callId, inviteCode } = await setUp();
    expect(await callFunction("previewInvite", null, { code: "wrong-code", callId })).toEqual({ error: "That invite link doesn't work" });
    // asking for a call with a real code still only gets the arena (calls come from their public preview)
    expect(JSON.stringify((await callFunction("previewInvite", null, { code: inviteCode, callId })).result)).not.toContain("snows");
  });
});

// the Cloud Functions update previews a moment after the call changes, so check until it's there
async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 50; i++) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((r) => setTimeout(r, 200));
  }
  return read();
}

const previewOf = (callId: string) => readDoc(`previews/${callId}`);
const fieldNames = (preview: { fields: Record<string, unknown> }) => Object.keys(preview.fields).sort();
const facesOn = (preview: { fields: Record<string, { mapValue: { fields: { faces: { arrayValue: { values?: { mapValue: { fields: { name: { stringValue: string } } } }[] } } } } }> }, side: "yes" | "no") =>
  (preview.fields[side].mapValue.fields.faces.arrayValue.values ?? []).map((v) => v.mapValue.fields.name.stringValue);

describe("public previews of shared calls", { timeout: 60000 }, () => {
  it("an open call gets one with only what the shared-link screen shows, kept up to date", async () => {
    const { callId, jake } = await setUp(); // maya backs YES with 10
    await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 5 });
    const preview = await waitFor(() => previewOf(callId), (p) => !!p && facesOn(p, "no").length === 1);

    expect(fieldNames(preview)).toEqual(["arenaName", "closesAt", "deadline", "no", "reactions", "subject", "subjectLabel", "text", "yes"]);
    expect(preview.fields.arenaName.stringValue).toBe("Third Floor");
    expect(preview.fields.text.stringValue).toBe("It snows this weekend");
    expect(facesOn(preview, "yes")).toEqual(["Maya"]);
    expect(facesOn(preview, "no")).toEqual(["Jake"]);
    // 15 in the pot: 10 on YES is 1.5x, 5 on NO is 3x
    expect(Number(preview.fields.yes.mapValue.fields.multiplier.doubleValue)).toBe(1.5);
    expect(Number(preview.fields.no.mapValue.fields.multiplier.integerValue ?? preview.fields.no.mapValue.fields.multiplier.doubleValue)).toBe(3);
    expect(JSON.stringify(preview)).not.toContain("stake");
  });

  it("counts reactions without saying who or which", async () => {
    const { callId, jake, maya } = await setUp();
    const write = (path: string, fields: object) =>
      fetch(`${FIRESTORE}/${path}`, { method: "PATCH", headers: ADMIN, body: JSON.stringify({ fields }) });
    await write(`predictions/${callId}/reactions/${jake.uid}_fire`, { uid: { stringValue: jake.uid }, type: { stringValue: "fire" } });
    await write(`predictions/${callId}/reactions/${maya.uid}_cap`, { uid: { stringValue: maya.uid }, type: { stringValue: "cap" } });

    const preview = await waitFor(() => previewOf(callId), (p) => !!p && p.fields.reactions.integerValue === "2");
    expect(preview.fields.reactions.integerValue).toBe("2");
    expect(JSON.stringify(preview)).not.toContain(jake.uid + "_");
  });

  it("goes away once the call is settled", async () => {
    const ctx = await setUp();
    const callId = await playOne(ctx, 5, "yes");
    expect(await waitFor(() => previewOf(callId), (p) => p === null)).toBeNull();
  });

  it("goes away when the person it's about takes it down", async () => {
    const { arenaId, maya, jake } = await setUp();
    const made = await callFunction("createCall", maya.token, {
      arenaId,
      text: "Jake oversleeps",
      subjectId: jake.uid,
      deadline: Date.now() + DAY,
      side: "yes",
      stake: 5,
    });
    const callId = made.result.id as string;
    await waitFor(() => previewOf(callId), (p) => !!p);
    await callFunction("deleteCall", jake.token, { predictionId: callId });
    expect(await waitFor(() => previewOf(callId), (p) => p === null)).toBeNull();
  });
});

describe("making a call", { timeout: 30000 }, () => {
  it("only in an arena you're in, about someone who's in it", async () => {
    const { arenaId, maya } = await setUp();
    const sam = await newPlayer("Sam");
    const base = { text: "Test", deadline: Date.now() + DAY, side: "yes", stake: 5 };

    expect(await callFunction("createCall", sam.token, { ...base, arenaId, subjectLabel: "x" })).toEqual({ error: "You're not in this arena" });
    expect(await callFunction("createCall", maya.token, { ...base, arenaId, subjectId: sam.uid })).toEqual({
      error: "That person isn't in this arena",
    });
    expect(await callFunction("createCall", maya.token, { ...base, subjectLabel: "x" })).toEqual({ error: "Pick an arena" });
    expect(await tokensOf(sam.uid)).toBe(50);
  });

  it("marks the arena with when its newest call was posted", async () => {
    const before = Date.now();
    const { arenaId } = await setUp();
    const arena = await readDoc(`arenas/${arenaId}`);
    expect(Number(arena.fields.lastCallAt.integerValue)).toBeGreaterThanOrEqual(before);
  });
});

describe("picking a side through takeSide", { timeout: 30000 }, () => {
  it("works before the halfway point (so the next tests fail for the right reason)", async () => {
    const { jake, callId } = await setUp();
    const res = await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 10 });
    expect(res).toEqual({ result: { ok: true } });
    expect(await tokensOf(jake.uid)).toBe(40);
  });

  it("is turned down for someone who isn't in the arena", async () => {
    const { callId } = await setUp();
    const sam = await newPlayer("Sam");
    const res = await callFunction("takeSide", sam.token, { predictionId: callId, side: "no", stake: 10 });
    expect(res).toEqual({ error: "You're not in this arena" });
    expect(await readDoc(`predictions/${callId}/positions/${sam.uid}`)).toBeNull();
    expect(await tokensOf(sam.uid)).toBe(50);
  });

  it("is turned down after the halfway point, and nothing changes", async () => {
    const { jake, callId } = await setUp();
    await makeOldStyle(callId);
    // posted 2 days ago with the deadline tomorrow, so picks closed half a day ago
    await setCreatedAt(callId, Date.now() - 2 * DAY);

    const res = await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 10 });
    expect(res).toEqual({ error: "Picks are closed for this call" });

    // no position got saved and no tokens got taken
    expect(await readDoc(`predictions/${callId}/positions/${jake.uid}`)).toBeNull();
    expect(await tokensOf(jake.uid)).toBe(50);
  });

  it("is turned down just past the halfway point too", async () => {
    const { jake, callId } = await setUp();
    await makeOldStyle(callId);
    // posted a day ago with the deadline a day from now, so halfway passed a moment ago
    await setCreatedAt(callId, Date.now() - DAY - 1000);

    const res = await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 10 });
    expect(res).toEqual({ error: "Picks are closed for this call" });
  });

  it("saves the arena on the position so the rules can check it", async () => {
    const { jake, callId, arenaId } = await setUp();
    await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 10 });
    const position = await readDoc(`predictions/${callId}/positions/${jake.uid}`);
    expect(position.fields.arenaId.stringValue).toBe(arenaId);
  });
});

// ---------- ranks ----------

// set a player's glory and rank directly (as the admin) to start from a known spot
// (Glory and rank are per arena, on arenas/{arenaId}/members/{uid})
async function setRank(uid: string, arenaId: string, glory: number, rankTier: number, onTheLine: boolean) {
  await fetch(
    `${FIRESTORE}/arenas/${arenaId}/members/${uid}?updateMask.fieldPaths=glory&updateMask.fieldPaths=rankTier&updateMask.fieldPaths=onTheLine`,
    {
      method: "PATCH",
      headers: ADMIN,
      body: JSON.stringify({
        fields: { glory: { doubleValue: glory }, rankTier: { integerValue: String(rankTier) }, onTheLine: { booleanValue: onTheLine } },
      }),
    }
  );
}

async function rankOf(uid: string, arenaId: string) {
  const f = (await readDoc(`arenas/${arenaId}/members/${uid}`)).fields;
  return {
    glory: Number(f.glory.doubleValue ?? f.glory.integerValue),
    rankTier: Number(f.rankTier.integerValue),
    onTheLine: f.onTheLine.booleanValue as boolean,
  };
}

async function setDeadline(callId: string, deadline: number) {
  await fetch(`${FIRESTORE}/predictions/${callId}?updateMask.fieldPaths=deadline`, {
    method: "PATCH",
    headers: ADMIN,
    body: JSON.stringify({ fields: { deadline: { integerValue: String(deadline) } } }),
  });
}

// maya posts a call backing YES with 10, jake backs NO with jakeStake, then maya settles it
async function playOne(ctx: Awaited<ReturnType<typeof setUp>>, jakeStake: number, outcome: "yes" | "no") {
  const made = await callFunction("createCall", ctx.maya.token, {
    arenaId: ctx.arenaId,
    text: "Rank test",
    subjectLabel: "test",
    deadline: Date.now() + DAY,
    side: "yes",
    stake: 10,
  });
  const callId = made.result.id as string;
  await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "no", stake: jakeStake });
  await setDeadline(callId, Date.now() - 60 * 1000);
  const settled = await callFunction("resolveCall", ctx.maya.token, { predictionId: callId, outcome });
  expect(settled).toEqual({ result: { status: "resolved" } });
  return callId;
}

describe("ranks move when a call is settled", { timeout: 60000 }, () => {
  it("new players start as Recruits in an arena, not on the line", async () => {
    const ctx = await setUp();
    expect(await rankOf(ctx.jake.uid, ctx.arenaId)).toEqual({ glory: 100, rankTier: 1, onTheLine: false });
  });

  it("a win past the next floor ranks you up, and the result is saved for the result screen", async () => {
    const ctx = await setUp();
    await setRank(ctx.jake.uid, ctx.arenaId, 148, 1, false);
    // jake alone on NO with 50 against maya's 10: he wins her 10, 1.2 x 10 = 12 glory, 148 -> 160
    const callId = await playOne(ctx, 50, "no");
    expect(await rankOf(ctx.jake.uid, ctx.arenaId)).toEqual({ glory: 160, rankTier: 2, onTheLine: false });

    const pick = await readDoc(`predictions/${callId}/positions/${ctx.jake.uid}`);
    const r = pick.fields.rankResult.mapValue.fields;
    expect(Number(r.before.integerValue)).toBe(1);
    expect(Number(r.after.integerValue)).toBe(2);
    expect(r.onTheLine.booleanValue).toBe(false);
    expect(Number(r.gloryBefore.doubleValue ?? r.gloryBefore.integerValue)).toBe(148);
    expect(Number(r.gloryAfter.doubleValue ?? r.gloryAfter.integerValue)).toBe(160);
  });

  it("a loss under the floor puts you on the line, and the next loss drops you", async () => {
    const ctx = await setUp();
    await setRank(ctx.jake.uid, ctx.arenaId, 151, 2, false);

    // losing 10 tokens costs 0.3 x 10 = 3 glory: 151 -> 148, under Gladiator's 150
    await playOne(ctx, 10, "yes");
    expect(await rankOf(ctx.jake.uid, ctx.arenaId)).toEqual({ glory: 148, rankTier: 2, onTheLine: true });

    // another 3: 148 -> 145, and since he was on the line he drops to Recruit
    const callId = await playOne(ctx, 10, "yes");
    expect(await rankOf(ctx.jake.uid, ctx.arenaId)).toEqual({ glory: 145, rankTier: 1, onTheLine: false });
    const r = (await readDoc(`predictions/${callId}/positions/${ctx.jake.uid}`)).fields.rankResult.mapValue.fields;
    expect([Number(r.before.integerValue), Number(r.after.integerValue)]).toEqual([2, 1]);
  });

  it("a win clears the line", async () => {
    const ctx = await setUp();
    await setRank(ctx.jake.uid, ctx.arenaId, 147, 2, true);
    await playOne(ctx, 10, "no"); // jake wins maya's 10, 1.2 x 10 = 12: 147 -> 159
    expect(await rankOf(ctx.jake.uid, ctx.arenaId)).toEqual({ glory: 159, rankTier: 2, onTheLine: false });
  });

  it("a voided call leaves your rank alone", async () => {
    const ctx = await setUp();
    await setRank(ctx.jake.uid, ctx.arenaId, 147, 2, true);
    await callFunction("takeSide", ctx.jake.token, { predictionId: ctx.callId, side: "no", stake: 10 });
    // maya never settles it, so the sweep voids it 48 hours after the deadline
    await setDeadline(ctx.callId, Date.now() - 49 * 60 * 60 * 1000);
    await callFunction("runSweep", ctx.maya.token, {});
    expect(await rankOf(ctx.jake.uid, ctx.arenaId)).toEqual({ glory: 147, rankTier: 2, onTheLine: true });
  });
});

// ---------- Glory per arena ----------

describe("each arena has its own Glory and rank", { timeout: 60000 }, () => {
  it("making or joining an arena starts you there at 100, with the first point on your chart", async () => {
    const ctx = await setUp();
    for (const uid of [ctx.maya.uid, ctx.jake.uid]) {
      const f = (await readDoc(`arenas/${ctx.arenaId}/members/${uid}`)).fields;
      expect(Number(f.glory.integerValue ?? f.glory.doubleValue)).toBe(100);
      expect(Number(f.rankTier.integerValue)).toBe(1);
      expect(Number(f.calls.integerValue)).toBe(0);
      expect(f.left).toBeUndefined();
      expect((await listDocs(`arenas/${ctx.arenaId}/members/${uid}/glory`)).map((p) => p.glory)).toEqual([100]);
    }
  });

  it("winning in one arena doesn't move your Glory or rank in another", async () => {
    const ctx = await setUp();
    const other = await callFunction("createArena", ctx.maya.token, { name: "Dorm" });
    await callFunction("joinArena", ctx.jake.token, { code: other.result.inviteCode });
    await setRank(ctx.jake.uid, ctx.arenaId, 145, 1, false);
    await playOne(ctx, 50, "no"); // jake wins in Third Floor and ranks up there
    expect(await rankOf(ctx.jake.uid, ctx.arenaId)).toEqual({ glory: 157, rankTier: 2, onTheLine: false });
    expect(await rankOf(ctx.jake.uid, other.result.id)).toEqual({ glory: 100, rankTier: 1, onTheLine: false });
    // maya lost in Third Floor only
    expect((await rankOf(ctx.maya.uid, ctx.arenaId)).glory).toBe(97);
    expect((await rankOf(ctx.maya.uid, other.result.id)).glory).toBe(100);
    // his best rank anywhere went up with it
    expect(await userField(ctx.jake.uid, "peakRank")).toBe(2);
  });

  it("leaving keeps your stats there, and coming back brings them back", async () => {
    const ctx = await setUp();
    await playOne(ctx, 20, "no"); // jake +12 here
    await callFunction("leaveArena", ctx.jake.token, { arenaId: ctx.arenaId });
    const left = (await readDoc(`arenas/${ctx.arenaId}/members/${ctx.jake.uid}`)).fields;
    expect(left.left.booleanValue).toBe(true);
    expect(Number(left.glory.integerValue ?? left.glory.doubleValue)).toBe(112);

    // rejoining doesn't wipe the slate
    await callFunction("joinArena", ctx.jake.token, { code: ctx.inviteCode });
    const back = (await readDoc(`arenas/${ctx.arenaId}/members/${ctx.jake.uid}`)).fields;
    expect(back.left).toBeUndefined();
    expect(Number(back.glory.integerValue ?? back.glory.doubleValue)).toBe(112);
    expect(Number(back.wins.integerValue)).toBe(1);
  });

  it("a pick on someone else's call still settles into your stats there after you leave", async () => {
    const ctx = await setUp(); // maya's call about the weather, YES with 10
    await callFunction("takeSide", ctx.jake.token, { predictionId: ctx.callId, side: "no", stake: 10 });
    await callFunction("leaveArena", ctx.jake.token, { arenaId: ctx.arenaId });
    await callFunction("resolveCall", ctx.maya.token, { predictionId: ctx.callId, outcome: "no" });
    const f = (await readDoc(`arenas/${ctx.arenaId}/members/${ctx.jake.uid}`)).fields;
    expect(Number(f.glory.integerValue ?? f.glory.doubleValue)).toBe(112);
    expect(f.left.booleanValue).toBe(true);
  });
});

// ---------- leaving and removing ----------

async function callStatus(callId: string) {
  const f = (await readDoc(`predictions/${callId}`)).fields;
  return { status: f.status.stringValue, voidReason: f.voidReason?.stringValue ?? null, text: f.text.stringValue };
}

describe("leaving and removing", { timeout: 60000 }, () => {
  it("leaving takes you off both lists and voids your calls and calls about you, refunding everyone", async () => {
    const ctx = await setUp(); // maya made the arena and a call backing YES with 10, jake joined
    const base = { arenaId: ctx.arenaId, deadline: Date.now() + DAY };

    // a call jake made (maya backs NO on it), one maya made about jake, and jake on maya's first call
    const byJake = (await callFunction("createCall", ctx.jake.token, { ...base, text: "It rains", subjectLabel: "weather", side: "yes", stake: 10 })).result.id;
    await callFunction("takeSide", ctx.maya.token, { predictionId: byJake, side: "no", stake: 10 });
    const aboutJake = (await callFunction("createCall", ctx.maya.token, { ...base, text: "Jake oversleeps", subjectId: ctx.jake.uid, side: "yes", stake: 10 })).result.id;
    await callFunction("takeSide", ctx.jake.token, { predictionId: ctx.callId, side: "no", stake: 5 });
    expect(await tokensOf(ctx.maya.uid)).toBe(20);
    expect(await tokensOf(ctx.jake.uid)).toBe(35);

    const res = await callFunction("leaveArena", ctx.jake.token, { arenaId: ctx.arenaId });
    expect(res).toEqual({ result: { voided: 2 } });

    expect(await membersOf(ctx.arenaId)).toEqual([ctx.maya.uid]);
    expect(await arenaIdsOf(ctx.jake.uid)).toEqual([]);

    // his call is voided (text kept), the one about him is voided with the text wiped
    expect(await callStatus(byJake)).toEqual({ status: "void", voidReason: "member_left", text: "It rains" });
    expect(await callStatus(aboutJake)).toEqual({ status: "void", voidReason: "member_left", text: "" });
    // maya's own call is untouched, and jake's pick on it stays
    expect((await callStatus(ctx.callId)).status).toBe("open");
    expect(await readDoc(`predictions/${ctx.callId}/positions/${ctx.jake.uid}`)).not.toBeNull();

    // refunds: maya gets her 10 on each voided call back, jake his 10 on his own call
    expect(await tokensOf(ctx.maya.uid)).toBe(40);
    expect(await tokensOf(ctx.jake.uid)).toBe(45);
    // and nobody gets a missed settle for it
    const missed = (uid: string) => readDoc(`users/${uid}`).then((d) => Number(d.fields.missedResolves.integerValue));
    expect(await missed(ctx.maya.uid)).toBe(0);
    expect(await missed(ctx.jake.uid)).toBe(0);
  });

  it("if the owner leaves, the arena goes to whoever's been in longest", async () => {
    const ctx = await setUp();
    await callFunction("leaveArena", ctx.maya.token, { arenaId: ctx.arenaId });
    expect((await readDoc(`arenas/${ctx.arenaId}`)).fields.ownerId.stringValue).toBe(ctx.jake.uid);
  });

  it("the owner can remove someone, and they can't rejoin with the invite link", async () => {
    const ctx = await setUp();
    expect(await callFunction("removeMember", ctx.maya.token, { arenaId: ctx.arenaId, uid: ctx.jake.uid })).toEqual({ result: { voided: 0 } });
    expect(await membersOf(ctx.arenaId)).toEqual([ctx.maya.uid]);
    expect(await arenaIdsOf(ctx.jake.uid)).toEqual([]);
    expect(await callFunction("joinArena", ctx.jake.token, { code: ctx.inviteCode })).toEqual({ error: "You were removed from this arena" });
  });

  it("only the owner can remove people, and not themselves", async () => {
    const ctx = await setUp();
    expect(await callFunction("removeMember", ctx.jake.token, { arenaId: ctx.arenaId, uid: ctx.maya.uid })).toEqual({
      error: "Only the person who made the arena can remove people",
    });
    expect(await callFunction("removeMember", ctx.maya.token, { arenaId: ctx.arenaId, uid: ctx.maya.uid })).toEqual({
      error: "To take yourself out, leave the arena instead",
    });
    expect(await membersOf(ctx.arenaId)).toEqual([ctx.maya.uid, ctx.jake.uid]);
  });

  it("you can't leave an arena you're not in", async () => {
    const ctx = await setUp();
    const sam = await newPlayer("Sam");
    expect(await callFunction("leaveArena", sam.token, { arenaId: ctx.arenaId })).toEqual({ error: "You're not in this arena" });
    expect(await callFunction("leaveArena", null, { arenaId: ctx.arenaId })).toEqual({ error: "Sign in first" });
  });
});

// ---------- posting with no tokens ----------

describe("out of tokens", { timeout: 30000 }, () => {
  async function setTokens(uid: string, tokens: number) {
    await fetch(`${FIRESTORE}/users/${uid}?updateMask.fieldPaths=tokens`, {
      method: "PATCH",
      headers: ADMIN,
      body: JSON.stringify({ fields: { tokens: { integerValue: String(tokens) } } }),
    });
  }

  it("you can still post a call and back it with no stake", async () => {
    const ctx = await setUp();
    await setTokens(ctx.jake.uid, 0);
    const res = await callFunction("createCall", ctx.jake.token, {
      arenaId: ctx.arenaId,
      text: "Broke but confident",
      subjectLabel: "test",
      deadline: Date.now() + DAY,
      side: "yes",
      stake: 0,
    });
    expect(res.result.id).toBeTruthy();
    const pick = await readDoc(`predictions/${res.result.id}/positions/${ctx.jake.uid}`);
    expect(Number(pick.fields.stake.integerValue)).toBe(0);
    expect(await tokensOf(ctx.jake.uid)).toBe(0);
  });

  it("a 0 stake is only for the creator's own pick, nobody else's", async () => {
    const ctx = await setUp();
    const res = await callFunction("takeSide", ctx.jake.token, { predictionId: ctx.callId, side: "no", stake: 0 });
    expect(res).toEqual({ error: "Stake has to be at least 1 token" });
  });

  it("the creator still can't put in tokens they don't have", async () => {
    const ctx = await setUp();
    await setTokens(ctx.jake.uid, 0);
    const res = await callFunction("createCall", ctx.jake.token, {
      arenaId: ctx.arenaId,
      text: "Broke",
      subjectLabel: "test",
      deadline: Date.now() + DAY,
      side: "yes",
      stake: 5,
    });
    expect(res).toEqual({ error: "You don't have enough tokens" });
  });
});

// set a number field on a call, to pretend time has passed
async function setCallTime(callId: string, field: string, value: number) {
  await fetch(`${FIRESTORE}/predictions/${callId}?updateMask.fieldPaths=${field}`, {
    method: "PATCH",
    headers: ADMIN,
    body: JSON.stringify({ fields: { [field]: { integerValue: String(value) } } }),
  });
}

async function disputeStatus(callId: string) {
  const f = (await readDoc(`predictions/${callId}`)).fields;
  return { status: f.status.stringValue, outcome: f.outcome?.stringValue ?? null, voidReason: f.voidReason?.stringValue ?? null };
}

// maya backs YES with 10, jake and sam back NO with 20 and 30, and maya settles it YES
async function settledThreeWay() {
  const ctx = await setUp();
  const sam = await newPlayer("Sam");
  await callFunction("joinArena", sam.token, { code: ctx.inviteCode });
  const made = await callFunction("createCall", ctx.maya.token, {
    arenaId: ctx.arenaId,
    text: "Dispute test",
    subjectLabel: "test",
    deadline: Date.now() + DAY,
    side: "yes",
    stake: 10,
  });
  const callId = made.result.id as string;
  await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "no", stake: 20 });
  await callFunction("takeSide", sam.token, { predictionId: callId, side: "no", stake: 30 });
  await setDeadline(callId, Date.now() - 60 * 1000);
  await callFunction("resolveCall", ctx.maya.token, { predictionId: callId, outcome: "yes" });
  return { ...ctx, sam, callId };
}

async function overruledOf(uid: string) {
  const f = (await readDoc(`users/${uid}`)).fields;
  return Number(f.overruled?.integerValue ?? 0);
}

describe("disputes", { timeout: 60000 }, () => {
  it("the whole arena votes, and a majority that goes the other way flips it and marks the creator overruled", async () => {
    const { maya, jake, sam, callId, inviteCode, arenaId } = await settledThreeWay();
    // nora's in the arena but didn't pick a side. she still gets a vote
    const nora = await newPlayer("Nora");
    await callFunction("joinArena", nora.token, { code: inviteCode });
    // maya won the whole pot: 30 left after setUp's call and this one, plus 60 back
    expect(await tokensOf(maya.uid)).toBe(90);

    expect(await callFunction("disputeCall", nora.token, { predictionId: callId })).toEqual({
      error: "Only people who picked a side can dispute it",
    });
    expect(await callFunction("disputeCall", jake.token, { predictionId: callId })).toEqual({ result: { status: "disputed" } });
    expect((await disputeStatus(callId)).status).toBe("disputed");
    expect(await callFunction("voteOnDispute", jake.token, { predictionId: callId, side: "no" })).toEqual({ error: "You already voted" });

    // someone outside the arena can't vote
    const outsider = await newPlayer("Ben");
    expect(await callFunction("voteOnDispute", outsider.token, { predictionId: callId, side: "no" })).toEqual({
      error: "Only people in this arena can vote",
    });

    // 3 NO to 1 YES once nora's in, and that's everyone in the arena, so it's decided
    expect(await callFunction("voteOnDispute", sam.token, { predictionId: callId, side: "no" })).toEqual({ result: { status: "voted" } });
    expect(await callFunction("voteOnDispute", nora.token, { predictionId: callId, side: "no" })).toEqual({ result: { status: "finished" } });
    expect(await disputeStatus(callId)).toEqual({ status: "resolved", outcome: "no", voidReason: null });

    // now it's as if maya settled it NO: she's down her 10, and jake and sam split the 60 (20 + 30 stakes, plus 10)
    expect(await tokensOf(maya.uid)).toBe(30);
    expect((await tokensOf(jake.uid)) + (await tokensOf(sam.uid))).toBe(30 + 20 + 60);
    expect((await rankOf(jake.uid, arenaId)).glory).toBeGreaterThan(100);
    expect(await overruledOf(maya.uid)).toBe(1);
    expect(await overruledOf(jake.uid)).toBe(0);

    // one dispute per call
    expect(await callFunction("disputeCall", maya.token, { predictionId: callId })).toEqual({
      error: "This call was already disputed once",
    });
  });

  it("a tie keeps the creator's result, with no refunds", async () => {
    // a two person arena: maya's vote and jake's dispute are everyone, 1 to 1
    const ctx = await setUp();
    const callId = await playOne(ctx, 20, "yes");
    const before = { maya: await tokensOf(ctx.maya.uid), jake: await tokensOf(ctx.jake.uid) };
    expect(await callFunction("disputeCall", ctx.jake.token, { predictionId: callId })).toEqual({ result: { status: "finished" } });
    expect(await disputeStatus(callId)).toEqual({ status: "resolved", outcome: "yes", voidReason: null });
    expect(await tokensOf(ctx.maya.uid)).toBe(before.maya);
    expect(await tokensOf(ctx.jake.uid)).toBe(before.jake);
    expect(await overruledOf(ctx.maya.uid)).toBe(0);
  });

  it("can't be disputed after 24 hours", async () => {
    const { jake, callId } = await settledThreeWay();
    await setCallTime(callId, "resolvedAt", Date.now() - DAY - 60 * 1000);
    expect(await callFunction("disputeCall", jake.token, { predictionId: callId })).toEqual({
      error: "The 24 hours to dispute this are up",
    });
  });

  it("when voting time runs out, the sweep decides it with the votes it has", async () => {
    const { maya, jake, sam, callId } = await settledThreeWay();
    await callFunction("disputeCall", jake.token, { predictionId: callId });
    // sam never votes. it's maya YES against jake NO, a tie, so maya's result stands
    await setCallTime(callId, "disputedAt", Date.now() - DAY - 60 * 1000);
    expect(await callFunction("voteOnDispute", sam.token, { predictionId: callId, side: "no" })).toEqual({ error: "Voting is over" });
    const samBefore = await tokensOf(sam.uid);
    await callFunction("runSweep", maya.token, {});
    expect(await disputeStatus(callId)).toEqual({ status: "resolved", outcome: "yes", voidReason: null });
    expect(await tokensOf(sam.uid)).toBe(samBefore);
  });
});

// their tokens, and their Glory and record in one arena
async function userStats(uid: string, arenaId: string) {
  const u = (await readDoc(`users/${uid}`)).fields;
  const f = (await readDoc(`arenas/${arenaId}/members/${uid}`)).fields;
  const num = (v: { integerValue?: string; doubleValue?: number }) => Number(v.integerValue ?? v.doubleValue);
  return { tokens: num(u.tokens), glory: num(f.glory), wins: num(f.wins), calls: num(f.calls), rankTier: num(f.rankTier) };
}

describe("picking a side on a call about yourself", { timeout: 60000 }, () => {
  it("with Glory turned off by the creator: marked, moves your tokens, and never your Glory or record", async () => {
    const { arenaId, maya, jake } = await setUp(); // maya's setUp call holds 10 of her tokens
    const made = await callFunction("createCall", maya.token, {
      arenaId,
      text: "Jake goes to the gym 4 times",
      subjectId: jake.uid,
      deadline: Date.now() + DAY,
      side: "yes",
      stake: 10,
      selfGlory: false,
    });
    const callId = made.result.id as string;
    expect(await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 20 })).toEqual({ result: { ok: true } });
    expect((await readDoc(`predictions/${callId}/positions/${jake.uid}`)).fields.onSelf.booleanValue).toBe(true);
    // maya made the call, it isn't about her, so her pick isn't marked
    expect((await readDoc(`predictions/${callId}/positions/${maya.uid}`)).fields.onSelf).toBeUndefined();

    const jakeBefore = await userStats(jake.uid, arenaId); // 30 tokens after his 20
    const mayaBefore = await userStats(maya.uid, arenaId);
    await setDeadline(callId, Date.now() - 60 * 1000);
    await callFunction("resolveCall", maya.token, { predictionId: callId, outcome: "no" });

    // jake was right about himself: his 20 back plus maya's 10, and nothing else moves
    const jakeAfter = await userStats(jake.uid, arenaId);
    expect(jakeAfter).toEqual({ ...jakeBefore, tokens: jakeBefore.tokens + 30 });
    // maya lost to him like she would to anyone: 0.3 x 10 = 3 Glory, and it counts on her record
    const mayaAfter = await userStats(maya.uid, arenaId);
    expect(mayaAfter.glory).toBeCloseTo(mayaBefore.glory - 3, 5); // the whole loss comes off, there's no floor
    expect(mayaAfter.calls).toBe(mayaBefore.calls + 1);
    expect(mayaAfter.wins).toBe(mayaBefore.wins);

    // his result says it was on himself, so the screens can say so
    const result = (await readDoc(`predictions/${callId}/positions/${jake.uid}`)).fields.result.mapValue.fields;
    expect(result.onSelf.booleanValue).toBe(true);
    expect(Number(result.gloryChange.integerValue ?? result.gloryChange.doubleValue)).toBe(0);
  });

  it("by default it counts like anyone's: Glory, a win, and a played call", async () => {
    const { arenaId, maya, jake } = await setUp();
    const made = await callFunction("createCall", maya.token, {
      arenaId,
      text: "Jake goes to the gym 4 times",
      subjectId: jake.uid,
      deadline: Date.now() + DAY,
      side: "yes",
      stake: 10,
    });
    const callId = made.result.id as string;
    expect((await readDoc(`predictions/${callId}`)).fields.selfGlory.booleanValue).toBe(true);
    await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 10 });
    const before = await userStats(jake.uid, arenaId);
    await setDeadline(callId, Date.now() - 60 * 1000);
    await callFunction("resolveCall", maya.token, { predictionId: callId, outcome: "no" });

    // jake was right about himself and won maya's 10: 1.2 x 10 = 12 Glory
    const after = await userStats(jake.uid, arenaId);
    expect(after.glory).toBeCloseTo(before.glory + 12, 5);
    expect(after.wins).toBe(before.wins + 1);
    expect(after.calls).toBe(before.calls + 1);
    const pick = (await readDoc(`predictions/${callId}/positions/${jake.uid}`)).fields;
    expect(pick.onSelf.booleanValue).toBe(true); // still tagged as on himself
    expect(pick.result.mapValue.fields.onSelf).toBeUndefined(); // but not tokens only
  });

  it("you still can't make a call about yourself", async () => {
    const { arenaId, maya } = await setUp();
    expect(
      await callFunction("createCall", maya.token, { arenaId, text: "I win", subjectId: maya.uid, deadline: Date.now() + DAY, side: "yes", stake: 5 })
    ).toEqual({ error: "You can't make a call about yourself" });
  });
});

describe("when picks close", { timeout: 60000 }, () => {
  const base = { text: "Close test", subjectLabel: "test", side: "yes", stake: 5 };

  it("is saved with the call: halfway by default, right before it settles, or a time you pick", async () => {
    const { arenaId, maya } = await setUp();
    const deadline = Date.now() + 4 * DAY;
    const closesAt = async (extra: object) => {
      const made = await callFunction("createCall", maya.token, { ...base, arenaId, deadline, ...extra });
      return Number((await readDoc(`predictions/${made.result.id}`)).fields.closesAt.integerValue);
    };
    expect(Math.abs((await closesAt({})) - (Date.now() + 2 * DAY))).toBeLessThan(60 * 1000);
    expect(await closesAt({ closes: "before" })).toBe(deadline);
    expect(await closesAt({ closes: Date.now() + DAY })).toBeGreaterThan(Date.now());
  });

  it("can't close after the call settles, or right away", async () => {
    const { arenaId, maya } = await setUp();
    const deadline = Date.now() + DAY;
    expect(await callFunction("createCall", maya.token, { ...base, arenaId, deadline, closes: deadline + 1000 })).toEqual({
      error: "Picks can't close after the call settles",
    });
    expect(await callFunction("createCall", maya.token, { ...base, arenaId, deadline, closes: Date.now() + 1000 })).toEqual({
      error: "Picks have to stay open at least 5 minutes",
    });
  });

  it("picks are turned down after the chosen time", async () => {
    const { arenaId, maya, jake } = await setUp();
    const made = await callFunction("createCall", maya.token, { ...base, arenaId, deadline: Date.now() + DAY, closes: "before" });
    const callId = made.result.id as string;
    await setCallTime(callId, "closesAt", Date.now() - 1000);
    expect(await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 5 })).toEqual({
      error: "Picks are closed for this call",
    });
  });
});

// every document in a collection, as plain field values
async function listDocs(path: string): Promise<Record<string, unknown>[]> {
  const res = await (await fetch(`${FIRESTORE}/${path}?pageSize=300`, { headers: ADMIN })).json();
  const plain = (v: Record<string, unknown>): unknown => {
    if ("integerValue" in v) return Number(v.integerValue);
    if ("doubleValue" in v) return Number(v.doubleValue);
    if ("nullValue" in v) return null;
    return Object.values(v)[0];
  };
  return (res.documents ?? []).map((d: { fields: Record<string, Record<string, unknown>> }) =>
    Object.fromEntries(Object.entries(d.fields).map(([k, v]) => [k, plain(v)]))
  );
}

describe("records, profiles and the bell", { timeout: 60000 }, () => {
  it("a new player gets a public profile with nothing from any arena on it", async () => {
    const nora = await newPlayer("Nora");
    const profile = (await readDoc(`profiles/${nora.uid}`)).fields;
    expect(Object.keys(profile).sort()).toEqual(["avatar", "name", "peakRank", "uid"]);
    expect(profile.name.stringValue).toBe("Nora"); // first name only
    expect(Number(profile.peakRank.integerValue)).toBe(1);
    // and no Glory on their own record either: that starts in each arena they join
    expect((await readDoc(`users/${nora.uid}`)).fields.glory).toBeUndefined();
  });

  it("settling saves Glory points, stats, the profile, and a bell row for everyone in it", async () => {
    const ctx = await setUp();
    const callId = await playOne(ctx, 20, "no"); // maya YES 10, jake NO 20, settled NO: jake called it

    const jake = await listDocs(`users/${ctx.jake.uid}/notifications`);
    const settled = jake.find((n) => n.type === "settled")!;
    expect(settled.text).toMatch(/^Called it: Rank test · \+[\d.]+ Glory, \+10 tokens$/);
    expect(settled.callId).toBe(callId);
    expect(settled.read).toBe(false);
    const maya = await listDocs(`users/${ctx.maya.uid}/notifications`);
    expect(maya.find((n) => n.type === "settled")!.text).toMatch(/^Missed: Rank test/);

    // jake's Glory went up in this arena, so his chart there has a second point (the call's), and his stats there moved
    const points = await listDocs(`arenas/${ctx.arenaId}/members/${ctx.jake.uid}/glory`);
    expect(points.map((p) => p.glory).sort()).toEqual([100, 112]); // "start", and this call's
    const stats = (await readDoc(`arenas/${ctx.arenaId}/members/${ctx.jake.uid}`)).fields;
    expect(Number(stats.wins.integerValue)).toBe(1);
    expect(Number(stats.streak.integerValue)).toBe(1);
    expect(Number(stats.bestWin.integerValue)).toBe(10);
    // none of it on his public profile
    expect((await readDoc(`profiles/${ctx.jake.uid}`)).fields.glory).toBeUndefined();
  });

  it("a rank up goes in the bell, naming the arena", async () => {
    const ctx = await setUp();
    await setRank(ctx.jake.uid, ctx.arenaId, 145, 1, false); // 5 short of Gladiator
    await playOne(ctx, 50, "no");
    const jake = await listDocs(`users/${ctx.jake.uid}/notifications`);
    const up = jake.find((n) => n.type === "rank_up")!;
    expect(up.text).toBe("You ranked up to Gladiator in Third Floor");
    expect(up.arenaId).toBe(ctx.arenaId);
  });

  it("a tokens-only pick on yourself doesn't touch the streak or best win", async () => {
    const { arenaId, maya, jake } = await setUp();
    const made = await callFunction("createCall", maya.token, { arenaId, text: "Jake naps", subjectId: jake.uid, deadline: Date.now() + DAY, side: "yes", stake: 10, selfGlory: false });
    const callId = made.result.id as string;
    await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 20 });
    await setDeadline(callId, Date.now() - 60 * 1000);
    await callFunction("resolveCall", maya.token, { predictionId: callId, outcome: "no" });
    const stats = (await readDoc(`arenas/${arenaId}/members/${jake.uid}`)).fields;
    expect(Number(stats.streak.integerValue)).toBe(0);
    expect(Number(stats.bestWin.integerValue)).toBe(0);
    expect((await listDocs(`users/${jake.uid}/notifications`)).find((n) => n.type === "settled")!.text).toMatch(/on yourself/);
  });

});

describe("collecting the daily tokens", { timeout: 30000 }, () => {
  // pretend they last collected on some other day, with this many tokens
  async function setTokens(uid: string, tokens: number, lastGrantDate: string) {
    await fetch(`${FIRESTORE}/users/${uid}?updateMask.fieldPaths=tokens&updateMask.fieldPaths=lastGrantDate`, {
      method: "PATCH",
      headers: ADMIN,
      body: JSON.stringify({ fields: { tokens: { integerValue: String(tokens) }, lastGrantDate: { stringValue: lastGrantDate } } }),
    });
  }

  it("opening the app doesn't give them anymore, and nothing goes in the bell", async () => {
    const nora = await newPlayer("Nora");
    await setTokens(nora.uid, 20, "2000-01-01");
    await callFunction("ensureUser", nora.token, { timeZone: "America/Chicago" });
    expect(await tokensOf(nora.uid)).toBe(20);
    expect(await listDocs(`users/${nora.uid}/notifications`)).toEqual([]);
  });

  it("Collect gives today's 50 once, and the second tap gets nothing", async () => {
    const nora = await newPlayer("Nora");
    await setTokens(nora.uid, 20, "2000-01-01");
    expect(await callFunction("collectTokens", nora.token, {})).toEqual({ result: { granted: 50 } });
    expect(await tokensOf(nora.uid)).toBe(70);
    expect(await callFunction("collectTokens", nora.token, {})).toEqual({ error: "You already collected today's tokens" });
    expect(await tokensOf(nora.uid)).toBe(70);
  });

  it("a brand new player's starting tokens are today's", async () => {
    const nora = await newPlayer("Nora");
    expect(await callFunction("collectTokens", nora.token, {})).toEqual({ error: "You already collected today's tokens" });
  });

  it("only up to 200, and nothing at 200 or more", async () => {
    const nora = await newPlayer("Nora");
    await setTokens(nora.uid, 180, "2000-01-01");
    expect(await callFunction("collectTokens", nora.token, {})).toEqual({ result: { granted: 20 } });
    expect(await tokensOf(nora.uid)).toBe(200);

    const ben = await newPlayer("Ben");
    await setTokens(ben.uid, 260, "2000-01-01");
    expect(await callFunction("collectTokens", ben.token, {})).toEqual({ error: "You're at 200 tokens. Spend some, then collect today's" });
    expect(await tokensOf(ben.uid)).toBe(260);
  });

  it("needs you signed in", async () => {
    expect(await callFunction("collectTokens", null, {})).toEqual({ error: "Sign in first" });
  });
});

describe("renaming an arena", { timeout: 60000 }, () => {
  it("only the person who made it can, and open calls' previews get the new name", async () => {
    const { arenaId, maya, jake, callId } = await setUp();
    expect(await callFunction("renameArena", jake.token, { arenaId, name: "Jake's Floor" })).toEqual({
      error: "Only the person who made the arena can rename it",
    });
    expect(await callFunction("renameArena", maya.token, { arenaId, name: "  " })).toEqual({ error: "Give your arena a name" });
    expect(await callFunction("renameArena", maya.token, { arenaId, name: "Fourth Floor" })).toEqual({ result: { ok: true } });
    expect((await readDoc(`arenas/${arenaId}`)).fields.name.stringValue).toBe("Fourth Floor");
    expect((await readDoc(`previews/${callId}`)).fields.arenaName.stringValue).toBe("Fourth Floor");
  });
});

describe("the app's posts in the arena chat", { timeout: 60000 }, () => {
  const chat = (arenaId: string) => listDocs(`arenas/${arenaId}/messages`);

  it("posting a call puts a card in the chat", async () => {
    const { arenaId, maya, callId } = await setUp();
    const cards = await chat(arenaId);
    expect(cards).toContainEqual(expect.objectContaining({ kind: "call", uid: maya.uid, callId }));
  });

  it("settling puts a card with everyone's result in the chat", async () => {
    const ctx = await setUp();
    const callId = await playOne(ctx, 20, "no"); // maya YES 10, jake NO 20
    const settled = (await chat(ctx.arenaId)).find((m) => m.kind === "settled" && m.callId === callId)!;
    expect(settled.outcome).toBe("no");
    expect(settled.byVote).toBe(false);
    const results = (settled.results as { values: { mapValue: { fields: Record<string, Record<string, unknown>> } }[] }).values.map((r) => r.mapValue.fields);
    const jake = results.find((r) => r.uid.stringValue === ctx.jake.uid)!;
    const maya = results.find((r) => r.uid.stringValue === ctx.maya.uid)!;
    expect(jake.won.booleanValue).toBe(true);
    expect(Number(jake.glory.doubleValue ?? jake.glory.integerValue)).toBeGreaterThan(0);
    expect(maya.won.booleanValue).toBe(false);
  });

  it("a dispute puts a voting card in the chat", async () => {
    const { jake, callId, arenaId } = await settledThreeWay();
    await callFunction("disputeCall", jake.token, { predictionId: callId });
    expect(await chat(arenaId)).toContainEqual(expect.objectContaining({ kind: "dispute", uid: jake.uid, callId }));
  });
});

describe("GIF search", { timeout: 30000 }, () => {
  it("is only for people signed in and in an arena", async () => {
    expect(await callFunction("searchGifs", null, { search: "cats" })).toEqual({ error: "Sign in first" });
    const loner = await newPlayer("Loner");
    expect(await callFunction("searchGifs", loner.token, { search: "cats" })).toEqual({ error: "Join an arena first" });
  });

  it("turns down a search that's too long", async () => {
    const { maya } = await setUp();
    expect(await callFunction("searchGifs", maya.token, { search: "x".repeat(51) })).toEqual({ error: "Keep it under 50 characters" });
  });

  it("is Plus only", async () => {
    const { maya } = await setUp();
    expect(await callFunction("searchGifs", maya.token, { search: "cats" })).toEqual({ error: "GIFs come with Plus" });
  });

  it("an arena member with Plus gets through to GIPHY (no key on the emulators unless you add one)", async () => {
    const { maya } = await setUp();
    await callFunction("buyPlus", maya.token, {});
    const res = await callFunction("searchGifs", maya.token, { search: "" });
    if (res.error) expect(res.error).toBe("GIFs aren't set up yet");
    else expect(Array.isArray(res.result.gifs)).toBe(true);
  });
});

// ---------- avatars ----------

// set fields on a user directly (as the admin) to start from a known spot
async function setUserFields(uid: string, fields: Record<string, unknown>) {
  const mask = Object.keys(fields).map((k) => `updateMask.fieldPaths=${k}`).join("&");
  await fetch(`${FIRESTORE}/users/${uid}?${mask}`, { method: "PATCH", headers: ADMIN, body: JSON.stringify({ fields }) });
}

const LOOK = { skin: "tan", hair: "short", hairColor: "#3B2618", eyes: "dot", mouth: "smile", shirt: "#F7F0E3", bg: "#5B8FC7", items: [] as string[] };

async function avatarItems(uid: string): Promise<string[]> {
  const f = (await readDoc(`users/${uid}`)).fields;
  return (f.avatar.mapValue.fields.items.arrayValue.values ?? []).map((v: { stringValue: string }) => v.stringValue);
}

describe("avatars", { timeout: 60000 }, () => {
  it("a new player gets a free avatar and a best rank of Recruit", async () => {
    const nora = await newPlayer("Nora");
    const f = (await readDoc(`users/${nora.uid}`)).fields;
    expect(f.avatar.mapValue.fields.skin.stringValue).toBeTruthy();
    expect(await avatarItems(nora.uid)).toEqual([]);
    expect(Number(f.peakRank.integerValue)).toBe(1);
    // and it's on their public profile
    expect((await readDoc(`profiles/${nora.uid}`)).fields.avatar.mapValue.fields.skin.stringValue).toBeTruthy();
  });

  it("saves free gear, turns down Plus gear without Plus, and rank gear before the rank", async () => {
    const nora = await newPlayer("Nora");
    expect(await callFunction("saveAvatar", nora.token, { avatar: { ...LOOK, items: ["beanie"] } })).toEqual({ result: { ok: true } });
    expect(await avatarItems(nora.uid)).toEqual(["beanie"]);

    expect(await callFunction("saveAvatar", nora.token, { avatar: { ...LOOK, items: ["shades"] } })).toEqual({ error: "Shades needs Plus" });
    expect(await callFunction("saveAvatar", nora.token, { avatar: { ...LOOK, items: ["laurel"] } })).toEqual({ error: "Laurel is earned by rank" });
    expect(await avatarItems(nora.uid)).toEqual(["beanie"]);

    // once their best rank reaches Champion, the laurel is theirs
    await setUserFields(nora.uid, { peakRank: { integerValue: "4" } });
    expect(await callFunction("saveAvatar", nora.token, { avatar: { ...LOOK, items: ["laurel"] } })).toEqual({ result: { ok: true } });
  });

  it("only takes the avatar fields it knows", async () => {
    const nora = await newPlayer("Nora");
    await callFunction("saveAvatar", nora.token, { avatar: { ...LOOK, glory: 9999 } });
    const f = (await readDoc(`users/${nora.uid}`)).fields;
    expect(f.avatar.mapValue.fields.glory).toBeUndefined();
    expect(f.glory).toBeUndefined();
  });

  it("players from before avatars get one, and their best rank starts at their rank", async () => {
    const nora = await newPlayer("Nora");
    // make them look like an old player: no avatar or best rank yet, and already a Centurion
    await fetch(`${FIRESTORE}/users/${nora.uid}?updateMask.fieldPaths=avatar&updateMask.fieldPaths=peakRank&updateMask.fieldPaths=rankTier`, {
      method: "PATCH",
      headers: ADMIN,
      body: JSON.stringify({ fields: { rankTier: { integerValue: "3" } } }),
    });
    await callFunction("ensureUser", nora.token, { timeZone: "America/Chicago" });
    const f = (await readDoc(`users/${nora.uid}`)).fields;
    expect(f.avatar).toBeTruthy();
    expect(Number(f.peakRank.integerValue)).toBe(3);
  });
});

// ---------- Colosseum Plus ----------

async function userField(uid: string, field: string) {
  const v = (await readDoc(`users/${uid}`)).fields[field];
  if (!v) return undefined;
  return v.booleanValue ?? v.stringValue ?? (v.integerValue !== undefined ? Number(v.integerValue) : v);
}

describe("Plus", { timeout: 60000 }, () => {
  it("new players start without Plus and with their free Plus call", async () => {
    const nora = await newPlayer("Nora");
    expect(await userField(nora.uid, "plusOwned")).toBe(false);
    expect(await userField(nora.uid, "freePlusCall")).toBe("unused");
  });

  it("buyPlus turns it on, and off again for testing, which takes off Plus gear", async () => {
    const nora = await newPlayer("Nora");
    expect(await callFunction("buyPlus", nora.token, {})).toEqual({ result: { plusOwned: true } });
    expect(await userField(nora.uid, "plusOwned")).toBe(true);
    await callFunction("saveAvatar", nora.token, { avatar: { ...LOOK, items: ["shades", "headband"] } });

    expect(await callFunction("buyPlus", nora.token, { on: false })).toEqual({ result: { plusOwned: false } });
    expect(await userField(nora.uid, "plusOwned")).toBe(false);
    expect(await avatarItems(nora.uid)).toEqual(["headband"]);
    expect(await callFunction("buyPlus", null, {})).toEqual({ error: "Sign in first" });
  });

  it("a brand new player from someone's link counts once, and existing players don't count", async () => {
    const maya = await newPlayer("Maya");
    const nora = await signIn("Nora");
    await callFunction("ensureUser", nora.token, { timeZone: "America/Chicago", referrer: maya.uid });
    // opening the app again (or another link) doesn't count again
    await callFunction("ensureUser", nora.token, { timeZone: "America/Chicago", referrer: maya.uid });
    expect(await userField(nora.uid, "referredBy")).toBe(maya.uid);
    expect(await userField(maya.uid, "referralCount")).toBe(1);

    // someone who already had an account doesn't count
    const jake = await newPlayer("Jake");
    await callFunction("ensureUser", jake.token, { timeZone: "America/Chicago", referrer: maya.uid });
    expect(await userField(maya.uid, "referralCount")).toBe(1);

    // you can't refer yourself, or someone who doesn't exist
    const sam = await signIn("Sam");
    await callFunction("ensureUser", sam.token, { timeZone: "America/Chicago", referrer: sam.uid });
    expect(await userField(sam.uid, "referredBy")).toBeUndefined();
    const ava = await signIn("Ava");
    await callFunction("ensureUser", ava.token, { timeZone: "America/Chicago", referrer: "nobody-here" });
    expect(await userField(ava.uid, "referredBy")).toBeUndefined();
  });
});

// ---------- over/under calls and the free Plus call ----------

async function overUnder(ctx: Awaited<ReturnType<typeof setUp>>, who: { token: string }, extra: object = {}) {
  return callFunction("createCall", who.token, {
    arenaId: ctx.arenaId,
    text: "Flags pulled Thursday",
    subjectId: ctx.jake.uid,
    deadline: Date.now() + DAY,
    side: "yes",
    stake: 0,
    kind: "overUnder",
    number: 4.5,
    ...extra,
  });
}

async function bellTypes(uid: string): Promise<string[]> {
  return (await listDocs(`users/${uid}/notifications`)).map((n) => n.type as string);
}

describe("over/under calls", { timeout: 60000 }, () => {
  it("a free player posts one with their free Plus call, and can't post a second", async () => {
    const ctx = await setUp();
    const made = await overUnder(ctx, ctx.maya);
    const callId = made.result.id;
    expect(await userField(ctx.maya.uid, "freePlusCall")).toBe(callId);
    const call = (await readDoc(`predictions/${callId}`)).fields;
    expect(call.kind.stringValue).toBe("overUnder");
    expect(Number(call.number.doubleValue)).toBe(4.5);
    expect(call.usedFreePlusCall.booleanValue).toBe(true);

    expect(await overUnder(ctx, ctx.maya)).toEqual({ error: "That kind of call needs Plus" });
  });

  it("Plus owners post as many as they want and never use the free call", async () => {
    const ctx = await setUp();
    await callFunction("buyPlus", ctx.maya.token, {});
    expect((await overUnder(ctx, ctx.maya)).result.id).toBeTruthy();
    expect((await overUnder(ctx, ctx.maya)).result.id).toBeTruthy();
    expect(await userField(ctx.maya.uid, "freePlusCall")).toBe("unused");
  });

  it("the number has to end in .5, and the sides are OVER (yes) and UNDER (no)", async () => {
    const ctx = await setUp();
    expect(await overUnder(ctx, ctx.maya, { number: 4 })).toEqual({ error: "The number has to end in .5" });
    expect(await overUnder(ctx, ctx.maya, { side: "a" })).toEqual({ error: "Pick your side" });
    // a failed post doesn't use up the free call
    expect(await userField(ctx.maya.uid, "freePlusCall")).toBe("unused");
    const callId = (await overUnder(ctx, ctx.maya)).result.id;
    expect(await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "over", stake: 5 })).toEqual({ error: "Pick a side" });
    expect(await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "no", stake: 5 })).toEqual({ result: { ok: true } });
  });

  it("settles like yes/no: UNDER wins the pot", async () => {
    const ctx = await setUp();
    const callId = (await overUnder(ctx, ctx.maya, { stake: 10 })).result.id;
    const sam = await newPlayer("Sam");
    await callFunction("joinArena", sam.token, { code: ctx.inviteCode });
    await callFunction("takeSide", sam.token, { predictionId: callId, side: "no", stake: 10 });
    await setDeadline(callId, Date.now() - 1000);
    expect(await callFunction("resolveCall", ctx.maya.token, { predictionId: callId, outcome: "no" })).toEqual({ result: { status: "resolved" } });
    expect(await tokensOf(sam.uid)).toBe(50 - 10 + 20);
  });

  it("the free call comes back (with a bell note) when the call doesn't count", async () => {
    const ctx = await setUp();
    const callId = (await overUnder(ctx, ctx.maya)).result.id;
    // the person it's about takes it down
    await callFunction("deleteCall", ctx.jake.token, { predictionId: callId });
    expect(await userField(ctx.maya.uid, "freePlusCall")).toBe("unused");
    expect(await bellTypes(ctx.maya.uid)).toContain("plus_back");
  });

  it("but not when the creator lets it run out without settling", async () => {
    const ctx = await setUp();
    const callId = (await overUnder(ctx, ctx.maya)).result.id;
    await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "no", stake: 5 });
    await setDeadline(callId, Date.now() - 3 * DAY);
    await callFunction("runSweep", ctx.maya.token, {});
    expect((await readDoc(`predictions/${callId}`)).fields.voidReason.stringValue).toBe("not_resolved");
    expect(await userField(ctx.maya.uid, "freePlusCall")).toBe(callId);
    expect(await bellTypes(ctx.maya.uid)).not.toContain("plus_back");
  });
});

// ---------- multiple choice calls ----------

async function multiChoice(ctx: Awaited<ReturnType<typeof setUp>>, extra: object = {}) {
  return callFunction("createCall", ctx.maya.token, {
    arenaId: ctx.arenaId,
    text: "Who leaves the party first?",
    deadline: Date.now() + DAY,
    side: "a",
    stake: 10,
    kind: "multi",
    options: [{ uid: ctx.jake.uid }, { text: "Nobody" }],
    ...extra,
  });
}

describe("multiple choice calls", { timeout: 60000 }, () => {
  it("saves the options with labels and uses the free Plus call", async () => {
    const ctx = await setUp();
    const callId = (await multiChoice(ctx)).result.id;
    const call = (await readDoc(`predictions/${callId}`)).fields;
    const options = call.options.arrayValue.values.map((v: { mapValue: { fields: Record<string, { stringValue?: string }> } }) => v.mapValue.fields);
    expect(options.map((o: Record<string, { stringValue?: string }>) => o.label.stringValue)).toEqual(["Jake", "Nobody"]);
    expect(options.map((o: Record<string, { stringValue?: string }>) => o.id.stringValue)).toEqual(["a", "b"]);
    expect(await userField(ctx.maya.uid, "freePlusCall")).toBe(callId);
  });

  it("checks the options on the server", async () => {
    const ctx = await setUp();
    await callFunction("buyPlus", ctx.maya.token, {});
    expect(await multiChoice(ctx, { options: [{ text: "Only one" }] })).toEqual({ error: "Give it 2 to 4 options" });
    expect(await multiChoice(ctx, { options: [{ uid: "stranger" }, { text: "Nobody" }] })).toEqual({ error: "A person option has to be in this arena" });
    expect(await multiChoice(ctx, { options: [{ uid: ctx.maya.uid }, { text: "Nobody" }] })).toEqual({ error: "You can't make a call about yourself" });
    expect(await multiChoice(ctx, { side: "c" })).toEqual({ error: "Pick your side" });
  });

  it("picks are option ids, and the winning option takes the pot", async () => {
    const ctx = await setUp();
    const callId = (await multiChoice(ctx)).result.id;
    expect(await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "yes", stake: 5 })).toEqual({ error: "Pick a side" });
    const sam = await newPlayer("Sam");
    await callFunction("joinArena", sam.token, { code: ctx.inviteCode });
    await callFunction("takeSide", sam.token, { predictionId: callId, side: "b", stake: 20 });
    await setDeadline(callId, Date.now() - 1000);
    expect(await callFunction("resolveCall", ctx.maya.token, { predictionId: callId, outcome: "b" })).toEqual({ result: { status: "resolved" } });
    expect(await tokensOf(sam.uid)).toBe(50 - 20 + 30);
  });

  it("a person option picking on the call is marked as on themselves", async () => {
    const ctx = await setUp();
    const callId = (await multiChoice(ctx)).result.id;
    await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "a", stake: 5 });
    expect((await readDoc(`predictions/${callId}/positions/${ctx.jake.uid}`)).fields.onSelf.booleanValue).toBe(true);
  });

  it("Push refunds everyone and gives the free Plus call back (and the old \"none\" still works)", async () => {
    for (const outcome of ["push", "none"]) {
      const ctx = await setUp();
      const callId = (await multiChoice(ctx)).result.id;
      await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "b", stake: 5 });
      await setDeadline(callId, Date.now() - 1000);
      expect(await callFunction("resolveCall", ctx.maya.token, { predictionId: callId, outcome })).toEqual({ result: { status: "resolved" } });
      expect((await readDoc(`predictions/${callId}`)).fields.outcome.stringValue).toBe("push");
      expect(await tokensOf(ctx.jake.uid)).toBe(50);
      expect(await userField(ctx.maya.uid, "freePlusCall")).toBe("unused");
    }
  });

  it("a dispute names the option, and a vote can overturn it to that option", async () => {
    const ctx = await setUp();
    const callId = (await multiChoice(ctx)).result.id;
    const sam = await newPlayer("Sam");
    await callFunction("joinArena", sam.token, { code: ctx.inviteCode });
    await callFunction("takeSide", ctx.jake.token, { predictionId: callId, side: "b", stake: 10 });
    await callFunction("takeSide", sam.token, { predictionId: callId, side: "b", stake: 10 });
    await setDeadline(callId, Date.now() - 1000);
    await callFunction("resolveCall", ctx.maya.token, { predictionId: callId, outcome: "a" });

    expect(await callFunction("disputeCall", ctx.jake.token, { predictionId: callId })).toEqual({ error: "Pick what really happened" });
    expect(await callFunction("disputeCall", ctx.jake.token, { predictionId: callId, side: "b" })).toEqual({ result: { status: "disputed" } });
    expect(await callFunction("voteOnDispute", sam.token, { predictionId: callId, side: "c" })).toEqual({ error: "Pick what really happened" });
    expect(await callFunction("voteOnDispute", sam.token, { predictionId: callId, side: "b" })).toEqual({ result: { status: "finished" } });
    const call = (await readDoc(`predictions/${callId}`)).fields;
    expect(call.outcome.stringValue).toBe("b");
    expect(call.disputeResult.stringValue).toBe("flipped");
    // jake and sam split maya's 10
    expect(await tokensOf(sam.uid)).toBe(50 - 10 + 15);
  });
});

// ---------- repeat calls ----------

async function setField(path: string, field: string, value: Record<string, unknown>) {
  await fetch(`${FIRESTORE}/${path}?updateMask.fieldPaths=${field}`, { method: "PATCH", headers: ADMIN, body: JSON.stringify({ fields: { [field]: value } }) });
}

describe("repeat calls", { timeout: 60000 }, () => {
  async function repeating(ctx: Awaited<ReturnType<typeof setUp>>) {
    await callFunction("buyPlus", ctx.maya.token, {});
    const made = await callFunction("createCall", ctx.maya.token, {
      arenaId: ctx.arenaId,
      text: "Jake hits the gym 4 times",
      subjectId: ctx.jake.uid,
      deadline: Date.now() + 3 * DAY,
      side: "no",
      stake: 10,
      repeat: true,
    });
    return made.result.id as string;
  }
  const openCalls = async (arenaId: string) =>
    (await listDocs("predictions")).filter((c) => c.arenaId === arenaId && c.status === "open");

  it("needs Plus, not just the free Plus call", async () => {
    const ctx = await setUp();
    const made = await callFunction("createCall", ctx.maya.token, {
      arenaId: ctx.arenaId, text: "Again", subjectLabel: "x", deadline: Date.now() + DAY, side: "yes", stake: 0, repeat: true,
    });
    expect(made).toEqual({ error: "Repeat calls need Plus" });
  });

  it("posts a fresh copy a week later with the creator's same pick at 0 tokens", async () => {
    const ctx = await setUp();
    const callId = await repeating(ctx);
    const first = (await readDoc(`predictions/${callId}`)).fields;
    expect(first.repeating.booleanValue).toBe(true);
    // pretend the next post time came
    await setField(`predictions/${callId}`, "repeatNextAt", { integerValue: String(Date.now() - 1000) });
    expect(await callFunction("runRepeats", ctx.maya.token, {})).toEqual({ result: { posted: 1 } });

    const copy = (await openCalls(ctx.arenaId)).find((c) => c.text === "Jake hits the gym 4 times" && c.id !== callId)!;
    expect(copy.repeating).toBe(true);
    expect(copy.deadline).toBe(Number(first.deadline.integerValue) + 7 * DAY);
    expect(copy.closesAt).toBe(Number(first.closesAt.integerValue) + 7 * DAY);
    const pick = (await readDoc(`predictions/${copy.id}/positions/${ctx.maya.uid}`)).fields;
    expect(pick.side.stringValue).toBe("no");
    expect(Number(pick.stake.integerValue)).toBe(0);
    // the old one hands the chain over, so running it again posts nothing
    expect((await readDoc(`predictions/${callId}`)).fields.repeating.booleanValue).toBe(false);
    expect(await callFunction("runRepeats", ctx.maya.token, {})).toEqual({ result: { posted: 0 } });
  });

  it("stops if the creator loses Plus", async () => {
    const ctx = await setUp();
    const callId = await repeating(ctx);
    await callFunction("buyPlus", ctx.maya.token, { on: false });
    expect((await readDoc(`predictions/${callId}`)).fields.repeating.booleanValue).toBe(false);
  });

  it("stops when the person it's about leaves, and the creator can turn it off", async () => {
    const ctx = await setUp();
    const callId = await repeating(ctx);
    expect(await callFunction("stopRepeat", ctx.jake.token, { predictionId: callId })).toEqual({
      error: "Only the person who made the call can stop it repeating",
    });
    expect(await callFunction("stopRepeat", ctx.maya.token, { predictionId: callId })).toEqual({ result: { ok: true } });
    expect((await readDoc(`predictions/${callId}`)).fields.repeating.booleanValue).toBe(false);

    const second = await repeating(ctx);
    await callFunction("leaveArena", ctx.jake.token, { arenaId: ctx.arenaId });
    expect((await readDoc(`predictions/${second}`)).fields.repeating.booleanValue).toBe(false);
  });
});

// ---------- the bell: rank gear unlocked ----------

describe("rank gear in the bell", { timeout: 60000 }, () => {
  it("reaching Champion for the first time unlocks the laurel, and only once", async () => {
    const ctx = await setUp();
    // jake is a Centurion just under Champion, with a best rank of Centurion
    await setRank(ctx.jake.uid, ctx.arenaId, 399, 3, false);
    await setUserFields(ctx.jake.uid, { peakRank: { integerValue: "3" } });
    await playOne(ctx, 50, "no"); // jake wins with a big stake
    expect((await rankOf(ctx.jake.uid, ctx.arenaId)).rankTier).toBe(4);
    expect(await userField(ctx.jake.uid, "peakRank")).toBe(4);
    const texts = (await listDocs(`users/${ctx.jake.uid}/notifications`)).filter((n) => n.type === "gear_unlocked").map((n) => n.text);
    expect(texts).toEqual(["You made Champion · The laurel is unlocked for your avatar"]);

    // dropping and climbing back doesn't say it again
    await setRank(ctx.jake.uid, ctx.arenaId, 399, 3, false);
    await playOne(ctx, 50, "no");
    expect((await listDocs(`users/${ctx.jake.uid}/notifications`)).filter((n) => n.type === "gear_unlocked")).toHaveLength(1);
  });
});

describe("settling early", { timeout: 30000 }, () => {
  it("the creator can settle before the deadline, and it's marked early", async () => {
    const { maya, jake, callId } = await setUp(); // deadline is a day away
    await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 10 });
    expect(await callFunction("resolveCall", jake.token, { predictionId: callId, outcome: "no" })).toEqual({
      error: "Only the person who made the call can settle it",
    });
    expect(await callFunction("resolveCall", maya.token, { predictionId: callId, outcome: "yes" })).toEqual({ result: { status: "resolved" } });
    const call = (await readDoc(`predictions/${callId}`)).fields;
    expect(call.status.stringValue).toBe("resolved");
    expect(call.settledEarly.booleanValue).toBe(true);
  });

  it("picks close the moment it's settled, so nobody can pick after", async () => {
    const { maya, jake, callId } = await setUp();
    const sam = await newPlayer("Sam");
    const arenaId = (await readDoc(`predictions/${callId}`)).fields.arenaId.stringValue;
    const code = (await readDoc(`arenas/${arenaId}`)).fields.inviteCode.stringValue;
    await callFunction("joinArena", sam.token, { code });
    await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 10 });
    await callFunction("resolveCall", maya.token, { predictionId: callId, outcome: "yes" });
    const before = await tokensOf(sam.uid);
    expect(await callFunction("takeSide", sam.token, { predictionId: callId, side: "yes", stake: 5 })).toEqual({ error: "This call isn't open anymore" });
    expect(await tokensOf(sam.uid)).toBe(before);
  });

  it("settled after the deadline isn't marked early", async () => {
    const { maya, jake, callId } = await setUp();
    await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 10 });
    await setDeadline(callId, Date.now() - 60 * 1000);
    await callFunction("resolveCall", maya.token, { predictionId: callId, outcome: "yes" });
    expect((await readDoc(`predictions/${callId}`)).fields.settledEarly).toBeUndefined();
  });
});

describe("push", { timeout: 60000 }, () => {
  it("nobody wins or loses: stakes back, no Glory or record change, and the chat says it was a push", async () => {
    const ctx = await setUp(); // maya backs YES with 10
    await callFunction("takeSide", ctx.jake.token, { predictionId: ctx.callId, side: "no", stake: 10 });
    const before = await userStats(ctx.jake.uid, ctx.arenaId);
    expect(await callFunction("resolveCall", ctx.maya.token, { predictionId: ctx.callId, outcome: "push" })).toEqual({ result: { status: "resolved" } });

    const call = (await readDoc(`predictions/${ctx.callId}`)).fields;
    expect(call.outcome.stringValue).toBe("push");
    expect(await tokensOf(ctx.maya.uid)).toBe(50);
    expect(await tokensOf(ctx.jake.uid)).toBe(50);
    const after = await userStats(ctx.jake.uid, ctx.arenaId);
    expect(after.glory).toBe(before.glory);
    expect(after.calls).toBe(before.calls);
    expect(after.rankTier).toBe(before.rankTier);
    const pick = (await readDoc(`predictions/${ctx.callId}/positions/${ctx.jake.uid}`)).fields;
    expect(pick.rankResult).toBeUndefined();

    const card = (await listDocs(`arenas/${ctx.arenaId}/messages`)).find((m) => m.kind === "settled" && m.callId === ctx.callId)!;
    expect(card.outcome).toBe("push");
    expect((await listDocs(`users/${ctx.jake.uid}/notifications`)).map((n) => n.text)).toContain("Push: It snows this weekend · your tokens are back");
  });

  it("a push can be disputed, and the vote can change it to the side the disputer names", async () => {
    const ctx = await setUp();
    const sam = await newPlayer("Sam");
    await callFunction("joinArena", sam.token, { code: ctx.inviteCode });
    await callFunction("takeSide", ctx.jake.token, { predictionId: ctx.callId, side: "no", stake: 10 });
    await callFunction("resolveCall", ctx.maya.token, { predictionId: ctx.callId, outcome: "push" });
    const jakeBefore = await userStats(ctx.jake.uid, ctx.arenaId);

    expect(await callFunction("disputeCall", ctx.jake.token, { predictionId: ctx.callId })).toEqual({ error: "Pick what really happened" });
    expect(await callFunction("disputeCall", ctx.jake.token, { predictionId: ctx.callId, side: "no" })).toEqual({ result: { status: "disputed" } });
    expect(await callFunction("voteOnDispute", sam.token, { predictionId: ctx.callId, side: "no" })).toEqual({ result: { status: "finished" } });

    const call = (await readDoc(`predictions/${ctx.callId}`)).fields;
    expect(call.outcome.stringValue).toBe("no");
    expect(call.disputeResult.stringValue).toBe("flipped");
    // like settling it NO in the first place: jake takes maya's 10, and wins 1.2 x 10 = 12 Glory
    expect(await tokensOf(ctx.jake.uid)).toBe(60);
    expect(await tokensOf(ctx.maya.uid)).toBe(40);
    const jakeAfter = await userStats(ctx.jake.uid, ctx.arenaId);
    expect(jakeAfter.glory).toBeCloseTo(jakeBefore.glory + 12, 5);
    expect(jakeAfter.calls).toBe(jakeBefore.calls + 1);
    expect(jakeAfter.wins).toBe(jakeBefore.wins + 1);
    expect(await userField(ctx.maya.uid, "overruled")).toBe(1);
  });

  it("a push the vote keeps stays a push", async () => {
    const ctx = await setUp();
    await callFunction("takeSide", ctx.jake.token, { predictionId: ctx.callId, side: "no", stake: 10 });
    await callFunction("resolveCall", ctx.maya.token, { predictionId: ctx.callId, outcome: "push" });
    // just the two of them: 1 to 1 is a tie, which keeps the creator's result
    expect(await callFunction("disputeCall", ctx.jake.token, { predictionId: ctx.callId, side: "no" })).toEqual({ result: { status: "finished" } });
    expect((await readDoc(`predictions/${ctx.callId}`)).fields.outcome.stringValue).toBe("push");
    expect(await tokensOf(ctx.jake.uid)).toBe(50);
  });
});

describe("punishments", { timeout: 60000 }, () => {
  const make = (ctx: Awaited<ReturnType<typeof setUp>>, punishment: string) =>
    callFunction("createCall", ctx.maya.token, {
      arenaId: ctx.arenaId,
      text: "Jake sleeps in",
      subjectId: ctx.jake.uid,
      deadline: Date.now() + DAY,
      side: "yes",
      stake: 0,
      punishment,
    });

  it("are Plus only", async () => {
    const ctx = await setUp();
    expect(await make(ctx, "Loser buys the pizza")).toEqual({ error: "Punishments need Plus" });
  });

  it("are saved on the call, checked for length, and show on the shared link preview", async () => {
    const ctx = await setUp();
    await callFunction("buyPlus", ctx.maya.token, {});
    expect(await make(ctx, "x".repeat(81))).toEqual({ error: "Keep the punishment under 80 characters" });
    const made = await make(ctx, "  Loser buys the pizza  ");
    const callId = made.result.id as string;
    expect((await readDoc(`predictions/${callId}`)).fields.punishment.stringValue).toBe("Loser buys the pizza");
    // the preview is rebuilt by a trigger, so give it a moment
    const preview = await waitFor(() => readDoc(`previews/${callId}`), (p) => !!p?.fields?.punishment);
    expect(preview.fields.punishment.stringValue).toBe("Loser buys the pizza");
  });

  it("an empty one is just left off", async () => {
    const ctx = await setUp();
    const made = await make(ctx, "   ");
    expect((await readDoc(`predictions/${made.result.id}`)).fields.punishment).toBeUndefined();
  });
});

describe("@ mentions", { timeout: 60000 }, () => {
  // a chat message, written straight to the database (the rules tests check what the app can write)
  async function postMessage(arenaId: string, fields: Record<string, unknown>) {
    const res = await fetch(`${FIRESTORE}/arenas/${arenaId}/messages`, { method: "POST", headers: ADMIN, body: JSON.stringify({ fields }) });
    return ((await res.json()).name as string).split("/").pop()!;
  }
  const text = (uid: string, body: string, mentions: string[]) => ({
    kind: { stringValue: "text" },
    uid: { stringValue: uid },
    text: { stringValue: body },
    createdAt: { timestampValue: new Date().toISOString() },
    mentions: { arrayValue: { values: mentions.map((m) => ({ stringValue: m })) } },
  });

  it("each mentioned member gets one bell notice that opens the arena's chat", async () => {
    const { arenaId, maya, jake } = await setUp();
    const id = await postMessage(arenaId, text(maya.uid, "@Jake you in tonight?", [jake.uid, jake.uid]));
    const notices = await waitFor(() => listDocs(`users/${jake.uid}/notifications`), (n) => n.some((x) => x.type === "mention"));
    const mention = notices.filter((n) => n.type === "mention");
    expect(mention).toHaveLength(1);
    expect(mention[0]).toMatchObject({ arenaId, text: 'Maya mentioned you in Third Floor: "@Jake you in tonight?"', read: false });
    expect(id).toBeTruthy();
  });

  it("never yourself, and never someone outside the arena", async () => {
    const { arenaId, maya } = await setUp();
    const stranger = await newPlayer("Stranger");
    await postMessage(arenaId, text(maya.uid, "@Maya @Stranger", [maya.uid, stranger.uid]));
    await new Promise((r) => setTimeout(r, 1500));
    expect((await listDocs(`users/${maya.uid}/notifications`)).filter((n) => n.type === "mention")).toEqual([]);
    expect((await listDocs(`users/${stranger.uid}/notifications`)).filter((n) => n.type === "mention")).toEqual([]);
  });

  it("deleting the message doesn't send anything again", async () => {
    const { arenaId, maya, jake } = await setUp();
    const id = await postMessage(arenaId, text(maya.uid, "@Jake hi", [jake.uid]));
    await waitFor(() => listDocs(`users/${jake.uid}/notifications`), (n) => n.some((x) => x.type === "mention"));
    await fetch(`${FIRESTORE}/arenas/${arenaId}/messages/${id}`, { method: "DELETE", headers: ADMIN });
    await new Promise((r) => setTimeout(r, 1500));
    expect((await listDocs(`users/${jake.uid}/notifications`)).filter((n) => n.type === "mention")).toHaveLength(1);
  });
});

describe("going past 200 tokens", { timeout: 30000 }, () => {
  it("winning a call can take you past 200 (only the daily tokens stop there)", async () => {
    const { maya, jake, callId, arenaId } = await setUp(); // maya backs YES with 10
    await fetch(`${FIRESTORE}/users/${jake.uid}?updateMask.fieldPaths=tokens`, {
      method: "PATCH",
      headers: ADMIN,
      body: JSON.stringify({ fields: { tokens: { integerValue: "195" } } }),
    });
    await callFunction("takeSide", jake.token, { predictionId: callId, side: "no", stake: 100 });
    const gloryBefore = (await userStats(jake.uid, arenaId)).glory;
    await callFunction("resolveCall", maya.token, { predictionId: callId, outcome: "no" });
    // 95 left, then his 100 back plus maya's 10
    expect(await tokensOf(jake.uid)).toBe(205);
    // and only the 10 he won off maya counts for Glory: 1.2 x 10 = 12, not 120
    expect((await userStats(jake.uid, arenaId)).glory).toBeCloseTo(gloryBefore + 12, 5);
    // and an ad on top still adds its 10
    expect(await callFunction("watchAd", jake.token, {})).toEqual({ result: { granted: 10 } });
    expect(await tokensOf(jake.uid)).toBe(215);
  });
});

describe("watching an ad for tokens (prototype)", { timeout: 30000 }, () => {
  it("gives 10 tokens once a day", async () => {
    const nora = await newPlayer("Nora");
    const before = await tokensOf(nora.uid);
    expect(await callFunction("watchAd", nora.token, {})).toEqual({ result: { granted: 10 } });
    expect(await tokensOf(nora.uid)).toBe(before + 10);
    expect(await callFunction("watchAd", nora.token, {})).toEqual({ error: "You already watched one today. Come back tomorrow" });
    expect(await tokensOf(nora.uid)).toBe(before + 10);
  });

  it("isn't capped at 200", async () => {
    const nora = await newPlayer("Nora");
    await fetch(`${FIRESTORE}/users/${nora.uid}?updateMask.fieldPaths=tokens`, {
      method: "PATCH",
      headers: ADMIN,
      body: JSON.stringify({ fields: { tokens: { integerValue: "250" } } }),
    });
    expect(await callFunction("watchAd", nora.token, {})).toEqual({ result: { granted: 10 } });
    expect(await tokensOf(nora.uid)).toBe(260);
  });

  it("needs you signed in", async () => {
    expect(await callFunction("watchAd", null, {})).toEqual({ error: "Sign in first" });
  });
});

// ---------- the one-time move to Glory per arena ----------

describe("the migration to Glory per arena", { timeout: 180000 }, () => {
  it("works everyone's stats out again from history, cleans up the old fields, and gives the same thing twice", async () => {
    const ctx = await setUp();
    await playOne(ctx, 20, "no"); // jake wins maya's 10: jake +12, maya −3
    await playOne(ctx, 50, "yes"); // maya wins 10 of jake's 50: maya +12, jake −15

    // make it look like before the move: stats that don't match history, and Glory on the
    // player record, the profile, and an old profile chart
    await setRank(ctx.jake.uid, ctx.arenaId, 999, 5, true);
    await fetch(`${FIRESTORE}/arenas/${ctx.arenaId}/members/${ctx.maya.uid}`, { method: "DELETE", headers: ADMIN });
    await setUserFields(ctx.jake.uid, { glory: { integerValue: "150" }, rankTier: { integerValue: "2" }, wins: { integerValue: "3" } });
    await fetch(`${FIRESTORE}/profiles/${ctx.jake.uid}?updateMask.fieldPaths=glory`, {
      method: "PATCH",
      headers: ADMIN,
      body: JSON.stringify({ fields: { glory: { integerValue: "150" } } }),
    });
    await fetch(`${FIRESTORE}/profiles/${ctx.jake.uid}/glory/old`, {
      method: "PATCH",
      headers: ADMIN,
      body: JSON.stringify({ fields: { at: { integerValue: "1" }, glory: { integerValue: "150" } } }),
    });

    const check = async () => {
      expect(await rankOf(ctx.jake.uid, ctx.arenaId)).toEqual({ glory: 97, rankTier: 1, onTheLine: true }); // a loss under 100 puts a Recruit on the line
      expect(await rankOf(ctx.maya.uid, ctx.arenaId)).toEqual({ glory: 109, rankTier: 1, onTheLine: false });
      const jake = (await readDoc(`arenas/${ctx.arenaId}/members/${ctx.jake.uid}`)).fields;
      expect([jake.wins, jake.calls, jake.streak, jake.bestWin].map((v) => Number(v.integerValue))).toEqual([1, 2, 0, 10]);
      const points = await listDocs(`arenas/${ctx.arenaId}/members/${ctx.jake.uid}/glory`);
      expect(points.map((p) => p.glory).sort()).toEqual([100, 112, 97].sort());

      // the old fields are gone, and the profile has nothing from any arena
      const user = (await readDoc(`users/${ctx.jake.uid}`)).fields;
      expect([user.glory, user.rankTier, user.wins, user.calls, user.onTheLine]).toEqual([undefined, undefined, undefined, undefined, undefined]);
      expect(Number(user.peakRank.integerValue)).toBe(1);
      expect(Number(user.tokens.integerValue)).toBeGreaterThan(0); // tokens untouched
      expect(Object.keys((await readDoc(`profiles/${ctx.jake.uid}`)).fields).sort()).toEqual(["avatar", "name", "peakRank", "uid"]);
      expect(await listDocs(`profiles/${ctx.jake.uid}/glory`)).toEqual([]);
    };

    const tokensBefore = [await tokensOf(ctx.jake.uid), await tokensOf(ctx.maya.uid)];
    const first = await callFunction("runMigration", ctx.maya.token, {});
    expect(first.result.arenas).toBeGreaterThan(0);
    await check();
    // running it again changes nothing
    await callFunction("runMigration", ctx.maya.token, {});
    await check();
    expect([await tokensOf(ctx.jake.uid), await tokensOf(ctx.maya.uid)]).toEqual(tokensBefore);
  });
});
