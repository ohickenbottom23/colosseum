"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { httpsCallable } from "firebase/functions";
import { functions, auth } from "@/firebase";
import { useAuthUser, useMyArenas, useMyPositions, usePlayer, usePlayers } from "@/hooks";
import { closeTimeFor, DeadlinePreset, deadlineFromPreset, NewCall, validateCloseTime, validateNewCall } from "@/lib/calls";
import { DAILY_TOKENS, MAX_CALL_TEXT, MAX_LABEL, MAX_PUNISHMENT } from "@/lib/constants";
import { canTakeSide } from "@/lib/resolve";
import { defaultArena } from "@/lib/arenas";
import { Prediction, Side } from "@/lib/types";
import { CallKind, isHalfNumber, isPlusKind, OPTION_IDS, sideHint, stepNumber } from "@/lib/kinds";
import { MAX_OPTION_TEXT, MAX_OPTIONS, MIN_OPTIONS } from "@/lib/constants";
import { plusCallAccess } from "@/lib/plus";
import { repeatDay } from "@/lib/repeats";
import { callInviteUrl, dateAndClock, dayAndClock, errorText } from "@/format";
import NewArenaForm from "../NewArenaForm";
import Avatar, { faceOf } from "../ui/Avatar";
import { CloseIcon, PlusIcon } from "../ui/Icons";

const KINDS: { value: CallKind; label: string }[] = [
  { value: "yesNo", label: "Yes or no" },
  { value: "overUnder", label: "Over/under" },
  { value: "multi", label: "Multiple" },
];

const PRESETS: { value: DeadlinePreset; label: string }[] = [
  { value: "tonight", label: "Tonight" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "custom", label: "Date" },
];

// when picks close. halfway is the default, so people can't wait until the answer is obvious
type CloseOption = "halfway" | "before" | "custom";
const CLOSE_OPTIONS: { value: CloseOption; label: string }[] = [
  { value: "halfway", label: "Halfway" },
  { value: "before", label: "Right before" },
  { value: "custom", label: "Pick a time" },
];

// reading ?arena= and ?about= needs a Suspense wrapper, or Next can't build this page ahead of time
export default function NewCallPage() {
  return (
    <Suspense fallback={<main><p>Loading...</p></main>}>
      <NewCallForm />
    </Suspense>
  );
}

function NewCallForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { authUser, loading } = useAuthUser();
  const players = usePlayers(authUser?.uid ?? null);
  const player = usePlayer(authUser?.uid ?? null);
  const arenas = useMyArenas(authUser?.uid ?? null);
  const myPositions = useMyPositions(authUser?.uid ?? null);

  // "Call them out" on the leaderboard opens this with the arena and person filled in
  const [arenaId, setArenaId] = useState(params.get("arena") ?? "");
  // what kind of call. "Try it" on the free Plus call card opens this on over/under
  const kindParam = params.get("kind");
  const [kind, setKind] = useState<CallKind>(kindParam === "overUnder" || kindParam === "multi" ? kindParam : "yesNo");
  const [number, setNumber] = useState(4.5); // over/under: always ends in .5
  // multiple choice: 2 to 4 options, each a person in the arena or your own short text
  const [options, setOptions] = useState<{ uid: string | null; text: string }[]>([]);
  const [addingOption, setAddingOption] = useState(false);
  const [optionText, setOptionText] = useState("");
  const [subjectId, setSubjectId] = useState(params.get("about") ?? ""); // "" = nobody yet, "other" = a label
  const [closeOption, setCloseOption] = useState<CloseOption>("halfway");
  const [customClose, setCustomClose] = useState(""); // "2026-12-05T18:00" from the time picker
  const [makingArena, setMakingArena] = useState(false);
  const [text, setText] = useState("");
  const [label, setLabel] = useState("");
  const [preset, setPreset] = useState<DeadlinePreset>("week");
  const [customDate, setCustomDate] = useState("");
  const [customTime, setCustomTime] = useState("23:59"); // "18:30" from the time picker, 11:59pm until you change it
  const [side, setSide] = useState<Side | null>(null);
  const [stake, setStake] = useState("");
  const [shareAfter, setShareAfter] = useState(true);
  const [repeat, setRepeat] = useState(false); // Plus: post a fresh copy every week
  const [punishment, setPunishment] = useState(""); // Plus: what whoever gets it wrong has to do
  const [noSelfGlory, setNoSelfGlory] = useState(false); // ticked: picks on yourself only win tokens
  const [exampleSeed] = useState(() => Math.random()); // picks whose name goes in the example, once
  const [error, setError] = useState("");
  const [posting, setPosting] = useState(false);

  // this page is only for signed in players
  useEffect(() => {
    if (!loading && !authUser) router.replace("/");
  }, [loading, authUser, router]);

  if (!authUser) return <main><p>Loading...</p></main>;

  // over/under and multiple choice need Plus, or the free Plus call. no access opens the store
  const access = player ? plusCallAccess(player) : null;
  function pickKind(k: CallKind) {
    setError("");
    if (isPlusKind(k) && player && !access) {
      router.push("/plus");
      return;
    }
    setKind(k);
    // the sides are different on multiple choice, so start over on your pick
    if ((k === "multi") !== (kind === "multi")) setSide(null);
  }

  // an option's name: the person's first name, or the text
  const optionLabel = (o: { uid: string | null; text: string }) =>
    o.uid ? (players.find((p) => p.uid === o.uid)?.displayName ?? "Someone").split(" ")[0] : o.text;

  function addOption(o: { uid: string | null; text: string }) {
    if (options.length >= MAX_OPTIONS) return;
    setOptions([...options, o]);
    setOptionText("");
    setAddingOption(false);
    setError("");
  }

  function removeOption(i: number) {
    setOptions(options.filter((_, j) => j !== i));
    setSide(null); // option ids follow their place in the list, so your pick has to be picked again
  }

  // the arena you picked, or until you pick, the one you used last (never one that's just you)
  const startOn = defaultArena(arenas, [...myPositions.values()]);
  const arena = arenas.find((a) => a.id === arenaId) ?? arenas.find((a) => a.id === startOn);

  // only people in that arena, and not you, since you can't make a call about yourself
  const friends = players.filter((p) => arena?.memberIds.includes(p.uid) && p.uid !== authUser.uid);

  // the example in the text box is about someone else in the arena (never you),
  // or a general one if you're the only one in it
  const exampleFriend = friends.length > 0 ? friends[Math.floor(exampleSeed * friends.length)] : null;
  const example = exampleFriend
    ? `${exampleFriend.displayName.split(" ")[0]} makes it to every 8am this week`
    : "The group chat picks a dinner spot by Friday";
  const exampleCount = exampleFriend
    ? `Flags ${exampleFriend.displayName.split(" ")[0]} pulls in Thursday's flag football game`
    : "Texts in the group chat before noon";

  function pickArena(id: string) {
    setArenaId(id);
    setMakingArena(false);
    if (subjectId !== "other") setSubjectId(""); // the person you picked might not be in the new arena
  }

  // when it settles, and when picks would close if you posted right now
  const now = Date.now();
  const deadline = preset === "custom" && !customDate ? NaN : deadlineFromPreset(preset, new Date(now), customDate, customTime);
  const closeChoice = closeOption === "custom" ? (customClose ? new Date(customClose).getTime() : NaN) : closeOption;
  const closeAt = Number.isFinite(deadline) ? closeTimeFor(closeChoice, now, deadline) : NaN;

  const tokens = player?.tokens ?? 0;
  // "None" (0) is always there: you can back your own call with nothing, so being out of tokens
  // never stops you from posting. then 10, 25, 50 if you have that many, and all of it
  const stakeChoices = [...new Set([0, 10, 25, 50].filter((n) => n < tokens).concat(tokens))];

  async function post(e: React.FormEvent) {
    e.preventDefault();
    if (!authUser) return;
    setError("");

    if (!arena) {
      setError("Pick an arena");
      return;
    }
    if (preset === "custom" && !customDate) {
      setError("Pick a date");
      return;
    }

    if (kind === "multi" && (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS)) {
      setError(`Give it ${MIN_OPTIONS} to ${MAX_OPTIONS} options`);
      return;
    }
    const call: NewCall = {
      text,
      // never yourself, even if a link tried to fill you in. multiple choice is about its options
      subjectId: kind !== "multi" && subjectId && subjectId !== "other" && subjectId !== authUser.uid ? subjectId : null,
      subjectLabel: kind !== "multi" && subjectId === "other" ? label : null,
      deadline: deadlineFromPreset(preset, new Date(), customDate, customTime),
    };

    // check here for a quick answer. the server checks again for real
    if (kind === "overUnder" && !isHalfNumber(number)) {
      setError("The number has to end in .5");
      return;
    }
    const problem = validateNewCall(call, authUser.uid, Date.now(), kind);
    if (problem) {
      setError(problem);
      return;
    }
    if (closeOption === "custom" && !customClose) {
      setError("Pick when picks close");
      return;
    }
    const closeProblem = validateCloseTime(closeTimeFor(closeChoice, Date.now(), call.deadline), Date.now(), call.deadline);
    if (closeProblem) {
      setError(closeProblem);
      return;
    }

    // you back your own call while posting it
    if (!side) {
      setError("Pick your side");
      return;
    }
    // out of tokens means 0. with tokens, pick an amount (None is fine) so it's never by accident
    if (stake === "" && tokens > 0) {
      setError("Pick how many tokens to put on it. None is fine");
      return;
    }
    const amount = stake === "" ? 0 : Number(stake);
    if (player) {
      // same checks as picking a side on any call
      const draft: Prediction = {
        id: "",
        text: call.text,
        creatorId: authUser.uid,
        subjectId: call.subjectId,
        subjectLabel: call.subjectLabel,
        arenaId: arena.id,
        deadline: call.deadline,
        status: "open",
        outcome: null,
        voidReason: null,
        createdAt: Date.now(),
        resolvedAt: null,
      };
      // the creator's own pick can be 0 tokens, same as the server allows
      const sideProblem = canTakeSide(draft, player, amount, false, Date.now(), true);
      if (sideProblem) {
        setError(sideProblem);
        return;
      }
    }

    setPosting(true);
    let id: string;
    try {
      const res = await httpsCallable<object, { id: string }>(functions, "createCall")({
        ...call,
        arenaId: arena.id,
        side,
        stake: amount,
        closes: closeChoice,
        kind,
        ...(kind === "overUnder" ? { number } : {}),
        ...(repeat && player?.plusOwned ? { repeat: true } : {}),
        ...(punishment.trim() && player?.plusOwned ? { punishment: punishment.trim() } : {}),
        // picks on yourself count for Glory unless the box is ticked
        selfGlory: !noSelfGlory,
        ...(kind === "multi" ? { options: options.map((o) => (o.uid ? { uid: o.uid } : { text: o.text })) } : {}),
      });
      id = res.data.id;
    } catch (err) {
      setError(errorText(err, "Something went wrong"));
      setPosting(false);
      return;
    }

    if (!shareAfter) {
      router.push(`/call/${id}`);
      return;
    }

    // phones only open the share sheet right after a tap. we just waited on the server, so it
    // might refuse. if it does (or there's no share sheet), the call page shows a share button
    const url = callInviteUrl(window.location.origin, id, arena.inviteCode, auth.currentUser?.uid);
    if (!navigator.share) {
      router.push(`/call/${id}?share=1`);
      return;
    }
    try {
      await navigator.share({ title: "Colosseum", text: `${call.text.trim()}. Pick a side:`, url });
      router.push(`/call/${id}`);
    } catch (err) {
      // closing the share sheet yourself is fine. anything else means it never opened
      const cancelled = err instanceof DOMException && err.name === "AbortError";
      router.push(cancelled ? `/call/${id}` : `/call/${id}?share=1`);
    }
  }

  // today as "2026-11-23" so the date picker can't go into the past
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  return (
    <main>
      <div className="title-bar">
        <h1>Make a call</h1>
        <Link href="/" className="icon-link" aria-label="Close">
          <CloseIcon />
        </Link>
      </div>

      {arenas.length === 0 && (
        <p className="muted">
          You need to be in an arena to make a call. <Link href="/">Make one on home</Link>, or open an invite link
          from a friend.
        </p>
      )}

      <form onSubmit={post} className="form">
        <div className="field">
          <span>What kind of call?</span>
          <div className="chips one-row kind-chips">
            {KINDS.map((k) => (
              <button key={k.value} type="button" className={kind === k.value ? "chip on" : "chip"} onClick={() => pickKind(k.value)}>
                {k.label}
                {isPlusKind(k.value) && <span className="plus-tag">PLUS</span>}
              </button>
            ))}
          </div>
          {isPlusKind(kind) && access === "free" && (
            <p className="free-call-note">
              Using your <strong>1 free Plus call</strong>. If the call doesn&apos;t count, you get it back.
            </p>
          )}
        </div>

        <label className="field">
          <span>{kind === "overUnder" ? "What are you counting?" : kind === "multi" ? "What's your question?" : "What's your call?"}</span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={MAX_CALL_TEXT}
            rows={kind === "overUnder" ? 2 : 3}
            placeholder={kind === "overUnder" ? exampleCount : kind === "multi" ? "Who leaves the party first on Friday?" : example}
          />
        </label>

        {kind === "overUnder" && (
          <div className="field">
            <span>The number</span>
            <div className="number-picker">
              <button type="button" className="step" onClick={() => setNumber(stepNumber(number, -1))} aria-label="Lower">
                −
              </button>
              <span className="the-number">{number}</span>
              <button type="button" className="step" onClick={() => setNumber(stepNumber(number, 1))} aria-label="Higher">
                +
              </button>
            </div>
          </div>
        )}

        <div className="field">
          <span>Which arena?</span>
          <div className="chips">
            {arenas.map((a) => (
              <button key={a.id} type="button" className={a.id === arena?.id ? "chip on" : "chip"} onClick={() => pickArena(a.id)}>
                {a.name}
              </button>
            ))}
            <button
              type="button"
              className="chip add-chip"
              onClick={() => setMakingArena(!makingArena)}
              aria-label="New arena"
            >
              <PlusIcon size={18} />
            </button>
          </div>
          {makingArena && <NewArenaForm onMade={pickArena} nested />}
        </div>

        {kind === "multi" && (
          <div className="field">
            <div className="field-head">
              <span>Options</span>
              <span className="field-note">
                {MIN_OPTIONS} to {MAX_OPTIONS}
              </span>
            </div>
            <ul className="option-list">
              {options.map((o, i) => (
                <li key={`${o.uid ?? o.text}-${i}`}>
                  <Avatar face={o.uid ? faceOf(o.uid, players) : { uid: `label:${o.text}`, name: o.text }} size={30} />
                  <span className="one-line">{optionLabel(o)}</span>
                  <button type="button" className="icon-button" onClick={() => removeOption(i)} aria-label={`Remove ${optionLabel(o)}`}>
                    <CloseIcon size={18} />
                  </button>
                </li>
              ))}
            </ul>
            {options.length < MAX_OPTIONS && !addingOption && (
              <button type="button" className="add-option" onClick={() => setAddingOption(true)}>
                + Add option (a person or your own text)
              </button>
            )}
            {addingOption && (
              <div className="option-adder">
                <div className="face-picker">
                  {friends
                    .filter((p) => !options.some((o) => o.uid === p.uid))
                    .map((p) => (
                      <button key={p.uid} type="button" className="face-choice" onClick={() => addOption({ uid: p.uid, text: "" })}>
                        <Avatar face={{ uid: p.uid, name: p.displayName, avatar: p.avatar }} size={44} />
                        <span>{p.displayName.split(" ")[0]}</span>
                      </button>
                    ))}
                </div>
                <div className="option-text-row">
                  <input
                    value={optionText}
                    onChange={(e) => setOptionText(e.target.value)}
                    maxLength={MAX_OPTION_TEXT}
                    placeholder="Or your own, like Nobody"
                  />
                  <button type="button" className="chip" disabled={!optionText.trim()} onClick={() => addOption({ uid: null, text: optionText.trim() })}>
                    Add
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {kind !== "multi" && (
        <div className="field">
          <span>Who&apos;s it about?</span>
          <div className="face-picker">
            {friends.map((p) => (
              <button
                key={p.uid}
                type="button"
                className={subjectId === p.uid ? "face-choice on" : "face-choice"}
                onClick={() => setSubjectId(p.uid)}
              >
                <Avatar face={{ uid: p.uid, name: p.displayName, avatar: p.avatar }} size={52} />
                <span>{p.displayName.split(" ")[0]}</span>
              </button>
            ))}
            <button
              type="button"
              className={subjectId === "other" ? "face-choice other on" : "face-choice other"}
              onClick={() => setSubjectId("other")}
            >
              <span className="other-circle">···</span>
              <span>Other</span>
            </button>
          </div>
          {subjectId === "other" && (
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={MAX_LABEL}
              placeholder="the weather, the game, the group chat"
            />
          )}
        </div>
        )}

        {/* the person it's about can pick a side too. by default that counts for Glory like anyone's */}
        {((kind !== "multi" && subjectId && subjectId !== "other") || (kind === "multi" && options.some((o) => o.uid))) && (
          <label className="check-row">
            <input type="checkbox" checked={noSelfGlory} onChange={(e) => setNoSelfGlory(e.target.checked)} />
            <span>No Glory for picks on yourself (the person it&apos;s about only wins or loses tokens)</span>
          </label>
        )}

        <div className="field">
          <span>When does it settle?</span>
          <div className="chips one-row">
            {PRESETS.map((p) => (
              <button
                key={p.value}
                type="button"
                className={preset === p.value ? "chip on" : "chip"}
                onClick={() => setPreset(p.value)}
              >
                {p.label}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <div className="date-time">
              <input type="date" value={customDate} min={today} onChange={(e) => setCustomDate(e.target.value)} aria-label="Settle date" />
              <input type="time" value={customTime} onChange={(e) => setCustomTime(e.target.value)} aria-label="Settle time" />
            </div>
          )}
          {/* the exact time, so it's easy to spot when it doesn't match what you wrote */}
          <span className="settle-date one-line">
            {Number.isFinite(deadline) ? `Settles ${dateAndClock(deadline)}` : "Pick a date to see when it settles"}
          </span>
        </div>

        <div className="field">
          <span>When do picks close?</span>
          <div className="chips one-row">
            {CLOSE_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                className={closeOption === o.value ? "chip on" : "chip"}
                onClick={() => setCloseOption(o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
          {closeOption === "custom" && (
            <input type="datetime-local" value={customClose} onChange={(e) => setCustomClose(e.target.value)} aria-label="Picks close at" />
          )}
          <span className="settle-date one-line">
            {Number.isFinite(closeAt) ? `Picks close ${dayAndClock(closeAt, now)}` : "Pick a time to see when picks close"}
          </span>
          {Number.isFinite(closeAt) && closeAt > deadline && <span className="error">Picks can&apos;t close after the call settles</span>}
        </div>

        {/* Plus: post the same call every week. free players see it locked, and tapping opens the store */}
        <div className="field">
          <div className="field-head">
            <span>Repeat</span>
            <span className="plus-tag">PLUS</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={repeat}
            className="repeat-row"
            onClick={() => (player?.plusOwned ? setRepeat(!repeat) : router.push("/plus"))}
          >
            <span className="repeat-row-top">
              <span>Post this call every week</span>
              <span className={repeat ? "toggle on" : "toggle"}>
                <span className="toggle-knob" />
              </span>
            </span>
            {repeat && <span className="repeat-note">A fresh copy posts every {repeatDay(now)} at noon. Each week settles on its own.</span>}
          </button>
        </div>

        {/* Plus: a punishment for whoever gets it wrong. free players see it locked, tapping opens the store */}
        <div className="field">
          <div className="field-head">
            <span>Punishment (optional)</span>
            <span className="plus-tag">PLUS</span>
          </div>
          {player?.plusOwned ? (
            <input
              value={punishment}
              onChange={(e) => setPunishment(e.target.value)}
              maxLength={MAX_PUNISHMENT}
              placeholder="Whoever's wrong buys the pizza"
              aria-label="Punishment for whoever's wrong"
            />
          ) : (
            <button type="button" className="repeat-row" onClick={() => router.push("/plus")}>
              <span className="repeat-row-top">
                <span>Add a punishment for whoever&apos;s wrong</span>
              </span>
            </button>
          )}
        </div>

        {kind === "multi" ? (
          <div className="field">
            <span>Your pick</span>
            {options.length === 0 ? (
              <span className="settle-date">Add options to pick one</span>
            ) : (
              <div className="chips">
                {options.map((o, i) => (
                  <button
                    key={`${o.uid ?? o.text}-${i}`}
                    type="button"
                    className={side === OPTION_IDS[i] ? "chip on" : "chip"}
                    onClick={() => {
                      setSide(OPTION_IDS[i]);
                      setError("");
                    }}
                  >
                    {optionLabel(o)}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
        <div className="field">
          <span>Your side</span>
          <div className="chips">
            <button type="button" className={side === "yes" ? "chip big yes on" : "chip big yes"} onClick={() => { setSide("yes"); setError(""); }}>
              {kind === "overUnder" ? "Over" : "Yes"}
              {kind === "overUnder" && <span className="sub">{sideHint({ kind, number }, "yes")}</span>}
            </button>
            <button type="button" className={side === "no" ? "chip big no on" : "chip big no"} onClick={() => { setSide("no"); setError(""); }}>
              {kind === "overUnder" ? "Under" : "No"}
              {kind === "overUnder" && <span className="sub">{sideHint({ kind, number }, "no")}</span>}
            </button>
          </div>
        </div>
        )}

        <div className="field">
          <span>How sure are you? · {player?.tokens ?? "..."} tokens</span>
          {tokens > 0 && (
            <div className="stake-chips">
              {stakeChoices.map((n) => (
                <button key={n} type="button" className={stake === String(n) ? "chip on" : "chip"} onClick={() => setStake(String(n))}>
                  {n === 0 ? "None" : n === tokens ? `All ${n}` : n}
                </button>
              ))}
            </div>
          )}
          {tokens > 0 && (
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={player?.tokens}
            step={1}
            value={stake}
            onChange={(e) => setStake(e.target.value)}
            placeholder="Or type an amount"
            aria-label="Tokens"
          />
          )}
        </div>

        {/* a cream and gold switch instead of the phone's blue checkbox */}
        <button type="button" role="switch" aria-checked={shareAfter} className="toggle-row" onClick={() => setShareAfter(!shareAfter)}>
          <span className={shareAfter ? "toggle on" : "toggle"}>
            <span className="toggle-knob" />
          </span>
          <span>Send it to the group chat after I post</span>
        </button>

        {player?.tokens === 0 && (
          <p className="muted">You&apos;re out of tokens, so you&apos;ll back this one with none. You get {DAILY_TOKENS} more tomorrow.</p>
        )}

        {error && <p className="error">{error}</p>}

        <button type="submit" className="main" disabled={posting || arenas.length === 0}>
          {posting ? "Posting..." : "Post call"}
        </button>
        <p className="muted small">If nobody else picks a side, it won&apos;t count. No tokens won or lost.</p>
      </form>
    </main>
  );
}
