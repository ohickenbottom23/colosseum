"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useChatUnread } from "@/hooks";
import { ArenaIcon, ChatIcon, HomeIcon, PlusIcon, RecordIcon } from "./ui/Icons";

const TABS = [
  { href: "/", label: "Home", icon: <HomeIcon /> },
  { href: "/record", label: "Record", icon: <RecordIcon /> },
  { href: "/arenas", label: "Arenas", icon: <ArenaIcon /> },
  { href: "/chat", label: "Chat", icon: <ChatIcon /> },
];

// the bar along the bottom: Home, Record, the raised gold + (make a call), Arenas, Chat.
// the tab you're on gets a small gold bar under it, and Chat shows how many messages you haven't read
export default function TabBar({ uid, arenaIds }: { uid: string; arenaIds: string[] }) {
  const path = usePathname();
  const unread = useChatUnread(uid, arenaIds);
  const isOn = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

  const tab = (t: (typeof TABS)[number]) => (
    <Link key={t.href} href={t.href} className={isOn(t.href) ? "tab on" : "tab"}>
      {t.icon}
      <span>{t.label}</span>
      {t.href === "/chat" && unread > 0 && <span className="tab-count">{unread > 99 ? "99+" : unread}</span>}
    </Link>
  );

  return (
    <nav className="tabbar">
      {tab(TABS[0])}
      {tab(TABS[1])}
      <Link href="/new" className="make-call" aria-label="Make a call">
        <PlusIcon />
      </Link>
      {tab(TABS[2])}
      {tab(TABS[3])}
    </nav>
  );
}
