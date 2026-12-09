// checks that firestore.rules stops people from cheating and keeps arenas private,
// and that storage.rules keeps chat photos to the arena they were sent in.
// needs the firestore and storage emulators, so run it with: npm run test:rules
import { readFileSync } from "fs";
import { describe, it, beforeAll, beforeEach, afterAll } from "vitest";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  addDoc,
  arrayUnion,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  serverTimestamp,
  setLogLevel,
  updateDoc,
  where,
} from "firebase/firestore";

// the denied writes are supposed to fail, so don't print a warning for each one
setLogLevel("error");

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-colosseum",
    // no host or port: emulators:exec tells it where the emulators are
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
    storage: { rules: readFileSync("storage.rules", "utf8") },
  });
});

// two arenas: maya and jake are in "third", sam is alone in "roommates".
// each has one open call, and jake and sam have each picked a side on their arena's call
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const player = (uid: string, arenaIds: string[]) => ({ uid, glory: 100, tokens: 50, wins: 0, calls: 0, arenaIds });
    await setDoc(doc(db, "users/maya"), player("maya", ["third"]));
    await setDoc(doc(db, "users/jake"), player("jake", ["third"]));
    await setDoc(doc(db, "users/sam"), player("sam", ["roommates"]));
    await setDoc(doc(db, "arenas/third"), { id: "third", name: "Third Floor", memberIds: ["maya", "jake"], inviteCode: "abc" });
    await setDoc(doc(db, "arenas/roommates"), { id: "roommates", name: "Roommates", memberIds: ["sam"], inviteCode: "xyz" });
    await setDoc(doc(db, "predictions/p1"), { text: "Jake skips class", creatorId: "maya", status: "open", arenaId: "third" });
    await setDoc(doc(db, "predictions/p2"), { text: "Sam does laundry", creatorId: "sam", status: "open", arenaId: "roommates" });
    await setDoc(doc(db, "predictions/p1/positions/jake"), { uid: "jake", predictionId: "p1", arenaId: "third", side: "no", stake: 10 });
    await setDoc(doc(db, "predictions/p2/positions/sam"), { uid: "sam", predictionId: "p2", arenaId: "roommates", side: "yes", stake: 10 });
  });
});

afterAll(async () => {
  await env.cleanup();
});

// a database connection as if you were signed in as this person (or signed out)
const as = (uid: string) => env.authenticatedContext(uid).firestore();
const signedOut = () => env.unauthenticatedContext().firestore();

describe("users", () => {
  it("you can see yourself and the players in your arenas", async () => {
    await assertSucceeds(getDoc(doc(as("jake"), "users/maya")));
    await assertSucceeds(getDoc(doc(as("sam"), "users/sam")));
    // what the app asks for: everyone in your arenas
    await assertSucceeds(getDocs(query(collection(as("maya"), "users"), where("arenaIds", "array-contains-any", ["third"]))));
  });

  it("you can't see players who aren't in any of your arenas", async () => {
    await assertFails(getDoc(doc(as("maya"), "users/sam")));
    // a stranger who just signed in (no arenas) can't see anyone but themselves
    await assertFails(getDoc(doc(as("newbie"), "users/maya")));
  });

  it("you can't list every player, or another arena's players", async () => {
    await assertFails(getDocs(collection(as("maya"), "users")));
    await assertFails(getDocs(query(collection(as("maya"), "users"), where("arenaIds", "array-contains-any", ["roommates"]))));
    await assertFails(getDocs(query(collection(as("maya"), "users"), where("arenaIds", "array-contains-any", ["third", "roommates"]))));
  });

  it("signed out people can't see anything", async () => {
    await assertFails(getDoc(doc(signedOut(), "users/maya")));
  });

  it("you can't give yourself glory or tokens", async () => {
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { glory: 9999 }));
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { tokens: 9999 }));
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { wins: 50, calls: 50 }));
    // being overruled on a dispute is on your record, and you can't wipe it
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { overruled: 0, missedResolves: 0 }));
  });

  it("you can't change your own timezone or grant date to get extra daily tokens", async () => {
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { timeZone: "Pacific/Auckland" }));
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { lastGrantDate: "2000-01-01" }));
  });

  it("you can't promote yourself or get off the line", async () => {
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { rankTier: 5 }));
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { onTheLine: false }));
  });

  it("you can't get into an arena by adding it to your own list", async () => {
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { arenaIds: arrayUnion("roommates") }));
    // the daily tokens and the ad tokens only come through Cloud Functions
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { lastGrantDate: "2000-01-01" }));
    await assertFails(updateDoc(doc(as("maya"), "users/maya"), { lastAdDate: "2000-01-01", tokens: 60 }));
  });

  it("you can't make your own player record", async () => {
    await assertFails(setDoc(doc(as("newbie"), "users/newbie"), { uid: "newbie", glory: 9999, tokens: 9999, arenaIds: ["third"] }));
  });

  it("you can't mess with someone else's record", async () => {
    await assertFails(updateDoc(doc(as("jake"), "users/maya"), { glory: 100 }));
    await assertFails(deleteDoc(doc(as("jake"), "users/maya")));
  });

  it("you can't delete your own record to reset it", async () => {
    await assertFails(deleteDoc(doc(as("maya"), "users/maya")));
  });
});

describe("seen result screens", () => {
  it("you can mark a result as seen and read your own list", async () => {
    await assertSucceeds(setDoc(doc(as("maya"), "users/maya/seen/p1"), { seenAt: 1 }));
    await assertSucceeds(getDocs(collection(as("maya"), "users/maya/seen")));
  });

  it("you can't read or write someone else's", async () => {
    await assertFails(setDoc(doc(as("jake"), "users/maya/seen/p1"), { seenAt: 1 }));
    await assertFails(getDocs(collection(as("jake"), "users/maya/seen")));
    await assertFails(getDocs(collection(signedOut(), "users/maya/seen")));
  });
});

describe("arenas", () => {
  it("members can see their arena", async () => {
    await assertSucceeds(getDoc(doc(as("jake"), "arenas/third")));
  });

  it("you can't see an arena you're not in", async () => {
    await assertFails(getDoc(doc(as("sam"), "arenas/third")));
    await assertFails(getDoc(doc(signedOut(), "arenas/third")));
  });

  it("you can list the arenas you're in", async () => {
    await assertSucceeds(getDocs(query(collection(as("maya"), "arenas"), where("memberIds", "array-contains", "maya"))));
  });

  it("you can't list arenas you're not in", async () => {
    await assertFails(getDocs(query(collection(as("sam"), "arenas"), where("memberIds", "array-contains", "maya"))));
    await assertFails(getDocs(collection(as("sam"), "arenas")));
  });

  it("you can't add yourself to an arena or make one directly", async () => {
    await assertFails(updateDoc(doc(as("sam"), "arenas/third"), { memberIds: arrayUnion("sam") }));
    await assertFails(setDoc(doc(as("sam"), "arenas/mine"), { name: "Mine", memberIds: ["sam"], inviteCode: "q" }));
  });

  it("you can't remove someone or take over an arena directly", async () => {
    await assertFails(updateDoc(doc(as("maya"), "arenas/third"), { memberIds: ["maya"] }));
    await assertFails(updateDoc(doc(as("jake"), "arenas/third"), { ownerId: "jake" }));
  });

  it("members can't rename the arena or change its invite code directly", async () => {
    await assertFails(updateDoc(doc(as("maya"), "arenas/third"), { name: "Maya's" }));
    await assertFails(updateDoc(doc(as("maya"), "arenas/third"), { inviteCode: "new" }));
  });
});

describe("predictions", () => {
  it("members can see calls in their arena", async () => {
    await assertSucceeds(getDoc(doc(as("jake"), "predictions/p1")));
  });

  it("you can't see a call in an arena you're not in", async () => {
    await assertFails(getDoc(doc(as("sam"), "predictions/p1")));
  });

  it("signed out people can't see calls", async () => {
    await assertFails(getDoc(doc(signedOut(), "predictions/p1")));
  });

  it("home can load open calls from all your arenas at once", async () => {
    const q = query(collection(as("maya"), "predictions"), where("arenaId", "in", ["third"]), where("status", "==", "open"));
    await assertSucceeds(getDocs(q));
  });

  it("you can't sneak another arena into that list", async () => {
    const q = query(collection(as("maya"), "predictions"), where("arenaId", "in", ["third", "roommates"]));
    await assertFails(getDocs(q));
  });

  it("you can't load calls without saying which arenas", async () => {
    await assertFails(getDocs(query(collection(as("maya"), "predictions"), where("status", "==", "open"))));
    await assertFails(getDocs(collection(as("maya"), "predictions")));
  });

  it("you can't make a call directly, it has to go through the server", async () => {
    await assertFails(setDoc(doc(as("maya"), "predictions/p3"), { text: "hi", creatorId: "maya", status: "open", arenaId: "third" }));
  });

  it("not even the creator can edit or delete a call directly", async () => {
    await assertFails(updateDoc(doc(as("maya"), "predictions/p1"), { status: "resolved", outcome: "yes" }));
    await assertFails(deleteDoc(doc(as("maya"), "predictions/p1")));
  });

  it("nobody can add or change a call's punishment from the app (only createCall sets it, checked there)", async () => {
    await assertFails(updateDoc(doc(as("maya"), "predictions/p1"), { punishment: "Jake does 100 pushups" }));
    await assertFails(setDoc(doc(as("maya"), "predictions/p9"), { text: "hi", creatorId: "maya", status: "open", arenaId: "third", punishment: "x" }));
  });

  it("nobody can change when picks close, or mark a pick as on yourself, from the app", async () => {
    await assertFails(updateDoc(doc(as("maya"), "predictions/p1"), { closesAt: Date.now() + 999999 }));
    await assertFails(updateDoc(doc(as("jake"), "predictions/p1/positions/jake"), { onSelf: true }));
  });

  it("disputes and votes go through the server too, nobody can stuff the ballot", async () => {
    await assertFails(updateDoc(doc(as("maya"), "predictions/p1"), { status: "disputed", disputedAt: Date.now() }));
    await assertFails(updateDoc(doc(as("maya"), "predictions/p1"), { "votes.maya": "yes" }));
  });

  it("you can't move a call into another arena", async () => {
    await assertFails(updateDoc(doc(as("maya"), "predictions/p1"), { arenaId: "roommates" }));
  });
});

describe("positions", () => {
  it("members can see who picked which side", async () => {
    await assertSucceeds(getDoc(doc(as("maya"), "predictions/p1/positions/jake")));
    await assertSucceeds(getDocs(collection(as("maya"), "predictions/p1/positions")));
  });

  it("you can't see sides on a call in an arena you're not in", async () => {
    await assertFails(getDoc(doc(as("sam"), "predictions/p1/positions/jake")));
    await assertFails(getDocs(collection(as("sam"), "predictions/p1/positions")));
  });

  it("you can find all your own positions across calls", async () => {
    await assertSucceeds(getDocs(query(collectionGroup(as("jake"), "positions"), where("uid", "==", "jake"))));
  });

  it("you can't search for someone else's positions across calls", async () => {
    await assertFails(getDocs(query(collectionGroup(as("sam"), "positions"), where("uid", "==", "jake"))));
    await assertFails(getDocs(collectionGroup(as("sam"), "positions")));
  });

  it("signed out people can't see positions", async () => {
    await assertFails(getDoc(doc(signedOut(), "predictions/p1/positions/jake")));
  });

  it("you can't pick a side directly and skip paying tokens", async () => {
    await assertFails(
      setDoc(doc(as("maya"), "predictions/p1/positions/maya"), { uid: "maya", predictionId: "p1", arenaId: "third", side: "yes", stake: 10 })
    );
  });

  it("you can't sneak in a pick after picks close by writing to Firestore yourself", async () => {
    // posted 2 days ago, deadline tomorrow, so picks closed half a day ago
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "predictions/late"), {
        text: "Late call",
        creatorId: "maya",
        status: "open",
        arenaId: "third",
        createdAt: now - 2 * day,
        deadline: now + day,
      });
    });
    await assertFails(
      setDoc(doc(as("jake"), "predictions/late/positions/jake"), {
        uid: "jake",
        predictionId: "late",
        arenaId: "third",
        side: "no",
        stake: 10,
        createdAt: now,
      })
    );
  });

  it("you can't switch sides or change your stake", async () => {
    await assertFails(updateDoc(doc(as("jake"), "predictions/p1/positions/jake"), { side: "yes" }));
    await assertFails(updateDoc(doc(as("jake"), "predictions/p1/positions/jake"), { stake: 1 }));
  });

  it("you can't delete your position to get out of it", async () => {
    await assertFails(deleteDoc(doc(as("jake"), "predictions/p1/positions/jake")));
  });
});

describe("reactions on calls", () => {
  const reaction = (uid: string, type: string) => ({ uid, type, createdAt: serverTimestamp() });

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "predictions/p1/reactions/jake_fire"), { uid: "jake", type: "fire", createdAt: new Date() });
      // a call the person it was about took down (the text gets wiped)
      await setDoc(doc(db, "predictions/gone"), { text: "", creatorId: "maya", status: "void", arenaId: "third" });
    });
  });

  it("members can add and remove their own, one of each", async () => {
    await assertSucceeds(setDoc(doc(as("maya"), "predictions/p1/reactions/maya_fire"), reaction("maya", "fire")));
    await assertSucceeds(setDoc(doc(as("maya"), "predictions/p1/reactions/maya_noshot"), reaction("maya", "noshot")));
    await assertSucceeds(deleteDoc(doc(as("maya"), "predictions/p1/reactions/maya_fire")));
    await assertSucceeds(getDocs(collection(as("maya"), "predictions/p1/reactions")));
  });

  it("nobody can add or remove someone else's", async () => {
    await assertFails(setDoc(doc(as("maya"), "predictions/p1/reactions/jake_cap"), reaction("jake", "cap")));
    await assertFails(setDoc(doc(as("maya"), "predictions/p1/reactions/maya_cap"), reaction("jake", "cap")));
    await assertFails(deleteDoc(doc(as("maya"), "predictions/p1/reactions/jake_fire")));
  });

  it("only the set, saved under the right id, with nothing extra", async () => {
    await assertFails(setDoc(doc(as("maya"), "predictions/p1/reactions/maya_poop"), reaction("maya", "poop")));
    await assertFails(setDoc(doc(as("maya"), "predictions/p1/reactions/maya_fire"), reaction("maya", "skull")));
    await assertFails(setDoc(doc(as("maya"), "predictions/p1/reactions/maya_fire"), { ...reaction("maya", "fire"), glory: 999 }));
    await assertFails(setDoc(doc(as("maya"), "predictions/p1/reactions/maya_fire"), { uid: "maya", type: "fire", createdAt: new Date(2000, 0, 1) }));
  });

  it("people outside the arena can't see or add any", async () => {
    await assertFails(getDocs(collection(as("sam"), "predictions/p1/reactions")));
    await assertFails(setDoc(doc(as("sam"), "predictions/p1/reactions/sam_fire"), reaction("sam", "fire")));
  });

  it("nobody can react on a call the subject took down", async () => {
    await assertFails(setDoc(doc(as("maya"), "predictions/gone/reactions/maya_fire"), reaction("maya", "fire")));
  });

  it("the old trash talk thread is closed to anything new", async () => {
    await assertFails(setDoc(doc(as("maya"), "predictions/p1/comments/c9"), { uid: "maya", text: "hi", createdAt: serverTimestamp(), edited: false }));
  });
});

describe("arena chat", () => {
  const message = (uid: string, text: string) => ({ kind: "text", uid, text, createdAt: serverTimestamp() });
  const gif = {
    id: "abc123",
    url: "https://media2.giphy.com/media/abc123/200w.webp",
    still: "https://media2.giphy.com/media/abc123/200w_s.gif",
    width: 200,
    height: 150,
    title: "cat falls off couch",
  };
  const gifMessage = (uid: string, g: object = gif) => ({ kind: "gif", uid, gif: g, createdAt: serverTimestamp() });

  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "arenas/third/messages/m1"), { kind: "text", uid: "jake", text: "who's in", createdAt: new Date() });
      await setDoc(doc(db, "arenas/third/messages/card1"), { kind: "call", uid: "maya", callId: "p1", createdAt: new Date() });
      await setDoc(doc(db, "arenas/third/messages/g1"), { kind: "gif", uid: "jake", gif, createdAt: new Date() });
    });
  });

  it("members can read and send, as themselves", async () => {
    await assertSucceeds(getDocs(collection(as("maya"), "arenas/third/messages")));
    await assertSucceeds(addDoc(collection(as("maya"), "arenas/third/messages"), message("maya", "me")));
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), message("jake", "I'm Jake")));
  });

  it("a message can @mention people in the arena, never yourself or outsiders", async () => {
    const send = (mentions: unknown) => addDoc(collection(as("maya"), "arenas/third/messages"), { ...message("maya", "@Jake you in?"), mentions });
    await assertSucceeds(send(["jake"]));
    await assertFails(send(["maya"])); // yourself
    await assertFails(send(["sam"])); // not in this arena
    await assertFails(send(["jake", "sam"]));
    await assertFails(send([])); // leave it off instead of an empty list
    await assertFails(send("jake")); // has to be a list
  });

  it("people outside the arena can't read or send", async () => {
    await assertFails(getDocs(collection(as("sam"), "arenas/third/messages")));
    await assertFails(addDoc(collection(as("sam"), "arenas/third/messages"), message("sam", "let me in")));
    await assertFails(getDocs(collection(signedOut(), "arenas/third/messages")));
  });

  it("a message is 1 to 500 characters, at the server's time", async () => {
    await assertSucceeds(addDoc(collection(as("maya"), "arenas/third/messages"), message("maya", "x".repeat(500))));
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), message("maya", "x".repeat(501))));
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), message("maya", "")));
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), { kind: "text", uid: "maya", text: "hi", createdAt: new Date(2000, 0, 1) }));
  });

  // GIFs are Plus only: maya has Plus for these, jake doesn't
  const giveMayaPlus = () => env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "users/maya"), { plusOwned: true }));

  it("GIFs are Plus only", async () => {
    await assertFails(addDoc(collection(as("jake"), "arenas/third/messages"), gifMessage("jake")));
    await giveMayaPlus();
    await assertSucceeds(addDoc(collection(as("maya"), "arenas/third/messages"), gifMessage("maya")));
    // GIFs sent before stay visible to everyone in the arena, Plus or not
    await assertSucceeds(getDoc(doc(as("jake"), "arenas/third/messages/g1")));
  });

  it("members can send a GIF from GIPHY, as themselves", async () => {
    await giveMayaPlus();
    await assertSucceeds(addDoc(collection(as("maya"), "arenas/third/messages"), gifMessage("maya")));
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), gifMessage("jake")));
    await assertFails(addDoc(collection(as("sam"), "arenas/third/messages"), gifMessage("sam")));
  });

  it("a GIF has to be a GIPHY link, with nothing extra", async () => {
    await giveMayaPlus();
    const send = (g: object) => addDoc(collection(as("maya"), "arenas/third/messages"), gifMessage("maya", g));
    await assertFails(send({ ...gif, url: "https://evil.com/x.gif" }));
    await assertFails(send({ ...gif, url: "https://media.giphy.com.evil.com/x.gif" }));
    await assertFails(send({ ...gif, still: "http://media.giphy.com/media/x/s.gif" }));
    await assertFails(send({ ...gif, width: 0 }));
    await assertFails(send({ ...gif, height: "150" }));
    await assertFails(send({ ...gif, tokens: 999 }));
    const { title, ...noTitle } = gif;
    await assertFails(send(noTitle));
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), { ...gifMessage("maya"), text: "hi" }));
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), { kind: "gif", uid: "maya", gif, createdAt: new Date(2000, 0, 1) }));
  });

  it("members can send a photo from their own folder in this arena", async () => {
    const photo = (path: string) => ({ kind: "photo", uid: "maya", photo: { path, width: 1600, height: 1200 }, createdAt: serverTimestamp() });
    const send = (m: object) => addDoc(collection(as("maya"), "arenas/third/messages"), m);
    await assertSucceeds(send(photo("chat/third/maya/abc-123.jpg")));
    await assertFails(send(photo("chat/third/jake/abc-123.jpg"))); // someone else's photo
    await assertFails(send(photo("chat/roommates/maya/abc-123.jpg"))); // another arena's
    await assertFails(send(photo("chat/third/maya/../jake/abc.jpg")));
    await assertFails(send(photo("chat/third/maya/abc.png")));
    await assertFails(send({ ...photo("chat/third/maya/abc.jpg"), photo: { path: "chat/third/maya/abc.jpg", width: 4000, height: 1200 } }));
    await assertFails(send({ ...photo("chat/third/maya/abc.jpg"), text: "hi" }));
  });

  it("you can delete your own GIF, not someone else's", async () => {
    await assertFails(deleteDoc(doc(as("maya"), "arenas/third/messages/g1")));
    await assertSucceeds(deleteDoc(doc(as("jake"), "arenas/third/messages/g1")));
  });

  it("nobody can post the app's cards themselves", async () => {
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), { kind: "settled", uid: "maya", callId: "p1", createdAt: serverTimestamp() }));
    await assertFails(addDoc(collection(as("maya"), "arenas/third/messages"), { ...message("maya", "hi"), callId: "p1" }));
  });

  it("you can delete your own messages, not someone else's or a card, and nobody edits", async () => {
    await assertFails(deleteDoc(doc(as("maya"), "arenas/third/messages/m1")));
    await assertFails(deleteDoc(doc(as("maya"), "arenas/third/messages/card1")));
    await assertFails(updateDoc(doc(as("jake"), "arenas/third/messages/m1"), { text: "edited" }));
    await assertSucceeds(deleteDoc(doc(as("jake"), "arenas/third/messages/m1")));
  });

  it("reactions on messages: members, your own only", async () => {
    const r = { uid: "maya", type: "laugh", createdAt: serverTimestamp() };
    await assertSucceeds(setDoc(doc(as("maya"), "arenas/third/messages/m1/reactions/maya_laugh"), r));
    await assertFails(setDoc(doc(as("maya"), "arenas/third/messages/m1/reactions/jake_laugh"), { ...r, uid: "jake" }));
    await assertFails(setDoc(doc(as("sam"), "arenas/third/messages/m1/reactions/sam_laugh"), { ...r, uid: "sam" }));
    await assertSucceeds(deleteDoc(doc(as("maya"), "arenas/third/messages/m1/reactions/maya_laugh")));
  });

  it("you can save when you last read an arena's chat, only yours", async () => {
    await assertSucceeds(setDoc(doc(as("maya"), "users/maya/chatReads/third"), { readAt: serverTimestamp() }));
    await assertFails(setDoc(doc(as("maya"), "users/maya/chatReads/third"), { readAt: serverTimestamp(), tokens: 999 }));
    await assertFails(setDoc(doc(as("jake"), "users/maya/chatReads/third"), { readAt: serverTimestamp() }));
    await assertFails(getDoc(doc(as("jake"), "users/maya/chatReads/third")));
  });
});

describe("public previews of shared calls", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "previews/p1"), { arenaName: "Third Floor", text: "Jake skips class" });
    });
  });

  it("a signed-out person can read a call's preview, but not the call itself", async () => {
    await assertSucceeds(getDoc(doc(signedOut(), "previews/p1")));
    await assertFails(getDoc(doc(signedOut(), "predictions/p1")));
    await assertFails(getDocs(collection(signedOut(), "predictions/p1/positions")));
    await assertFails(getDocs(collection(signedOut(), "predictions/p1/comments")));
  });

  it("nobody can list every preview to go looking for calls", async () => {
    await assertFails(getDocs(collection(signedOut(), "previews")));
    await assertFails(getDocs(collection(as("maya"), "previews")));
  });

  it("only Cloud Functions write previews", async () => {
    await assertFails(setDoc(doc(signedOut(), "previews/p2"), { arenaName: "Fake", text: "made up" }));
    await assertFails(setDoc(doc(as("maya"), "previews/p1"), { arenaName: "Third Floor", text: "edited" }));
    await assertFails(deleteDoc(doc(as("maya"), "previews/p1")));
  });
});

describe("someone else's Record", () => {
  // maya and jake share "third". sam is only in "roommates". sam has a public profile
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "profiles/sam"), { uid: "sam", name: "Sam", avatar: null, peakRank: 2 });
      // an old Glory chart from before Glory was per arena (the migration removes these)
      await setDoc(doc(db, "profiles/sam/glory/g1"), { at: 1, glory: 140 });
    });
  });

  it("you can see someone's picks in the arenas you share with them", async () => {
    const jakesPicks = query(collectionGroup(as("maya"), "positions"), where("uid", "==", "jake"), where("arenaId", "in", ["third"]));
    await assertSucceeds(getDocs(jakesPicks));
  });

  it("you can't see their picks in arenas you don't share", async () => {
    // asking for everything of sam's, or for sam's arena by name, both get turned down
    await assertFails(getDocs(query(collectionGroup(as("maya"), "positions"), where("uid", "==", "sam"))));
    await assertFails(getDocs(query(collectionGroup(as("maya"), "positions"), where("uid", "==", "sam"), where("arenaId", "in", ["roommates"]))));
    await assertFails(getDoc(doc(as("maya"), "predictions/p2/positions/sam")));
  });

  it("you can always see all of your own", async () => {
    await assertSucceeds(getDocs(query(collectionGroup(as("sam"), "positions"), where("uid", "==", "sam"))));
  });

  it("anyone signed in sees a player's profile, even with no arena in common, but no Glory chart there", async () => {
    await assertSucceeds(getDoc(doc(as("maya"), "profiles/sam")));
    await assertFails(getDocs(collection(as("maya"), "profiles/sam/glory")));
    await assertFails(getDoc(doc(signedOut(), "profiles/sam")));
    // but not their full player record
    await assertFails(getDoc(doc(as("maya"), "users/sam")));
  });

  it("nobody can write a profile from the app", async () => {
    await assertFails(setDoc(doc(as("sam"), "profiles/sam"), { uid: "sam", peakRank: 5 }));
    await assertFails(setDoc(doc(as("sam"), "profiles/sam/glory/g2"), { at: 2, glory: 9999 }));
  });
});

describe("Glory and rank per arena", () => {
  // maya and jake are in "third", sam is in "roommates". sam used to be in "third" and left
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const stats = (uid: string, arenaId: string, extra = {}) => ({ uid, arenaId, glory: 100, rankTier: 1, onTheLine: false, wins: 0, calls: 0, bestWin: 0, streak: 0, joinedAt: 1, ...extra });
      await setDoc(doc(db, "arenas/third/members/maya"), stats("maya", "third"));
      await setDoc(doc(db, "arenas/third/members/jake"), stats("jake", "third"));
      await setDoc(doc(db, "arenas/third/members/sam"), stats("sam", "third", { left: true }));
      await setDoc(doc(db, "arenas/third/members/jake/glory/start"), { at: 1, glory: 100 });
      await setDoc(doc(db, "arenas/roommates/members/sam"), stats("sam", "roommates"));
      await setDoc(doc(db, "arenas/roommates/members/sam/glory/start"), { at: 1, glory: 100 });
    });
  });

  it("an arena's members can see everyone's stats and Glory chart there", async () => {
    await assertSucceeds(getDoc(doc(as("maya"), "arenas/third/members/jake")));
    await assertSucceeds(getDocs(collection(as("maya"), "arenas/third/members"))); // the leaderboard
    await assertSucceeds(getDocs(collection(as("maya"), "arenas/third/members/jake/glory")));
    await assertSucceeds(getDoc(doc(as("jake"), "arenas/third/members/jake")));
  });

  it("people outside the arena can't, even someone who used to be in it", async () => {
    await assertFails(getDoc(doc(as("maya"), "arenas/roommates/members/sam")));
    await assertFails(getDocs(collection(as("maya"), "arenas/roommates/members")));
    await assertFails(getDocs(collection(as("maya"), "arenas/roommates/members/sam/glory")));
    // sam left "third", so his own old stats there are closed to him too
    await assertFails(getDoc(doc(as("sam"), "arenas/third/members/sam")));
    await assertFails(getDocs(collection(as("sam"), "arenas/third/members")));
    await assertFails(getDoc(doc(signedOut(), "arenas/third/members/jake")));
  });

  it("nobody can write them from the app, not even their own", async () => {
    await assertFails(setDoc(doc(as("jake"), "arenas/third/members/jake"), { uid: "jake", glory: 9999 }));
    await assertFails(updateDoc(doc(as("jake"), "arenas/third/members/jake"), { glory: 9999 }));
    await assertFails(updateDoc(doc(as("maya"), "arenas/third/members/jake"), { glory: 0 }));
    await assertFails(deleteDoc(doc(as("jake"), "arenas/third/members/jake")));
    await assertFails(setDoc(doc(as("jake"), "arenas/third/members/jake/glory/x"), { at: 2, glory: 9999 }));
    await assertFails(setDoc(doc(as("sam"), "arenas/roommates/members/sam"), { uid: "sam", glory: 9999, rankTier: 5 }));
  });
});

describe("the bell", () => {
  beforeEach(async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(doc(db, "users/maya/notifications/n1"), { type: "settled", text: "Called it", callId: "p1", at: 1, read: false });
      await setDoc(doc(db, "announcements/a1"), { text: "Welcome to Colosseum", at: 1 });
    });
  });

  it("you can read your own bell and mark things read, nothing else", async () => {
    await assertSucceeds(getDocs(collection(as("maya"), "users/maya/notifications")));
    await assertSucceeds(updateDoc(doc(as("maya"), "users/maya/notifications/n1"), { read: true }));
    await assertFails(updateDoc(doc(as("maya"), "users/maya/notifications/n1"), { text: "You won everything" }));
    await assertFails(setDoc(doc(as("maya"), "users/maya/notifications/n2"), { type: "tokens", text: "+999 tokens", callId: null, at: 2, read: false }));
    await assertFails(deleteDoc(doc(as("maya"), "users/maya/notifications/n1")));
  });

  it("nobody can read or touch someone else's bell", async () => {
    await assertFails(getDocs(collection(as("jake"), "users/maya/notifications")));
    await assertFails(updateDoc(doc(as("jake"), "users/maya/notifications/n1"), { read: true }));
    await assertFails(setDoc(doc(as("jake"), "users/maya/bell/state"), { announcementsReadAt: 5 }));
  });

  it("you can save when you last read the announcements, and only that", async () => {
    await assertSucceeds(setDoc(doc(as("maya"), "users/maya/bell/state"), { announcementsReadAt: 5 }));
    await assertFails(setDoc(doc(as("maya"), "users/maya/bell/state"), { announcementsReadAt: 5, tokens: 999 }));
    await assertFails(setDoc(doc(as("maya"), "users/maya/bell/other"), { announcementsReadAt: 5 }));
  });

  it("everyone signed in reads announcements, nobody writes them from the app", async () => {
    await assertSucceeds(getDocs(collection(as("jake"), "announcements")));
    await assertFails(getDocs(collection(signedOut(), "announcements")));
    await assertFails(setDoc(doc(as("maya"), "announcements/a2"), { text: "fake news", at: 2 }));
  });
});

describe("everything else", () => {
  it("is locked until we build it", async () => {
    await assertFails(setDoc(doc(as("maya"), "groups/g1"), { name: "hi" }));
    await assertFails(getDoc(doc(as("maya"), "groups/g1")));
  });
});

describe("chat photos in storage", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  const upload = (uid: string, path: string, contentType = "image/jpeg") =>
    env.authenticatedContext(uid).storage().ref(path).put(jpeg, { contentType }).then(); // .then() makes it a plain promise

  beforeEach(async () => {
    await env.clearStorage();
    await env.withSecurityRulesDisabled(async (ctx) => {
      await ctx.storage().ref("chat/third/jake/sent.jpg").put(jpeg, { contentType: "image/jpeg" });
    });
  });

  it("members can upload to their own folder in the arena, as a JPEG", async () => {
    await assertSucceeds(upload("maya", "chat/third/maya/new-1.jpg"));
    await assertFails(upload("maya", "chat/third/jake/new-1.jpg"));
    await assertFails(upload("sam", "chat/third/sam/new-1.jpg")); // not in the arena
    await assertFails(upload("maya", "chat/third/maya/new-1.png", "image/png"));
    await assertFails(upload("maya", "chat/third/maya/new-1.jpg", "text/html"));
    await assertFails(env.unauthenticatedContext().storage().ref("chat/third/maya/new-2.jpg").put(jpeg, { contentType: "image/jpeg" }).then());
  });

  it("only the arena's members can see a photo", async () => {
    await assertSucceeds(env.authenticatedContext("maya").storage().ref("chat/third/jake/sent.jpg").getDownloadURL());
    await assertFails(env.authenticatedContext("sam").storage().ref("chat/third/jake/sent.jpg").getDownloadURL());
    await assertFails(env.unauthenticatedContext().storage().ref("chat/third/jake/sent.jpg").getDownloadURL());
  });

  it("only the person who sent it can delete it, and nothing else goes in storage", async () => {
    await assertFails(env.authenticatedContext("maya").storage().ref("chat/third/jake/sent.jpg").delete());
    await assertSucceeds(env.authenticatedContext("jake").storage().ref("chat/third/jake/sent.jpg").delete());
    await assertFails(upload("maya", "avatars/maya.jpg"));
  });
});

describe("Plus taunts and emotes in chat", () => {
  const send = (uid: string, kind: string, text: string) =>
    addDoc(collection(as(uid), "arenas/third/messages"), { kind, uid, text, createdAt: serverTimestamp() });

  beforeEach(async () => {
    // maya has Plus, jake doesn't
    await env.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), "users/maya"), { plusOwned: true });
    });
  });

  it("Plus players can send taunts and emotes from the fixed lists", async () => {
    await assertSucceeds(send("maya", "taunt", "bowdown"));
    await assertSucceeds(send("maya", "emote", "goat"));
  });

  it("only from the lists", async () => {
    await assertFails(send("maya", "taunt", "YOU STINK"));
    await assertFails(send("maya", "emote", "💩"));
    await assertFails(send("maya", "emote", "bowdown"));
  });

  it("free players can't send them", async () => {
    await assertFails(send("jake", "taunt", "bowdown"));
    await assertFails(send("jake", "emote", "crown"));
    await assertSucceeds(send("jake", "text", "gg"));
  });

  it("nobody can give themselves Plus", async () => {
    await assertFails(updateDoc(doc(as("jake"), "users/jake"), { plusOwned: true }));
  });

  it("you can delete your own taunt", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), "arenas/third/messages/t1"), { kind: "taunt", uid: "maya", text: "gg", createdAt: new Date() });
    });
    await assertFails(deleteDoc(doc(as("jake"), "arenas/third/messages/t1")));
    await assertSucceeds(deleteDoc(doc(as("maya"), "arenas/third/messages/t1")));
  });
});
