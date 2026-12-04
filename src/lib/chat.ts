import { MAX_MENTIONS, MAX_MESSAGE } from "./constants";

// null means the message is fine, otherwise the problem
export function validateMessage(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) return "Write something first";
  if (trimmed.length > MAX_MESSAGE) return `Keep it under ${MAX_MESSAGE} characters`;
  return null;
}

// the label between days in a chat: "TODAY", "YESTERDAY", then "MON, NOV 30"
export function dayLabel(time: number, now: number): string {
  const day = new Date(time).toDateString();
  const today = new Date(now);
  const yesterday = new Date(now);
  yesterday.setDate(today.getDate() - 1);
  if (day === today.toDateString()) return "TODAY";
  if (day === yesterday.toDateString()) return "YESTERDAY";
  return new Date(time).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).toUpperCase();
}

// "Riley", "Riley and Ava", "Riley, Ava and Sam", "Riley, Ava and 2 others"
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
  return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}

// who's in an arena's chat, you last: "Maya, Jake, Sam and you". a long list is cut short
export function memberLine(otherNames: string[]): string {
  if (otherNames.length === 0) return "Just you";
  const shown = otherNames.length > 4 ? [...otherNames.slice(0, 3), `${otherNames.length - 3} others`] : otherNames;
  return `${shown.join(", ")} and you`;
}

// ---------- @ mentions ----------

// what you're typing right after an @, for the member picker: "@ma" -> "ma". null when you're
// not in the middle of a mention (no @, or there's a space after it)
export function mentionQuery(textBeforeCursor: string): string | null {
  const match = textBeforeCursor.match(/(^|\s)@([^\s@]*)$/);
  return match ? match[2] : null;
}

// the members to show in the picker: first names starting with what's typed, never you
export function mentionMatches<T extends { uid: string; name: string }>(members: T[], query: string, myUid: string): T[] {
  const q = query.toLowerCase();
  return members.filter((m) => m.uid !== myUid && m.name.toLowerCase().startsWith(q)).slice(0, 6);
}

// puts "@Maya " in place of the "@ma" being typed
export function insertMention(textBeforeCursor: string, textAfterCursor: string, name: string): string {
  return textBeforeCursor.replace(/@[^\s@]*$/, `@${name} `) + textAfterCursor;
}

// who a message mentions: the people picked from the picker whose "@Name" is still in the text.
// once each, never yourself, only arena members, and at most 10
export function mentionsIn(text: string, picked: { uid: string; name: string }[], memberIds: string[], myUid: string): string[] {
  return validMentions(
    picked.filter((p) => text.includes(`@${p.name}`)).map((p) => p.uid),
    memberIds,
    myUid
  );
}

// the server's check on a saved list: once each, never the sender, only arena members, at most 10
export function validMentions(uids: unknown[], memberIds: string[], senderUid: string): string[] {
  const strings = uids.filter((u): u is string => typeof u === "string");
  return [...new Set(strings)].filter((uid) => uid !== senderUid && memberIds.includes(uid)).slice(0, MAX_MENTIONS);
}

// splits a message into plain text and "@Name" parts, so mentions can be highlighted
export function splitMentions(text: string, names: string[]): { text: string; mention: boolean }[] {
  const wanted = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (wanted.length === 0) return [{ text, mention: false }];
  const escaped = wanted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const parts = text.split(new RegExp(`(@(?:${escaped.join("|")}))`, "g"));
  return parts.filter((p) => p !== "").map((p) => ({ text: p, mention: p.startsWith("@") && wanted.includes(p.slice(1)) }));
}

// what the bell says: Maya mentioned you in Third Floor: "you coming tonight?"
export function mentionText(senderName: string, arenaName: string, message: string): string {
  const short = message.length > 60 ? `${message.slice(0, 57)}...` : message;
  return `${senderName.split(" ")[0]} mentioned you in ${arenaName}: "${short}"`;
}
