"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { onAuthStateChanged, signOut, User as AuthUser } from "firebase/auth";
import { collection, collectionGroup, doc, DocumentSnapshot, getDocs, limit, onSnapshot, orderBy, query, QueryDocumentSnapshot, startAfter, Timestamp, where } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { auth, db, functions } from "@/firebase";
import { Announcement, Arena, ArenaGloryPoint, ArenaMember, BellNotification, ChatMessage, Position, Prediction, Profile, Reaction, User } from "@/lib/types";

// errors that mean the saved sign-in is dead (the account is gone, or the session was revoked).
// Firebase keeps the user "signed in" anyway, so every read fails until we sign out ourselves.
// on the emulators this happens after a restart, since that wipes every account
const DEAD_SESSION = ["auth/invalid-refresh-token", "auth/user-token-expired", "auth/user-not-found", "auth/user-disabled"];

const REFERRER_KEY = "colosseum.referrer";

// who's signed in. also makes sure their player record exists, and picks up today's tokens
export function useAuthUser() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupError, setSetupError] = useState("");
  const [ready, setReady] = useState(false); // their player record is set up, so arena stuff can start

  useEffect(() => {
    // an invite link carries who shared it (?r=uid). keep it through sign in (which can leave the
    // page) so a brand new account counts as their friend. the server only counts new accounts
    const from = new URLSearchParams(window.location.search).get("r");
    if (from) localStorage.setItem(REFERRER_KEY, from);

    return onAuthStateChanged(auth, (u) => {
      setAuthUser(u);
      setLoading(false);
      setReady(false);
      if (u) {
        // check the saved sign-in still works before using it. if it's dead, sign out so they
        // see the sign in button instead of a home screen where nothing loads
        u.getIdToken(true)
          .then(() => {
            // the phone's timezone decides when their day starts. the server double checks it
            const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
            const referrer = localStorage.getItem(REFERRER_KEY) ?? undefined;
            return httpsCallable<{ timeZone: string; referrer?: string }, { ok: boolean }>(functions, "ensureUser")({ timeZone, referrer })
              .then(() => localStorage.removeItem(REFERRER_KEY))
              .catch(() => setSetupError("Couldn't set up your account. Try again."))
              .finally(() => setReady(true));
          })
          .catch((err) => {
            if (DEAD_SESSION.includes((err as { code?: string }).code ?? "")) signOut(auth);
            else setSetupError("Couldn't reach the server. Check your connection and try again.");
          });
      }
    });
  }, []);

  return { authUser, loading, setupError, ready };
}

// you and everyone who shares an arena with you, for names and faces. arena pages filter it
// down to their members. the rules only let you read players in your arenas, so this asks for
// exactly those (array-contains-any takes up to 30 arenas, the most a player can be in)
export function usePlayers(uid: string | null) {
  const me = usePlayer(uid);
  const [others, setOthers] = useState<User[]>([]);
  const arenaKey = (me?.arenaIds ?? []).join(",");

  useEffect(() => {
    if (!arenaKey) {
      setOthers([]);
      return;
    }
    return onSnapshot(
      query(collection(db, "users"), where("arenaIds", "array-contains-any", arenaKey.split(","))),
      (snap) => setOthers(snap.docs.map((d) => d.data() as User)),
      () => setOthers([])
    );
  }, [arenaKey]);

  // you're in that list once you're in an arena. before that, it's just you
  return useMemo(() => (me && !others.some((p) => p.uid === me.uid) ? [me, ...others] : others), [me, others]);
}

// one player's record, kept in sync (your glory and tokens)
export function usePlayer(uid: string | null) {
  const [player, setPlayer] = useState<User | null>(null);

  useEffect(() => {
    if (!uid) {
      setPlayer(null);
      return;
    }
    return onSnapshot(
      doc(db, "users", uid),
      (snap) => setPlayer(snap.exists() ? (snap.data() as User) : null),
      () => setPlayer(null)
    );
  }, [uid]);

  return player;
}

// every side you've picked, by call id, so we know which calls still need you
export function useMyPositions(uid: string | null) {
  const [positions, setPositions] = useState<Map<string, Position>>(new Map());

  useEffect(() => {
    if (!uid) {
      setPositions(new Map());
      return;
    }
    const q = query(collectionGroup(db, "positions"), where("uid", "==", uid));
    return onSnapshot(
      q,
      (snap) => setPositions(new Map(snap.docs.map((d) => [d.data().predictionId, d.data() as Position]))),
      () => setPositions(new Map())
    );
  }, [uid]);

  return positions;
}

// the arenas you're in, by name
export function useMyArenas(uid: string | null) {
  const [arenas, setArenas] = useState<Arena[]>([]);

  useEffect(() => {
    if (!uid) {
      setArenas([]);
      return;
    }
    const q = query(collection(db, "arenas"), where("memberIds", "array-contains", uid));
    return onSnapshot(
      q,
      (snap) => setArenas(snap.docs.map((d) => d.data() as Arena).sort((a, b) => a.name.localeCompare(b.name))),
      () => setArenas([])
    );
  }, [uid]);

  return arenas;
}

// everyone's picks on a handful of calls (the ones on home), kept in sync, by call id.
// one listener per call, which is fine for a friend group's worth of open calls
export function useCallPositions(callIds: string[]) {
  const [byCall, setByCall] = useState<Record<string, Position[]>>({});
  const key = callIds.join(",");

  useEffect(() => {
    if (!key) {
      setByCall({});
      return;
    }
    const ids = key.split(",");
    const stops = ids.map((id) =>
      onSnapshot(
        collection(db, "predictions", id, "positions"),
        (snap) => setByCall((old) => ({ ...old, [id]: snap.docs.map((d) => d.data() as Position) })),
        () => setByCall((old) => ({ ...old, [id]: [] }))
      )
    );
    return () => stops.forEach((stop) => stop());
  }, [key]);

  return byCall;
}

// which result screens you've already seen (by call id). null until it's loaded,
// so home doesn't jump to a result you've seen before the list arrives
export function useSeenResults(uid: string | null) {
  const [seen, setSeen] = useState<Set<string> | null>(null);

  useEffect(() => {
    if (!uid) {
      setSeen(null);
      return;
    }
    return onSnapshot(
      collection(db, "users", uid, "seen"),
      (snap) => setSeen(new Set(snap.docs.map((d) => d.id))),
      () => setSeen(new Set())
    );
  }, [uid]);

  return seen;
}

// ---------- Records ----------

// someone's public profile: name, avatar, and best rank (anyone signed in can see it)
export function useProfile(uid: string | null) {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      doc(db, "profiles", uid),
      (snap) => setProfile(snap.exists() ? (snap.data() as Profile) : null),
      () => setProfile(null)
    );
  }, [uid]);
  return profile;
}

// ---------- Glory and rank, per arena ----------

// everyone's Glory, rank, and record in one arena (people who left are in here too, marked left)
export function useArenaMembers(arenaId: string | null) {
  const [members, setMembers] = useState<ArenaMember[]>([]);
  useEffect(() => {
    if (!arenaId) {
      setMembers([]);
      return;
    }
    return onSnapshot(
      collection(db, "arenas", arenaId, "members"),
      (snap) => setMembers(snap.docs.map((d) => d.data() as ArenaMember)),
      () => setMembers([])
    );
  }, [arenaId]);
  return members;
}

// one person's Glory, rank, and record in one arena. null until it loads (or if they have none yet)
export function useArenaMember(arenaId: string | null, uid: string | null) {
  const [member, setMember] = useState<ArenaMember | null>(null);
  useEffect(() => {
    setMember(null);
    if (!arenaId || !uid) return;
    return onSnapshot(
      doc(db, "arenas", arenaId, "members", uid),
      (snap) => setMember(snap.exists() ? (snap.data() as ArenaMember) : null),
      () => setMember(null)
    );
  }, [arenaId, uid]);
  return member;
}

// their Glory over time in one arena, oldest first, for the chart
export function useArenaGloryHistory(arenaId: string | null, uid: string | null) {
  const [points, setPoints] = useState<ArenaGloryPoint[]>([]);
  useEffect(() => {
    setPoints([]);
    if (!arenaId || !uid) return;
    return onSnapshot(
      query(collection(db, "arenas", arenaId, "members", uid, "glory"), orderBy("at", "asc")),
      (snap) => setPoints(snap.docs.map((d) => d.data() as ArenaGloryPoint)),
      () => setPoints([])
    );
  }, [arenaId, uid]);
  return points;
}

// someone's picks. arenaIds = null for your own (all of them). for anyone else, only the arenas
// you share with them, since that's all the rules let you see. empty means nothing to load.
// someone else's needs the positions (uid, arenaId) index in firestore.indexes.json
export function usePicks(uid: string | null, arenaIds: string[] | null) {
  const [picks, setPicks] = useState<Position[]>([]);
  const arenaKey = arenaIds === null ? "*" : arenaIds.slice(0, 30).join(",");

  useEffect(() => {
    if (!uid || !arenaKey) {
      setPicks([]);
      return;
    }
    const base = collectionGroup(db, "positions");
    const q =
      arenaKey === "*"
        ? query(base, where("uid", "==", uid))
        : query(base, where("uid", "==", uid), where("arenaId", "in", arenaKey.split(",")));
    return onSnapshot(
      q,
      (snap) => setPicks(snap.docs.map((d) => d.data() as Position)),
      (err) => {
        // say why, so a missing index or a rules problem doesn't just look like "Nothing here yet"
        console.error("Loading picks failed", err);
        setPicks([]);
      }
    );
  }, [uid, arenaKey]);

  return picks;
}

// a set of calls by id, kept in sync. calls you can't see (an arena you left) just don't show up
export function useCalls(ids: string[]) {
  const [calls, setCalls] = useState<Record<string, Prediction>>({});
  const key = [...new Set(ids)].sort().join(",");

  useEffect(() => {
    if (!key) {
      setCalls({});
      return;
    }
    const stops = key.split(",").map((id) =>
      onSnapshot(
        doc(db, "predictions", id),
        (snap) =>
          setCalls((old) => {
            const next = { ...old };
            if (snap.exists()) next[id] = snap.data() as Prediction;
            else delete next[id];
            return next;
          }),
        () => {}
      )
    );
    return () => stops.forEach((stop) => stop());
  }, [key]);

  return calls;
}

// every call in an arena, newest first (the latest 100)
export function useArenaCalls(arenaId: string | null) {
  const [calls, setCalls] = useState<Prediction[]>([]);
  useEffect(() => {
    if (!arenaId) {
      setCalls([]);
      return;
    }
    return onSnapshot(
      query(collection(db, "predictions"), where("arenaId", "==", arenaId), orderBy("createdAt", "desc"), limit(100)),
      (snap) => setCalls(snap.docs.map((d) => d.data() as Prediction)),
      () => setCalls([])
    );
  }, [arenaId]);
  return calls;
}

// ---------- the bell ----------

// your notifications (newest first), the announcements, and how many of either you haven't read
export function useBell(uid: string | null) {
  const [notifications, setNotifications] = useState<BellNotification[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [readAt, setReadAt] = useState(0); // when you last read the announcements

  useEffect(() => {
    if (!uid) return;
    const stops = [
      onSnapshot(
        query(collection(db, "users", uid, "notifications"), orderBy("at", "desc"), limit(50)),
        (snap) => setNotifications(snap.docs.map((d) => ({ ...(d.data() as BellNotification), id: d.id }))),
        () => setNotifications([])
      ),
      onSnapshot(
        query(collection(db, "announcements"), orderBy("at", "desc"), limit(10)),
        (snap) => setAnnouncements(snap.docs.map((d) => ({ ...(d.data() as Announcement), id: d.id }))),
        () => setAnnouncements([])
      ),
      onSnapshot(
        doc(db, "users", uid, "bell", "state"),
        (snap) => setReadAt(snap.exists() ? (snap.data().announcementsReadAt as number) : 0),
        () => setReadAt(0)
      ),
    ];
    return () => stops.forEach((stop) => stop());
  }, [uid]);

  const unread = notifications.filter((n) => !n.read).length + announcements.filter((a) => a.at > readAt).length;
  return { notifications, announcements, readAt, unread };
}

// ---------- reactions ----------

// the reactions on a call or a chat message, given the path to it
// (["predictions", id] or ["arenas", arenaId, "messages", id])
export function useReactions(path: string[]) {
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const key = path.join("/");

  useEffect(() => {
    if (!key) return;
    return onSnapshot(
      collection(db, key, "reactions"),
      // one doc per person per reaction, "{uid}_{type}". older one-per-person docs don't count
      (snap) => setReactions(snap.docs.filter((d) => d.id.includes("_")).map((d) => d.data() as Reaction)),
      () => setReactions([])
    );
  }, [key]);

  return reactions;
}

// ---------- chat ----------

const PAGE = 50;

function toMessage(d: QueryDocumentSnapshot): ChatMessage {
  // a message you just sent doesn't have the server's time yet, so use a guess until it does
  const data = d.data({ serverTimestamps: "estimate" });
  return { ...(data as ChatMessage), id: d.id, kind: data.kind ?? "text", createdAt: data.createdAt?.toMillis?.() ?? Date.now() };
}

// an arena's chat, oldest first: the newest 50 live, plus older pages loaded as you scroll up
export function useChat(arenaId: string | null) {
  const [recent, setRecent] = useState<ChatMessage[]>([]);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [oldestSnap, setOldestSnap] = useState<DocumentSnapshot | null>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setRecent([]);
    setOlder([]);
    setOldestSnap(null);
    setLoaded(false);
    if (!arenaId) return;
    return onSnapshot(
      query(collection(db, "arenas", arenaId, "messages"), orderBy("createdAt", "desc"), limit(PAGE)),
      (snap) => {
        setRecent(snap.docs.map(toMessage).reverse());
        // the oldest of the live page is where loading older ones starts (only set it once)
        setOldestSnap((old) => old ?? snap.docs[snap.docs.length - 1] ?? null);
        setHasOlder((old) => old || snap.docs.length === PAGE);
        setLoaded(true);
      },
      () => setLoaded(true)
    );
  }, [arenaId]);

  const loadOlder = useCallback(async () => {
    if (!arenaId || !oldestSnap || !hasOlder) return;
    const snap = await getDocs(
      query(collection(db, "arenas", arenaId, "messages"), orderBy("createdAt", "desc"), startAfter(oldestSnap), limit(PAGE))
    );
    setOlder((old) => [...snap.docs.map(toMessage).reverse(), ...old]);
    setOldestSnap(snap.docs[snap.docs.length - 1] ?? oldestSnap);
    setHasOlder(snap.docs.length === PAGE);
  }, [arenaId, oldestSnap, hasOlder]);

  // the live page and older pages can overlap for a moment, so each message shows once
  const seen = new Set<string>();
  const messages = [...older, ...recent].filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  return { messages, loadOlder, hasOlder, loaded };
}

// how many chat messages from other people you haven't read yet, across your arenas.
// "read" is when you last had that arena's chat open (users/{uid}/chatReads/{arenaId})
export function useChatUnread(uid: string | null, arenaIds: string[]) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const key = arenaIds.join(",");

  useEffect(() => {
    if (!uid || !key) {
      setCounts({});
      return;
    }
    const stops: (() => void)[] = [];
    for (const arenaId of key.split(",")) {
      let stopMessages: (() => void) | null = null;
      // when you last read this arena, then everything newer than that
      const stopRead = onSnapshot(
        doc(db, "users", uid, "chatReads", arenaId),
        (snap) => {
          stopMessages?.();
          const readAt = (snap.data()?.readAt as Timestamp | undefined) ?? Timestamp.fromMillis(0);
          stopMessages = onSnapshot(
            query(collection(db, "arenas", arenaId, "messages"), where("createdAt", ">", readAt), orderBy("createdAt", "asc"), limit(100)),
            (msgs) => setCounts((old) => ({ ...old, [arenaId]: msgs.docs.filter((d) => d.data().uid !== uid).length })),
            () => {}
          );
        },
        () => {}
      );
      stops.push(() => {
        stopRead();
        stopMessages?.();
      });
    }
    return () => stops.forEach((stop) => stop());
  }, [uid, key]);

  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}
