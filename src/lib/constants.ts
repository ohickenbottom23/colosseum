// all the numbers we'll want to tune after people play it

export const START_GLORY = 100; // there's no floor, Glory can go below 0 (that's Peasant)

export const WIN_BASE = 50; // glory for a full stake win when you were alone against everyone (x1.2 with CROWD_MIN)
// glory lost on a full stake loss. on an even split (half the others on the other side) a win is
// 50 x (0.2 + 0.5) = 35, so losing 8.75 makes a win worth 4 losses
export const LOSS_BASE = 8.75;
export const CROWD_MIN = 0.2; // even agreeing with everyone pays a little

export const START_TOKENS = 50; // what a brand new player gets
export const DAILY_TOKENS = 50;
export const TOKEN_CAP = 200; // daily grant won't push you past this
// watching an ad (a prototype for now, no real ads): +10 tokens once a day, not capped at 200
export const AD_TOKENS = 10;
export const AD_SECONDS = 15; // how long the placeholder "ad" runs before you can collect

// "a day" is in the player's own timezone. Central time if we can't tell
export const DEFAULT_TIME_ZONE = "America/Chicago";
// you can only switch timezones once a week, so switching can't farm extra daily grants
export const TIME_ZONE_CHANGE_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_STAKE_FACTOR = 2; // staking over 100 doesn't keep scaling glory

export const RESOLVE_WINDOW_MS = 48 * 60 * 60 * 1000;

// disputes: anyone who picked a side can dispute a settled call for a day, then everyone
// who picked a side gets a day to vote on what really happened
export const DISPUTE_WINDOW_MS = 24 * 60 * 60 * 1000;
export const VOTE_WINDOW_MS = 24 * 60 * 60 * 1000;

// making a call
export const MAX_CALL_TEXT = 200;
export const MAX_LABEL = 40; // like "the weather"
export const MAX_PUNISHMENT = 80; // like "loser buys the pizza" (Plus)
export const MIN_DEADLINE_MS = 10 * 60 * 1000; // at least 10 minutes out
export const MIN_CLOSE_MS = 5 * 60 * 1000; // picks stay open at least 5 minutes
export const MAX_DEADLINE_MS = 365 * 24 * 60 * 60 * 1000; // at most a year out

// leaderboard smoothing, pulls small samples toward 50%
export const SMOOTH_WINS = 5;
export const SMOOTH_CALLS = 10;

// arenas
export const MAX_ARENA_NAME = 30;
export const MAX_ARENA_MEMBERS = 50; // a friend group, not a stadium
export const MAX_ARENAS_PER_PLAYER = 30; // home loads every arena's calls in one query, and 30 is that query's limit

// ranks. the floor is the glory you need to reach that rank
export const RANKS = [
  { tier: 1, name: "Recruit", floor: 100 },
  { tier: 2, name: "Gladiator", floor: 150 },
  { tier: 3, name: "Centurion", floor: 250 },
  { tier: 4, name: "Champion", floor: 400 },
  { tier: 5, name: "Legend", floor: 600 },
];
// the secret rank under Recruit, for Glory below 0. it's never listed anywhere, you only see it
// when you're in it. you drop into it like any other rank (on the line first)
export const PEASANT = { tier: 0, name: "Peasant", floor: -Infinity };

// chat
export const MAX_MESSAGE = 500; // characters in one chat message
export const CHAT_PAGE = 50; // messages loaded at a time
export const MAX_MENTIONS = 10; // @ mentions in one message (firestore.rules has it too)

// GIFs in chat (from GIPHY)
export const GIF_RATING = "r"; // the most GIPHY search will show: nothing explicit
export const GIF_RESULTS = 24; // GIFs shown per search
export const MAX_GIF_SEARCH = 50; // characters in a GIF search

// photos in chat
export const MAX_PHOTO_SIDE = 1600; // pixels, photos are shrunk to fit inside this before sending
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // the most storage takes (storage.rules has it too)

// Colosseum Plus. a one time unlock, prototype only for now (no real payment anywhere)
export const PLUS_PRICE = "$4.99";
export const PLUS_FRIEND_PRICE = "$1.99"; // once you've brought enough friends
export const FRIENDS_FOR_DEAL = 5;

// multiple choice calls (Plus)
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 4;
export const MAX_OPTION_TEXT = 30;
