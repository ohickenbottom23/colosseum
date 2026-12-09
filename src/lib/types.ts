import type { Gif } from "./gifs";
import type { ChatPhoto } from "./photos";
import { ReactionType } from "./reactions";
import { AvatarLook } from "./avatars";
import { CallKind, CallOption } from "./kinds";
// Firestore layout
// users/{uid}
// arenas/{arenaId}
// predictions/{predictionId}
// predictions/{predictionId}/positions/{uid}

// "yes" or "no" (OVER is "yes" and UNDER is "no" on an over/under), or an option's id ("a" to "d")
// on a multiple choice call
export type Side = string;

export type PredictionStatus =
  | "open" // taking sides
  | "closed" // deadline passed, waiting on creator
  | "disputed" // someone flagged the result, participants voting
  | "resolved"
  | "void";

export type VoidReason =
  | "no_takers" // nobody but the creator joined
  | "not_resolved" // creator missed the 48 hour window
  | "subject_killed" // the person it was about deleted it
  | "member_left" // the person who made it, or the person it was about, left the arena
  | "didnt_happen"; // multiple choice: the creator said none of the options happened

export interface User {
  uid: string;
  displayName: string;
  photoURL: string | null; // from Google. saved but never shown anymore, everyone has a cartoon avatar
  avatar?: AvatarLook; // their cartoon avatar. only saveAvatar (and ensureUser, the first time) writes it
  peakRank?: number; // the best rank they've ever had. only goes up, so rank gear stays unlocked
  plusOwned?: boolean; // Colosseum Plus. only Cloud Functions set it (buyPlus)
  freePlusCall?: string; // "unused", or the id of the call it was used on. missing counts as "unused"
  referredBy?: string; // who invited them, if they made their account from someone's invite link
  referralCount?: number; // how many brand new players signed up from their invite links
  glory: number;
  tokens: number;
  wins: number;
  calls: number; // resolved calls they took a side on
  missedResolves: number; // reliability hit for letting calls void
  overruled: number; // calls they settled that a dispute vote overturned
  arenaIds: string[]; // arenas they're in. only Cloud Functions change this, the rules read it
  lastGrantDate: string; // "2026-11-20" in their timezone, for the daily token grant
  lastAdDate?: string; // the last day they watched an ad for tokens (once a day)
  timeZone: string; // like "America/Chicago", decides when their day starts
  timeZoneChangedAt: number; // so they can only switch once a week
  rankTier: number; // 1 Recruit to 5 Legend. only the settle function changes it
  onTheLine: boolean; // under their rank's floor. one more settled loss drops them
  bestWin?: number; // the most tokens they've come out ahead on one call (not counting picks on yourself)
  streak?: number; // settled calls they've called right in a row. a miss resets it
  createdAt: number;
}

// arenas/{arenaId}/members/{uid}: someone's Glory, rank, and record in one arena. each arena has
// its own, so winning in one never moves another. written only by Cloud Functions, and only
// that arena's members can read it. leaving keeps it (left: true), so rejoining brings it back
export interface ArenaMember {
  uid: string;
  arenaId: string;
  glory: number;
  rankTier: number; // 0 Peasant, 1 Recruit to 5 Legend
  onTheLine: boolean;
  wins: number;
  calls: number; // settled calls they took a side on here
  bestWin: number; // the most tokens they've come out ahead on one call here
  streak: number; // called it this many times in a row here
  joinedAt: number;
  left?: boolean; // not in the arena anymore. hidden from the leaderboard
}

// arenas/{arenaId}/members/{uid}/glory/{callId}: a point on their Glory chart in that arena,
// one per call that moved it (the call's id, so doing it again just overwrites it). "start" is
// the first point, when they joined
export interface ArenaGloryPoint {
  at: number;
  glory: number;
}

// a group of friends. every call belongs to one arena, and only its members can see it
export interface Arena {
  id: string;
  name: string;
  ownerId: string;
  memberIds: string[];
  inviteCode: string; // goes in invite links. any member can share it
  createdAt: number;
  removedIds?: string[]; // people the owner removed. they can't rejoin with the invite link
  lastCallAt?: number; // when the newest call was posted here, so we can tell which arena is busiest
}

export interface Prediction {
  id: string;
  text: string;
  creatorId: string;
  subjectId: string | null; // uid if it's about a person, null if it's about anything else
  subjectLabel: string | null; // what to show when subjectId is null, like "the weather"
  arenaId: string; // the arena it was posted to
  kind?: CallKind; // missing means "yesNo" (every call from before Plus)
  number?: number; // over/under: the number, always ending in .5
  options?: CallOption[]; // multiple choice: 2 to 4 options
  punishment?: string; // Plus: what the people who get it wrong have to do, up to 80 characters
  selfGlory?: boolean; // picks on yourself win and lose Glory like anyone's. on unless the creator turns it off (missing on older calls = off)
  deadline: number;
  status: PredictionStatus;
  outcome: Side | null;
  voidReason: VoidReason | null;
  createdAt: number;
  repeating?: boolean; // Plus: a fresh copy posts every week. only the newest copy in the chain has it on
  repeatNextAt?: number; // when the next copy posts
  usedFreePlusCall?: boolean; // posted with the creator's free Plus call (they get it back if it doesn't count)
  closesAt?: number; // when picks close. chosen when it's posted and never changed (older calls close halfway)
  resolvedAt: number | null;
  settledEarly?: boolean; // the creator settled it before the deadline
  // disputes. a call can be disputed once, in the 24 hours after it's settled
  disputedBy?: string;
  disputedAt?: number;
  disputeSide?: Side; // what the disputer says really happened (always the other side on yes/no)
  votes?: Record<string, Side>; // uid -> what they say really happened. anyone in the arena can vote
  disputeResult?: "upheld" | "flipped"; // how the vote came out (a tie keeps the creator's result)
}

export interface Position {
  uid: string;
  predictionId: string; // so we can find all of someone's positions in one query
  arenaId: string; // copied from the call so the rules can check membership cheaply
  side: Side;
  stake: number;
  onSelf?: boolean; // the person the call is about picked a side on it (tokens only if the call has selfGlory off)
  createdAt: number;
  result?: Payout; // filled in when the call is settled or voided
  rankResult?: RankResult; // filled in when the call is settled (not voided), for the result screen
}

// what happened to someone's rank when a call they were in got settled
export interface RankResult {
  before: number; // tier before
  after: number; // tier after
  onTheLine: boolean; // after
  onTheLineBefore?: boolean; // so a dispute can put it back (missing on older results)
  gloryBefore: number; // so the result screen shows the real change
  gloryAfter: number;
}

// what happens to one player when a call settles
export interface Payout {
  uid: string;
  tokenChange: number; // what they get back, 0 if they lost
  gloryChange: number;
  won: boolean;
  multiplier?: number | null; // their side's multiplier when it settled ("1.8x"), missing on older results
  onSelf?: boolean; // tokens only: a pick on yourself on a call with selfGlory off. 0 Glory and it doesn't count toward your record
}

// a reaction on a call or a chat message: predictions/{id}/reactions/{uid}_{type} or
// arenas/{arenaId}/messages/{id}/reactions/{uid}_{type}. people add and remove only their own
export interface Reaction {
  uid: string;
  type: ReactionType;
}

// arenas/{arenaId}/messages/{id}: the arena's chat. people send "text", "gif", and "photo" messages, and Plus players "taunt" and "emote" ones. the cards
// ("call" posted, "settled", "dispute" voting) are only ever written by Cloud Functions
export interface SettledLine {
  uid: string;
  won: boolean;
  glory: number; // how much their Glory moved (0 for a pick on yourself)
  onSelf: boolean;
}

export interface ChatMessage {
  id: string;
  kind: "text" | "gif" | "photo" | "call" | "settled" | "dispute" | "taunt" | "emote"; // taunt and emote: Plus only, text is the id
  uid: string; // who sent it, or who the card is about (who posted, settled, or disputed the call)
  text?: string;
  mentions?: string[]; // text messages: the uids @mentioned in it (they get a bell notice)
  gif?: Gif; // gif messages, from GIPHY
  photo?: ChatPhoto; // photo messages, the file is in storage
  callId?: string;
  outcome?: Side; // settled cards
  byVote?: boolean; // a settled card from a dispute vote that changed the result
  results?: SettledLine[]; // settled cards: everyone who picked a side
  createdAt: number; // millis, from the server's clock
}

// previews/{callId}: what anyone with a shared call link can see before signing in.
// written only by Cloud Functions, only while the call is open, and with only these fields
export interface PreviewFace {
  uid: string; // so someone without a saved avatar gets their usual stand-in
  name: string; // first name only
  avatar: AvatarLook | null;
  onSelf?: boolean; // the person the call is about, on their own call
}

export interface PublicPreview {
  arenaName: string;
  text: string;
  subject: PreviewFace | null; // the person it's about
  subjectLabel: string | null; // or the thing it's about, like "the weather"
  closesAt: number; // when picks close, so a closed call never says "be first"
  deadline?: number; // when it settles, for the link preview card (missing on older previews)
  punishment?: string; // what the people who get it wrong have to do (Plus)
  yes: { faces: PreviewFace[]; total: number; multiplier: number | null }; // total = tokens on that side
  no: { faces: PreviewFace[]; total: number; multiplier: number | null };
  kind?: CallKind; // Plus kinds say OVER / UNDER, or show their options
  number?: number;
  options?: { id: string; label: string; face: PreviewFace | null; faces: PreviewFace[]; total: number; multiplier: number | null }[];
  reactions: number;
}

// profiles/{uid}: what anyone signed in can see about a player, even without sharing an arena.
// their rank, Glory, and stats, never their picks. written only by Cloud Functions
export interface Profile {
  uid: string;
  name: string; // first name only
  avatar: AvatarLook | null;
  glory: number;
  rankTier: number;
  onTheLine: boolean;
  wins: number;
  calls: number;
  bestWin: number;
  streak: number;
}

// profiles/{uid}/glory/{id}: a point on their Glory over time chart, saved whenever their Glory changes
export interface GlorySnapshot {
  at: number;
  glory: number;
}

// users/{uid}/notifications/{id}: the bell. written only by Cloud Functions, and only for
// the important stuff. the player can only mark them read
// ("tokens" is from before the daily tokens were collected by hand, there are old ones around)
export type NotificationType = "tokens" | "settled" | "rank_up" | "rank_down" | "on_the_line" | "plus_back" | "gear_unlocked" | "mention";

export interface BellNotification {
  id: string;
  type: NotificationType;
  text: string;
  callId: string | null; // tapping it opens this call, or Record if there isn't one
  arenaId?: string | null; // a mention: tapping it opens that arena's chat
  at: number;
  read: boolean;
}

// announcements/{id}: written by hand in the console, everyone signed in can read them
export interface Announcement {
  id: string;
  text: string;
  at: number;
}
