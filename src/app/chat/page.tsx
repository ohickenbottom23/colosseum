"use client";

import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { addDoc, collection, deleteDoc, doc, serverTimestamp, setDoc } from "firebase/firestore";
import { deleteObject, ref, uploadBytes } from "firebase/storage";
import { db, storage } from "@/firebase";
import { useAuthUser, useChat, useMyArenas, useMyPositions, usePlayer, usePlayers } from "@/hooks";
import { errorText } from "@/format";
import { defaultArena } from "@/lib/arenas";
import { dayLabel, insertMention, memberLine, mentionMatches, mentionQuery, mentionsIn, splitMentions, validateMessage } from "@/lib/chat";
import { MAX_MESSAGE } from "@/lib/constants";
import { ChatMessage } from "@/lib/types";
import { Gif } from "@/lib/gifs";
import { photoPath } from "@/lib/photos";
import TabBar from "../TabBar";
import NewArenaForm from "../NewArenaForm";
import Avatar, { faceOf } from "../ui/Avatar";
import AvatarStack from "../ui/AvatarStack";
import Reactions from "../ui/Reactions";
import PersonLink from "../ui/PersonLink";
import { CallPostedCard, DisputeCard, SettledCard } from "../ChatCards";
import GifPicker, { GifImage } from "../GifPicker";
import { PhotoImage, PhotoViewer, shrinkPhoto } from "../ChatPhotos";
import { PlusIcon } from "../ui/Icons";
import { EMOTES, emoteLabel, TAUNTS, tauntLabel } from "@/lib/taunts";
import { REACTIONS } from "@/lib/reactions";

// a message a person sent (text, a GIF, a photo, or a Plus taunt or emote), not one of the app's cards
const fromPerson = (m: ChatMessage) =>
  m.kind === "text" || m.kind === "gif" || m.kind === "photo" || m.kind === "taunt" || m.kind === "emote";
// the messages that group into a run under one name and face (a taunt or emote always shows who sent it)
const runsTogether = (m: ChatMessage) => m.kind === "text" || m.kind === "gif" || m.kind === "photo";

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
  const inputRef = useRef<HTMLInputElement>(null);
  const [mentionAt, setMentionAt] = useState<string | null>(null); // what's typed after an @, for the picker
  const [picked, setPicked] = useState<{ uid: string; name: string }[]>([]); // people picked with @ for this message
  const [error, setError] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null); // the message whose reaction bar is open
  const [gifsOpen, setGifsOpen] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false); // the + menu: Photos and GIFs
  const [sendingPhoto, setSendingPhoto] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const [tray, setTray] = useState<"taunts" | "emotes" | "reactions" | null>(null); // the Plus tray under the input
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
    // the people picked with @ whose name is still in the message (a Cloud Function tells them)
    const mentions = mentionsIn(body, picked, arena.memberIds, uid);
    setText("");
    setPicked([]);
    setMentionAt(null);
    stickToBottom.current = true;
    try {
      await addDoc(collection(db, "arenas", arena.id, "messages"), {
        kind: "text",
        uid,
        text: body,
        ...(mentions.length > 0 ? { mentions } : {}),
        createdAt: serverTimestamp(),
      });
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

  // a photo from the phone: shrink it, upload it to storage, then post the message that points to it
  async function sendPhoto(file: File) {
    if (!uid || !arena) return;
    setError("");
    setSendingPhoto(true);
    stickToBottom.current = true;
    const path = photoPath(arena.id, uid, crypto.randomUUID());
    try {
      const { blob, width, height } = await shrinkPhoto(file);
      await uploadBytes(ref(storage, path), blob, { contentType: "image/jpeg" });
      await addDoc(collection(db, "arenas", arena.id, "messages"), { kind: "photo", uid, photo: { path, width, height }, createdAt: serverTimestamp() });
    } catch (err) {
      console.error("Sending a photo failed", err);
      setError(errorText(err, "Couldn't send that photo"));
      deleteObject(ref(storage, path)).catch(() => {}); // don't leave a file behind if the message didn't post
    } finally {
      setSendingPhoto(false);
    }
  }

  // a Plus taunt card or big emote. free players see them locked, and tapping one opens the store
  async function sendExtra(kind: "taunt" | "emote", id: string) {
    if (!uid || !arena) return;
    if (!player?.plusOwned) {
      router.push("/plus");
      return;
    }
    setTray(null);
    stickToBottom.current = true;
    try {
      await addDoc(collection(db, "arenas", arena.id, "messages"), { kind, uid, text: id, createdAt: serverTimestamp() });
    } catch (err) {
      setError(errorText(err, "Couldn't send that"));
    }
  }

  async function remove(m: ChatMessage) {
    if (!arena) return;
    setMenuFor(null);
    await deleteDoc(doc(db, "arenas", arena.id, "messages", m.id)).catch((err) => console.error("Deleting a message failed", err));
    // a photo's file goes too
    if (m.kind === "photo" && m.photo) deleteObject(ref(storage, m.photo.path)).catch(() => {});
  }

  if (!authUser) return <main><p>Loading...</p></main>;

  const nameOf = (id: string) => players.find((p) => p.uid === id)?.displayName ?? "Someone";
  const others = arena ? arena.memberIds.filter((id) => id !== authUser.uid) : [];
  // the @ picker: arena members whose first name starts with what's typed after the @
  const members = (arena?.memberIds ?? []).map((id) => ({ uid: id, name: nameOf(id).split(" ")[0] }));
  const mentionChoices = mentionAt === null ? [] : mentionMatches(members, mentionAt, authUser.uid);

  // puts "@Maya " where the "@ma" was, and remembers Maya for this message
  function pickMention(m: { uid: string; name: string }) {
    const input = inputRef.current;
    const cursor = input?.selectionStart ?? text.length;
    setText(insertMention(text.slice(0, cursor), text.slice(cursor), m.name));
    setPicked((old) => [...old, m]);
    setMentionAt(null);
    input?.focus();
  }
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
              const startsRun = newDay || !before || before.uid !== m.uid || !runsTogether(before) || !runsTogether(m);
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
                    faceFor={(u) => faceOf(u, players)}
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

          {/* the tray: Plus taunts and emotes, and how reactions work */}
          {tray && (
            <div className="chat-tray">
              <div className="chips one-row tray-tabs">
                <button type="button" className={tray === "taunts" ? "chip on" : "chip"} onClick={() => setTray("taunts")}>
                  Taunts <span className="plus-tag">PLUS</span>
                </button>
                <button type="button" className={tray === "emotes" ? "chip on" : "chip"} onClick={() => setTray("emotes")}>
                  Emotes <span className="plus-tag">PLUS</span>
                </button>
                <button type="button" className={tray === "reactions" ? "chip on" : "chip"} onClick={() => setTray("reactions")}>
                  Reactions
                </button>
              </div>
              {tray === "taunts" && (
                <div className={player?.plusOwned ? "taunt-grid" : "taunt-grid locked"}>
                  {TAUNTS.map((t) => (
                    <button key={t.id} type="button" className="taunt-card" onClick={() => sendExtra("taunt", t.id)}>
                      <Avatar face={faceOf(authUser.uid, players)} size={40} />
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>
              )}
              {tray === "emotes" && (
                <div className={player?.plusOwned ? "emote-row" : "emote-row locked"}>
                  {EMOTES.map((e) => (
                    <button key={e.id} type="button" className="emote-button" onClick={() => sendExtra("emote", e.id)} aria-label={e.id}>
                      {e.label}
                    </button>
                  ))}
                </div>
              )}
              {tray === "reactions" && (
                <div className="tray-reactions">
                  <p>Long press any message or card to react. Anyone can.</p>
                  <div className="emote-row small">
                    {REACTIONS.map((r) => (
                      <span key={r.type} className="reaction-preview">
                        {r.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {!player?.plusOwned && tray !== "reactions" && <p className="tray-locked">Taunts and emotes come with Plus. Tap one to see it.</p>}
            </div>
          )}

          {sendingPhoto && <p className="chat-status">Sending photo...</p>}
          {/* white input bar, like iMessage: the + (Photos, GIFs) on the left, then the rounded box
              with the gold send arrow inside it, which shows up once there's something to send,
              then the tray button for Plus taunts and emotes */}
          <form className="chat-input" onSubmit={send}>
            <div className="chat-plus-wrap">
              <button type="button" className="chat-plus" onClick={() => setPlusOpen(!plusOpen)} aria-label="Photos and GIFs" aria-expanded={plusOpen}>
                <PlusIcon size={22} />
              </button>
              {plusOpen && (
                <>
                  <div className="chat-plus-backdrop" onClick={() => setPlusOpen(false)} />
                  <div className="chat-plus-menu" role="menu">
                    <button
                      type="button"
                      role="menuitem"
                      disabled={sendingPhoto}
                      onClick={() => {
                        setPlusOpen(false);
                        photoInput.current?.click();
                      }}
                    >
                      <PhotoIcon /> Photos
                    </button>
                    {/* GIFs are Plus. free players see them locked, and tapping opens the store */}
                    <button
                      type="button"
                      role="menuitem"
                      className={player?.plusOwned ? undefined : "locked"}
                      onClick={() => {
                        setPlusOpen(false);
                        if (player?.plusOwned) setGifsOpen(true);
                        else router.push("/plus");
                      }}
                    >
                      <span className="chat-plus-gif">GIF</span> GIFs
                      {!player?.plusOwned && <span className="plus-tag">PLUS</span>}
                    </button>
                  </div>
                </>
              )}
            </div>
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = ""; // so picking the same photo again still works
                if (file) sendPhoto(file);
              }}
            />
            {/* typing @ shows the arena's members to pick from */}
            {mentionAt !== null && mentionChoices.length > 0 && (
              <ul className="mention-picker" role="listbox" aria-label="Mention someone">
                {mentionChoices.map((m) => (
                  <li key={m.uid}>
                    <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pickMention(m)}>
                      <Avatar face={faceOf(m.uid, players)} size={26} />
                      <span>{m.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="chat-field">
              <input
                ref={inputRef}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setMentionAt(mentionQuery(e.target.value.slice(0, e.target.selectionStart ?? e.target.value.length)));
                }}
                maxLength={MAX_MESSAGE}
                placeholder={`Message ${arena.name}`}
                aria-label={`Message ${arena.name}`}
              />
              {text.trim() && (
                <button type="submit" className="chat-send" aria-label="Send">
                  <SendIcon />
                </button>
              )}
            </div>
            <button type="button" className="chat-tray-button" onClick={() => setTray(tray ? null : "taunts")} aria-label={tray ? "Close taunts and emotes" : "Taunts and emotes"}>
              {tray ? "✕" : "🙂"}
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
  faceFor,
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
  faceFor: (uid: string) => ReturnType<typeof faceOf>;
  startsRun: boolean;
  menuOpen: boolean;
  setMenuOpen: (open: boolean) => void;
  onDelete: () => void;
}) {
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [viewing, setViewing] = useState(false); // a photo open full screen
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
        {message.kind === "call" && <CallPostedCard message={message} myUid={myUid} nameOf={nameOf} faceFor={faceFor} />}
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
        ) : message.kind === "photo" && message.photo ? (
          <div className="chat-photo-wrap" {...pressEvents}>
            {/* a long press opens reactions, so only a plain tap opens the photo */}
            <PhotoImage photo={message.photo} onOpen={() => !menuOpen && setViewing(true)} />
            {viewing && <PhotoViewer path={message.photo.path} onClose={() => setViewing(false)} />}
          </div>
        ) : message.kind === "taunt" ? (
          <div className="taunt-message" {...pressEvents}>
            <div className="taunt-card big">
              <Avatar face={face} size={56} />
              <span>{tauntLabel(message.text)}</span>
            </div>
            <p className="taunt-label">
              <span className="plus-tag">PLUS</span> taunt
            </p>
          </div>
        ) : message.kind === "emote" ? (
          <div className="emote-message" {...pressEvents}>
            {emoteLabel(message.text)}
          </div>
        ) : (
          <div className="chat-bubble" {...pressEvents}>
            {/* @mentions stand out */}
            {splitMentions(message.text ?? "", (message.mentions ?? []).map((u) => nameOf(u).split(" ")[0])).map((part, i) =>
              part.mention ? (
                <span key={i} className="chat-mention">
                  {part.text}
                </span>
              ) : (
                part.text
              )
            )}
          </div>
        )}
        {reactions}
      </div>
    </div>
  );
}

function PhotoIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="M21 16l-5-5-8 8" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19V5M5 12l7-7 7 7" />
    </svg>
  );
}
