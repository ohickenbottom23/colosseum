"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { doc, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "@/firebase";
import { useBell, usePlayer } from "@/hooks";
import Avatar from "./ui/Avatar";
import { shortTime } from "@/format";
import { BellIcon } from "./ui/Icons";
import BottomSheet from "./ui/BottomSheet";

// the bell in the header, with how many things you haven't read. it opens a short list:
// daily tokens, your settled calls, rank changes, the on-the-line warning, and announcements
export default function Bell({ uid }: { uid: string }) {
  const router = useRouter();
  const { notifications, announcements, readAt, unread } = useBell(uid);
  const me = usePlayer(uid); // for your avatar next to unlocked gear
  const [open, setOpen] = useState(false);

  // newest first, notifications and announcements together
  const rows = [
    ...notifications.map((n) => ({ key: n.id, text: n.text, at: n.at, unread: !n.read, notification: n })),
    ...announcements.map((a) => ({ key: `a-${a.id}`, text: a.text, at: a.at, unread: a.at > readAt, notification: null })),
  ].sort((a, b) => b.at - a.at);

  async function markAllRead() {
    const batch = writeBatch(db);
    notifications.filter((n) => !n.read).forEach((n) => batch.update(doc(db, "users", uid, "notifications", n.id), { read: true }));
    batch.set(doc(db, "users", uid, "bell", "state"), { announcementsReadAt: Date.now() });
    await batch.commit().catch((err) => console.error("Marking the bell read failed", err));
  }

  // a notification goes to its call, or to Record for tokens and rank. announcements just get read
  async function tap(row: (typeof rows)[number]) {
    const n = row.notification;
    if (!n) {
      await setDoc(doc(db, "users", uid, "bell", "state"), { announcementsReadAt: Date.now() }).catch(() => {});
      return;
    }
    if (!n.read) await updateDoc(doc(db, "users", uid, "notifications", n.id), { read: true }).catch(() => {});
    setOpen(false);
    // unlocked rank gear goes straight to the avatar builder
    if (n.type === "mention" && n.arenaId) router.push(`/chat?arena=${n.arenaId}`);
    // a rank notice opens that arena's board
    else if (n.arenaId && (n.type === "rank_up" || n.type === "rank_down" || n.type === "on_the_line")) router.push(`/arenas?arena=${n.arenaId}`);
    else router.push(n.type === "gear_unlocked" ? "/avatar" : n.callId ? `/call/${n.callId}` : "/record");
  }

  return (
    <>
      <button type="button" className="icon-button bell" onClick={() => setOpen(true)} aria-label={`Notifications, ${unread} unread`}>
        <BellIcon />
        {unread > 0 && <span className="bell-count">{unread > 9 ? "9+" : unread}</span>}
      </button>

      <BottomSheet open={open} onClose={() => setOpen(false)} title="Notifications">
        {rows.length > 0 && unread > 0 && (
          <button type="button" className="link-button mark-read" onClick={markAllRead}>
            Mark all read
          </button>
        )}
        {rows.length === 0 && <p className="muted">Nothing yet. Settled calls, rank changes, and daily tokens show up here.</p>}
        <ul className="bell-list">
          {rows.map((row) => (
            <li key={row.key}>
              <button type="button" className={row.unread ? "bell-row unread" : "bell-row"} onClick={() => tap(row)}>
                <span className="bell-dot" aria-hidden="true" />
                {row.notification?.type === "plus_back" && <span className="bell-icon plus">PLUS</span>}
                {row.notification?.type === "gear_unlocked" && me && (
                  <Avatar face={{ uid, name: me.displayName, avatar: me.avatar }} size={36} />
                )}
                <span className="bell-text">{row.text}</span>
                <span className="bell-time">{shortTime(Date.now() - row.at)}</span>
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </>
  );
}
