"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { addDoc, collection, deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { db } from "@/firebase";
import { useAuthUser, useChat, useMyArenas, useMyPositions, usePlayer, usePlayers } from "@/hooks";
import { errorText } from "@/format";
import { defaultArena } from "@/lib/arenas";
import { dayLabel, memberLine, validateMessage } from "@/lib/chat";
import { MAX_MESSAGE } from "@/lib/constants";
import { ChatMessage } from "@/lib/types";
import { Gif } from "@/lib/gifs";
import TabBar from "../TabBar";
import NewArenaForm from "../NewArenaForm";
import Avatar, { faceOf } from "../ui/Avatar";
import AvatarStack from "../ui/AvatarStack";
import Reactions from "../ui/Reactions";
import PersonLink from "../ui/PersonLink";
import { CallPostedCard, DisputeCard, SettledCard } from "../ChatCards";
import GifPicker, { GifImage } from "../GifPicker";

// a message a person sent (text or a GIF), not one of the app's cards
const fromPerson = (m: ChatMessage) => m.kind === "text" || m.kind === "gif";

// the Chat tab: one live group chat per arena. reading ?arena= needs a Suspense wrapper,
// or Next can't build this page ahead of time
export default function ChatPage() {
  return (
    <Suspense fallback={<main><p>Loading...</p></main>}>
      <Chat />
    </Suspense>
  );
}

function Chat() {
  const router = useRouter();
  const { authUser, loading } = useAuthUser();
  const uid = authUser?.uid ?? null;
  const player = usePlayer(uid);
  const players = usePlayers(uid);
  const arenas = useMyArenas(uid);
  const myPositions = useMyPositions(uid);
  const [arenaId, setArenaId] = useState(useSearchParams().get("arena") ?? "");

  // the arena you picked, or the one you used last
  const startOn = defaultArena(arenas, [...myPositions.values()]);
  const arena = arenas.find((a) => a.id === arenaId) ?? arenas.find((a) => a.id === startOn) ?? arenas[0];
  const { messages, loadOlder, hasOlder, loaded } = useChat(arena?.id ?? null);

  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null); // the message whose reaction bar is open
  const [gifsOpen, setGifsOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true); // keep following new messages unless you've scrolled up
  const userScrolled = useRef(false); // only your own scrolling (not cards filling in) can unstick it
  const heightBefore = useRef<number | null>(null); // to keep your place when older ones load in

  useEffect(() => {
    if (!loading && !authUser) router.replace("/");
  }, [loading, authUser, router]);

  // reading the chat marks it read, for the unread count on the Chat tab
  const newestId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (!uid || !arena) return;
    setDoc(doc(db, "users", uid, "chatReads", arena.id), { readAt: serverTimestamp() }).catch(() => {});
  }, [uid, arena, newestId]);

  // after messages change: older ones loaded in keep your place, new ones scroll down if you're at the bottom
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    if (heightBefore.current !== null) {
      box.scrollTop += box.scrollHeight - heightBefore.current;
      heightBefore.current = null;
    } else if (stickToBottom.current) {
      box.scrollTop = box.scrollHeight;
    }
  }, [messages.length, newestId]);

  // a new arena starts at the bottom
  useEffect(() => {
    stickToBottom.current = true;
  }, [arena?.id]);

  // cards fill in after they first draw (their call loads a moment later), which makes the chat
  // taller. if you're at the bottom, stay at the bottom while that happens
  useEffect(() => {
    const box = scrollRef.current;
    const content = box?.firstElementChild;
    if (!box || !content) return;
    const watcher = new ResizeObserver(() => {
      if (stickToBottom.current) box.scrollTop = box.scrollHeight;
    });
    watcher.observe(content);
    return () => watcher.disconnect();
  }, [arena?.id, loaded]);

  function onScroll() {
    const box = scrollRef.current;
    if (!box) return;
    if (userScrolled.current) stickToBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    // near the top: load the next 50 older ones
    if (box.scrollTop < 60 && hasOlder && heightBefore.current === null) {
      heightBefore.current = box.scrollHeight;
      loadOlder().catch(() => (heightBefore.current = null));
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!uid || !arena) return;
    const problem = validateMessage(text);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    const body = text.trim();
    setText("");
    stickToBottom.current = true;
    try {
      await addDoc(collection(db, "arenas", arena.id, "messages"), { kind: "text", uid, text: body, createdAt: serverTimestamp() });
    } catch (err) {
      console.error("Sending a message failed", err);
      setError(errorText(err, "Couldn't send that"));
      setText(body);
    }
  }

  async function sendGif(gif: Gif) {
    if (!uid || !arena) return;
    setError("");
    stickToBottom.current = true;
    const { id, url, still, width, height, title } = gif; // only these, the rules turn down anything extra
    try {
      await addDoc(collection(db, "arenas", arena.id, "messages"), {
        kind: "gif",
        uid,
        gif: { id, url, still, width, height, title },
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.error("Sending a GIF failed", err);
      setError(errorText(err, "Couldn't send that GIF"));
    }
  }

  async function remove(m: ChatMessage) {
    if (!arena) return;
    setMenuFor(null);
    await deleteDoc(doc(db, "arenas", arena.id, "messages", m.id)).catch((err) => console.error("Deleting a message failed", err));
  }

  if (!authUser) return <main><p>Loading...</p></main>;

  const nameOf = (id: string) => players.find((p) => p.uid === id)?.displayName ?? "Someone";
  const others = arena ? arena.memberIds.filter((id) => id !== authUser.uid) : [];
  const now = Date.now();

  return (
    <main className="chat-page">
      {/* garnet header: which arena, and who's in it */}
      <header className="chat-head">
        {arena ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/colosseum-logo/svg/colosseum-icon-gold.svg" alt="" className="chat-head-icon" />
            <div className="chat-head-main">
              <label className="arena-switch small">
                <select value={arena.id} onChange={(e) => setArenaId(e.target.value)} aria-label="Switch arena">
                  {arenas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="one-line">{memberLine(others.map((id) => nameOf(id).split(" ")[0]))}</p>
            </div>
            <AvatarStack faces={others.map((id) => faceOf(id, players))} size={24} max={4} link />
          </>
        ) : (
          <h1>Chat</h1>
        )}
      </header>

      {arenas.length === 0 && authUser && (
        <div className="chat-empty">
          <p className="muted">Chat happens inside an arena. Make one, or open an invite link from a friend.</p>
          <NewArenaForm main onMade={setArenaId} />
        </div>
      )}

      {arena && (
        <>
          <div
            className="chat-scroll"
            ref={scrollRef}
            onScroll={onScroll}
            onWheel={() => (userScrolled.current = true)}
            onTouchStart={() => (userScrolled.current = true)}
            onKeyDown={() => (userScrolled.current = true)}
          >
            <div className="chat-list">
            {hasOlder && <p className="chat-older">Loading older messages...</p>}
            {loaded && messages.length === 0 && <p className="chat-older">No messages yet. Say something.</p>}
            {messages.map((m, i) => {
              const before = messages[i - 1];
              const newDay = !before || dayLabel(before.createdAt, now) !== dayLabel(m.createdAt, now);
              // a run of messages from the same person shows their name and face once
              const startsRun = newDay || !before || before.uid !== m.uid || !fromPerson(before) || !fromPerson(m);
              return (
                <div key={m.id}>
                  {newDay && <p className="chat-day">{dayLabel(m.createdAt, now)}</p>}
                  <ChatRow
                    message={m}
                    arenaId={arena.id}
                    memberIds={arena.memberIds}
                    myUid={authUser.uid}
                    nameOf={nameOf}
                    face={faceOf(m.uid, players)}
                    startsRun={startsRun}
                    menuOpen={menuFor === m.id}
                    setMenuOpen={(open) => setMenuFor(open ? m.id : null)}
                    onDelete={() => remove(m)}
                  />
                </div>
              );
            })}
            </div>
          </div>

          {/* white input bar: the GIF button, a rounded box, and the gold send button */}
          <form className="chat-input" onSubmit={send}>
            <button type="button" className="chat-gif-button" onClick={() => setGifsOpen(true)} aria-label="Send a GIF">
              GIF
            </button>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX_MESSAGE}
              placeholder={`Message ${arena.name}`}
              aria-label={`Message ${arena.name}`}
            />
            <button type="submit" className="chat-send" disabled={!text.trim()} aria-label="Send">
              <SendIcon />
            </button>
          </form>
          {error && <p className="error chat-error">{error}</p>}
          <GifPicker open={gifsOpen} onClose={() => setGifsOpen(false)} onPick={sendGif} />
        </>
      )}

      <TabBar uid={authUser.uid} arenaIds={player?.arenaIds ?? []} />
    </main>
  );
}

// one message: a bubble (yours on the right in garnet, others' on the left with their face and
// name), or one of the app's cards. long press or right click opens reactions, and Delete on yours
function ChatRow({
  message,
  arenaId,
  memberIds,
  myUid,
  nameOf,
  face,
  startsRun,
  menuOpen,
  setMenuOpen,
  onDelete,
}: {
  message: ChatMessage;
  arenaId: string;
  memberIds: string[];
  myUid: string;
  nameOf: (uid: string) => string;
  face: ReturnType<typeof faceOf>;
  startsRun: boolean;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  onDelete: () => void;
}) {
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mine = message.uid === myUid;
  const isPerson = fromPerson(message);

  // a long press (about half a second) or a right click opens the reaction bar
  const pressEvents = {
    onPointerDown: () => {
      press.current = setTimeout(() => setMenuOpen(true), 450);
    },
    onPointerUp: () => press.current && clearTimeout(press.current),
    onPointerLeave: () => press.current && clearTimeout(press.current),
    onPointerMove: (e: React.PointerEvent) => {
      if (Math.abs(e.movementY) > 4 && press.current) clearTimeout(press.current);
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      setMenuOpen(true);
    },
  };

  const reactions = (
    <Reactions
      path={["arenas", arenaId, "messages", message.id]}
      myUid={myUid}
      pickerOpen={menuOpen}
      setPickerOpen={setMenuOpen}
      addWhenEmpty={!isPerson}
      extra={
        mine && isPerson ? (
          <button type="button" className="picker-delete" onClick={onDelete}>
            Delete message
          </button>
        ) : undefined
      }
    />
  );

  if (!isPerson) {
    return (
      <div className="chat-row card-row" {...pressEvents}>
        {message.kind === "call" && <CallPostedCard message={message} myUid={myUid} nameOf={nameOf} />}
        {message.kind === "settled" && <SettledCard message={message} myUid={myUid} nameOf={nameOf} />}
        {message.kind === "dispute" && <DisputeCard message={message} myUid={myUid} memberIds={memberIds} nameOf={nameOf} />}
        {reactions}
      </div>
    );
  }

  return (
    <div className={mine ? "chat-row mine" : "chat-row"}>
      {!mine && <div className="chat-face">{startsRun && <Avatar face={face} size={30} link />}</div>}
      <div className="chat-stack">
        {!mine && startsRun && (
          <p className="chat-name">
            <PersonLink uid={message.uid}>{nameOf(message.uid).split(" ")[0]}</PersonLink>
          </p>
        )}
        {message.kind === "gif" && message.gif ? (
          <div className="chat-gif" {...pressEvents}>
            <GifImage gif={message.gif} />
          </div>
        ) : (
          <div className="chat-bubble" {...pressEvents}>
            {message.text}
          </div>
        )}
        {reactions}
      </div>
    </div>
  );
}

function SendIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}
