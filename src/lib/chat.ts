import { MAX_MESSAGE } from "./constants";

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
