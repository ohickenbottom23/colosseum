"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { collection, doc, getDoc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions, auth } from "@/firebase";
import Landing from "../../Landing";
import SharedCallInvite from "../../SharedCallInvite";
import ShareButton from "../../ShareButton";
import TakeDown from "../../TakeDown";
import DisputeBox from "../../DisputeBox";
import ResultSummary from "../../ResultSummary";
import { CallRing, ringState, SelfTag } from "../../ui/SplitRing";
import OptionBars from "../../ui/OptionBars";
import MultiSettleSheet from "../../MultiSettleSheet";
import AvatarStack from "../../ui/AvatarStack";
import Avatar, { faceOf } from "../../ui/Avatar";
import { BackIcon, RepeatIcon } from "../../ui/Icons";
import { repeatDay } from "@/lib/repeats";
import { SideFaces, subjectFace } from "../../CallCard";
import { useArenaMember, useAuthUser, usePlayer, usePlayers } from "@/hooks";
import { callInviteUrl, callText, dayAndClock, formatGlory, resultLine, settleSummary, statusLine, timeLeft, voidReasonText, errorText } from "@/format";
import { canDelete, canResolve, canTakeSide, isAbout, isEarly, picksCloseAt, previewIfRight } from "@/lib/resolve";
import { isPlusKind, kindOf, PUSH, settleLabel, sideHint, sideName, sidesOf } from "@/lib/kinds";
import SidePill from "../../ui/SidePill";
import { choiceClass, choiceStyle } from "../../ChatCards";
import { DAILY_TOKENS, RESOLVE_WINDOW_MS, START_GLORY } from "@/lib/constants";
import { formatMultiplier, rankOutlook, sideMultiplier } from "@/lib/ranks";
import { Arena, Position, Prediction, PublicPreview, Side } from "@/lib/types";
import PersonLink from "../../ui/PersonLink";
import { CallReactions } from "../../ui/Reactions";
import Punishment from "../../ui/Punishment";


// the call page itself. page.tsx wraps it so link previews (generateMetadata) can run on the server
export default function CallView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const inviteCode = params.get("i"); // shared links carry the arena's invite code
  const sideFromLink = params.get("side"); // "Prove them wrong" on home picks the side for you
  const justPosted = params.get("share") === "1"; // came from posting, and the share sheet didn't open
  const disputeFromLink = params.get("dispute") === "1"; // "Dispute it" on the result screen
  const { authUser, loading, ready } = useAuthUser();
  const uid = authUser?.uid ?? null;
  const players = usePlayers(authUser?.uid ?? null);
  const player = usePlayer(uid);

  // with an invite code we join the arena first, then load the call
  const [joined, setJoined] = useState(!inviteCode);
  const [joinError, setJoinError] = useState("");
  // what a signed out person sees from a shared link, before they join: the call's public
  // preview (only open calls have one), and the arena's name from the invite code
  const [publicPreview, setPublicPreview] = useState<PublicPreview | null>(null);
  const [inviteArena, setInviteArena] = useState<string | null>(null);
  const [previewChecked, setPreviewChecked] = useState(false);
  const [arenaChecked, setArenaChecked] = useState(false);
  const [arena, setArena] = useState<Arena | null>(null);

  const [call, setCall] = useState<Prediction | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [positions, setPositions] = useState<Position[]>([]);
  // your Glory and rank in this call's arena, for "If you're right"
  const myMember = useArenaMember(call?.arenaId ?? null, uid);

  const [side, setSide] = useState<Side | null>(sideFromLink); // checked against the call's sides below
  const [stake, setStake] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  // settling, for the creator after the deadline
  const [outcome, setOutcome] = useState<Side | null>(null);
  const [settleError, setSettleError] = useState("");
  const [settling, setSettling] = useState(false);
  const [settleSheet, setSettleSheet] = useState(false); // multiple choice settles in a sheet
  const [settlingEarly, setSettlingEarly] = useState(false); // the creator tapped Settle early


  // signed out: show the call from its public preview so they know what they're joining.
  // the rules let anyone read a preview, but never the call itself
  useEffect(() => {
    if (loading || authUser) return;
    getDoc(doc(db, "previews", id))
      .then((snap) => setPublicPreview(snap.exists() ? (snap.data() as PublicPreview) : null))
      .catch(() => setPublicPreview(null))
      .finally(() => setPreviewChecked(true));
  }, [loading, authUser, id]);

  // no preview (the call's settled) but the link is still an invite: show the arena instead
  useEffect(() => {
    if (loading || authUser || !inviteCode || !previewChecked || publicPreview) return;
    httpsCallable<{ code: string }, { arena: { name: string } }>(functions, "previewInvite")({ code: inviteCode })
      .then((res) => setInviteArena(res.data.arena.name))
      .catch(() => setInviteArena(null))
      .finally(() => setArenaChecked(true));
  }, [loading, authUser, inviteCode, previewChecked, publicPreview]);

  // signed in with an invite: join the arena (does nothing if you're already in it), then drop
  // the code from the address bar so a refresh doesn't do it again
  useEffect(() => {
    if (!authUser || !ready || !inviteCode || joined) return;
    httpsCallable(functions, "joinArena")({ code: inviteCode })
      .then(() => router.replace(`/call/${id}`))
      .catch((err) => setJoinError(errorText(err, "Couldn't join the arena")))
      .finally(() => setJoined(true));
  }, [authUser, ready, inviteCode, joined, id, router]);

  // the call itself
  useEffect(() => {
    if (!authUser || !joined) return;
    return onSnapshot(
      doc(db, "predictions", id),
      (snap) => {
        setCall(snap.exists() ? (snap.data() as Prediction) : null);
        setNotFound(!snap.exists());
      },
      () => setNotFound(true)
    );
  }, [authUser, id, joined]);

  // the arena it's in, for its name and the invite code in share links
  const callArenaId = call?.arenaId ?? null;
  useEffect(() => {
    if (!callArenaId) return;
    return onSnapshot(
      doc(db, "arenas", callArenaId),
      (snap) => setArena(snap.exists() ? (snap.data() as Arena) : null),
      () => setArena(null)
    );
  }, [callArenaId]);

  // everyone who picked a side
  useEffect(() => {
    if (!authUser || !joined) return;
    return onSnapshot(
      collection(db, "predictions", id, "positions"),
      (snap) => setPositions(snap.docs.map((d) => d.data() as Position)),
      () => setPositions([])
    );
  }, [authUser, id, joined]);

  if (notFound) {
    return (
      <main>
        <Link href="/" className="back">← Back</Link>
        {joinError && <p className="error">{joinError}</p>}
        <p>This call doesn&apos;t exist, or it&apos;s in an arena you&apos;re not in. Ask a friend in it for an invite link.</p>
      </main>
    );
  }
  // opened a shared link while signed out. sign in right here so they stay on this call
  if (!loading && !authUser && publicPreview) {
    return <SharedCallInvite arenaName={publicPreview.arenaName} preview={publicPreview} canJoin={!!inviteCode} />;
  }
  if (!loading && !authUser && inviteArena) return <SharedCallInvite arenaName={inviteArena} preview={null} canJoin />;
  // still looking those up
  if (!loading && !authUser && (!previewChecked || (inviteCode && !arenaChecked))) return <main><p>Loading...</p></main>;
  // signed out and the call can't be previewed (an old or broken link): the plain landing
  if (!loading && !authUser) return <Landing tagline="A friend sent you a call. Sign in to see it and pick a side." />;
  if (!authUser || !call) return <main><p>Loading...</p></main>;

  const nameOf = (u: string) => players.find((p) => p.uid === u)?.displayName ?? "Someone";
  const kind = kindOf(call);
  // a side from a link ("?side=yes") only counts if it's really one of this call's sides
  if (side && !sidesOf(call).includes(side)) setSide(null);
  const about = call.subjectId ? nameOf(call.subjectId) : call.subjectLabel;
  const now = Date.now();
  const mine = positions.find((p) => p.uid === authUser.uid);
  const yes = positions.filter((p) => p.side === "yes");
  const no = positions.filter((p) => p.side === "no");
  const closeAt = picksCloseAt(call);
  const canStillPick = call.status === "open" && now < closeAt;

  // what you'd get if you're right, recalculated as you type a stake
  const amount = Number(stake);
  const validStake = !!player && Number.isInteger(amount) && amount >= 1 && amount <= player.tokens;
  // a pick on a call about yourself counts for Glory like anyone's, unless the creator turned that off
  const isSelf = isAbout(call, authUser.uid);
  const selfTokensOnly = isSelf && !call.selfGlory;
  const preview = side && validStake ? previewIfRight(positions, authUser.uid, side, amount, isSelf, !!call.selfGlory) : null;

  // what each side returns. once you've typed a stake it counts yours, like the real thing would
  const myStake = validStake ? { uid: authUser.uid, stake: amount } : undefined;
  const returnOf = (s: Side) => {
    const m = sideMultiplier(positions, s, myStake);
    return m ? `${formatMultiplier(m)} return` : "";
  };
  const myMultiplier = side && myStake ? sideMultiplier(positions, side, myStake) : null;

  // quick stake buttons: 10, 25, 50 if you have that many, and everything you've got
  const stakeChoices = player ? [...new Set([10, 25, 50].filter((n) => n < player.tokens).concat(player.tokens))] : [];

  // would this pick rank you up if you're right, or drop you if you're wrong?
  const outlook =
    preview && !selfTokensOnly
      ? rankOutlook(myMember ?? { glory: START_GLORY, rankTier: 1, onTheLine: false }, amount, preview.gloryChange)
      : null;
  const isCreator = call.creatorId === authUser.uid;
  const waitingOnResult = call.status === "open" && now >= call.deadline;
  // null means the creator can settle it right now (before the deadline too, that's settling early)
  const settleProblem = canResolve(call, authUser.uid, now);
  const early = isEarly(call, now);

  async function backIt() {
    if (!player || !call || !side) return;
    setError("");
    const amount = Number(stake);

    // check here for a quick answer. the server checks again for real
    const problem = canTakeSide(call, player, amount, false, Date.now());
    if (problem) {
      setError(problem);
      return;
    }

    setSaving(true);
    try {
      await httpsCallable(functions, "takeSide")({ predictionId: call.id, side, stake: amount });
    } catch (err) {
      setError(errorText(err, "Something went wrong"));
    }
    setSaving(false);
  }

  async function settleIt() {
    if (!call || !outcome) return;
    setSettleError("");
    setSettling(true);
    try {
      await httpsCallable(functions, "resolveCall")({ predictionId: call.id, outcome });
    } catch (err) {
      setSettleError(errorText(err, "Something went wrong"));
    }
    setSettling(false);
    setOutcome(null);
  }

  return (
    <main>
      <div className="top-bar">
        <Link href="/" className="icon-link" aria-label="Back">
          <BackIcon />
        </Link>
        {call.text && arena && (
          <ShareButton
            url={callInviteUrl(window.location.origin, call.id, arena.inviteCode, auth.currentUser?.uid)}
            text={`${call.text}. Pick a side:`}
            className="share-top"
            icon
          />
        )}
      </div>

      {/* who it's about, who made it, and where */}
      <div className="call-who">
        <Avatar face={subjectFace(call, (u) => faceOf(u, players))} size={48} link />
        <div>
          {/* Plus kinds say what they are */}
          {isPlusKind(kind) && (
            <p className="call-kind">
              <span className="plus-tag">PLUS</span> {kind === "overUnder" ? "Over/under" : "Multiple choice"}
            </p>
          )}
          {about && (
            <p className="call-who-about">
              About {call.subjectId ? <PersonLink uid={call.subjectId}>{about}</PersonLink> : about}
            </p>
          )}
          <p className="call-who-by">
            <PersonLink uid={call.creatorId}>{nameOf(call.creatorId)}</PersonLink> made this call{arena && <> in {arena.name}</>}
          </p>
        </div>
      </div>

      <p className={call.text ? "call-big" : "call-big removed"}>{callText(call.text)}</p>
      {call.text && <Punishment text={call.punishment} />}
      {/* the number on an over/under */}
      {kind === "overUnder" && call.text && (
        <div className="number-card">
          <span className="label">The number</span>
          <span className="number-card-value">{call.number}</span>
        </div>
      )}
      {call.status === "open" && (
        <div className="call-when">
          <span className="closes one-line">{statusLine(call, closeAt, now, nameOf(call.creatorId))}</span>
          {call.repeating && (
            <span className="repeat-chip">
              <RepeatIcon size={14} /> Every {repeatDay(call.repeatNextAt ?? call.createdAt)}
            </span>
          )}
          {now < call.deadline && <span className="settles one-line">Settles {dayAndClock(call.deadline, now)}</span>}
        </div>
      )}

      {/* just posted, and the share sheet couldn't open on its own */}
      {justPosted && call.text && arena && (
        <div className="panel just-posted">
          <p>Your call is up. Send it to the group chat so people pick a side.</p>
          <ShareButton
            url={callInviteUrl(window.location.origin, call.id, arena.inviteCode, auth.currentUser?.uid)}
            text={`${call.text}. Pick a side:`}
            label="Share to the group chat"
            className="main"
            icon
          />
        </div>
      )}

      {/* how it ended */}
      {(call.status === "resolved" || call.status === "disputed") && (
        <ResultSummary
          call={call}
          positions={positions}
          arena={arena}
          myUid={authUser.uid}
          nameOf={nameOf}
          faceFor={(u) => faceOf(u, players)}
        />
      )}
      {call.status === "void" && (
        <div className="result">
          <h3>Didn&apos;t count</h3>
          <p>
            {voidReasonText(call.voidReason, nameOf(call.creatorId))}{" "}
            {call.voidReason === "subject_killed" ? "Nobody else won or lost tokens." : "Nobody won or lost tokens."}
          </p>
          {mine?.result && call.voidReason === "subject_killed" && <p>{resultLine(mine, true)}.</p>}
        </div>
      )}

      {/* dispute a settled call, vote on one, or how the vote went */}
      {(call.status === "resolved" || call.status === "disputed") && (
        <DisputeBox
          call={call}
          positions={positions}
          memberIds={arena?.memberIds ?? []}
          myUid={authUser.uid}
          nameOf={nameOf}
          startOpen={disputeFromLink}
        />
      )}

      {/* who's on each side and how much is on it */}
      {kind === "multi" ? (
        <section className="multi-pick">
          <div className="section-head">
            <h2>{canStillPick && !mine ? "Pick one" : "Options"}</h2>
            <span className="pot-note">Pot {positions.reduce((sum, p) => sum + p.stake, 0)}</span>
          </div>
          <OptionBars
            call={call}
            positions={positions}
            state={ringState(call, now)}
            faceFor={(u) => faceOf(u, players)}
            big
            picked={side}
            onPick={canStillPick && !mine && player && player.tokens > 0 ? setSide : undefined}
            mine={myStake}
          />
        </section>
      ) : (
      <div className="panel sides">
        <CallRing call={call} positions={positions} now={now} big />
        <SideFaces positions={positions} faceFor={(u) => faceOf(u, players)} size={30} ring="var(--garnet-deep)" link />
      </div>
      )}

      {/* before the deadline the creator can settle early. it starts as one quiet button */}
      {call.status === "open" && early && isCreator && !settleProblem && !settlingEarly && (
        <button type="button" className="secondary settle-early" onClick={() => setSettlingEarly(true)}>
          Settle early
        </button>
      )}

      {/* the creator settles it after the deadline, or early once they've tapped Settle early */}
      {call.status === "open" && isCreator && !settleProblem && (waitingOnResult || settlingEarly) && (
        <div className="form settle">
          <div className="field">
            <span>{early ? "Settle early: what happened?" : `What happened? ${timeLeft(call.deadline + RESOLVE_WINDOW_MS, now)} to settle`}</span>
            {kind === "multi" ? (
              <>
                <button type="button" className="main" onClick={() => setSettleSheet(true)}>
                  Settle it
                </button>
                <MultiSettleSheet
                  open={settleSheet}
                  onClose={() => setSettleSheet(false)}
                  call={call}
                  positions={positions}
                  arena={arena}
                  myUid={authUser.uid}
                  nameOf={nameOf}
                  faceFor={(u) => faceOf(u, players)}
                  early={early}
                />
              </>
            ) : !outcome ? (
              <>
                <div className="settle-buttons">
                  {sidesOf(call).map((s) => (
                    <button key={s} type="button" className={choiceClass(call, s)} style={choiceStyle(call, s)} onClick={() => setOutcome(s)}>
                      {settleLabel(call, s)}
                    </button>
                  ))}
                </div>
                {/* nobody wins or loses: everyone's tokens back */}
                <button type="button" className="secondary push-button" onClick={() => setOutcome(PUSH)}>
                  Push (refund everyone)
                </button>
              </>
            ) : (
              <>
                {/* nothing is saved until they confirm, and it says exactly what it'll do */}
                <p className="settle-confirm">
                  <strong>{early ? "Settle early" : "Settle"} as {sideName(call, outcome)}?</strong>{" "}
                  {early && "Picks close now, so nobody else can pick a side. "}
                  {settleSummary(call, positions, outcome, authUser.uid, nameOf)}
                </p>
                <p className="muted settle-note">
                  Glory updates right away. Anyone who picked a side can dispute it for 24 hours.
                </p>
                <button className="main" onClick={settleIt} disabled={settling}>
                  {settling ? "Settling..." : `Settle as ${sideName(call, outcome)}`}
                </button>
                <button className="secondary" onClick={() => setOutcome(null)} disabled={settling}>
                  Go back
                </button>
              </>
            )}
          </div>
          {settleError && <p className="error">{settleError}</p>}
        </div>
      )}

      {waitingOnResult && isCreator && settleProblem && (
        <p className="muted">The time to settle this is up. It won&apos;t count, and everyone gets their tokens back.</p>
      )}

      {waitingOnResult && !isCreator && (
        <p className="muted one-line">Waiting on {nameOf(call.creatorId).split(" ")[0]} to settle</p>
      )}

      {mine ? (
        call.status === "open" && (
          <p className="picked">
            You picked <SidePill call={call} side={mine.side} /> {mine.stake === 0 ? "with no stake" : `with ${mine.stake} tokens`}{" "}
            {mine.onSelf && <SelfTag />}
          </p>
        )
      ) : !canStillPick ? (
        call.status === "open" && !waitingOnResult && <p className="muted one-line">{statusLine(call, closeAt, now, nameOf(call.creatorId))}</p>
      ) : !player ? (
        <p>Loading...</p>
      ) : player.tokens === 0 ? (
        <p className="muted">You&apos;re out of tokens. You get {DAILY_TOKENS} more tomorrow.</p>
      ) : (
        <div className="form">
          {kind !== "multi" && (
          <div className="field">
            <span>Your side</span>
            <div className="chips">
              {(["yes", "no"] as Side[]).map((s) => (
                <button key={s} type="button" className={side === s ? `chip big ${s} on` : `chip big ${s}`} onClick={() => setSide(s)}>
                  {sideName(call, s)}
                  {/* "1.6x return", or on an over/under "4 or fewer · 1.8x" */}
                  {(sideHint(call, s) || returnOf(s)) && (
                    <span className="sub">{[sideHint(call, s), sideHint(call, s) ? returnOf(s).replace(" return", "") : returnOf(s)].filter(Boolean).join(" · ")}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
          )}

          <div className="field">
            <span>How sure are you? · {player.tokens} tokens</span>
            <div className="stake-chips">
              {stakeChoices.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={stake === String(n) ? "chip on" : "chip"}
                  onClick={() => setStake(String(n))}
                >
                  {n === player.tokens ? `All ${n}` : n}
                </button>
              ))}
            </div>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={player.tokens}
              step={1}
              value={stake}
              onChange={(e) => setStake(e.target.value)}
              placeholder="Or type an amount"
              aria-label="Tokens"
            />
          </div>

          {preview && (
            <div className="estimate">
              <p className="estimate-label">If you&apos;re right</p>
              <div className="estimate-grid">
                <div>
                  <span className="big-number">{myMultiplier ? formatMultiplier(myMultiplier) : "—"}</span>
                  <span className="estimate-unit">Return</span>
                </div>
                <div>
                  {/* profit: what you get back on top of your own stake */}
                  <span className="big-number">+{preview.tokenChange - amount}</span>
                  <span className="estimate-unit">Tokens</span>
                </div>
                <div>
                  <span className="big-number glory">{selfTokensOnly ? "0" : `+${formatGlory(preview.gloryChange)}`}</span>
                  <span className="estimate-unit">Glory</span>
                </div>
              </div>
              {selfTokensOnly && <p className="outlook">Picks on yourself win tokens, not Glory, on this call.</p>}
              {/* a win only counts what the other side put in, and so far nobody has */}
              {!selfTokensOnly && preview.gloryChange === 0 && (
                <p className="outlook">Nobody&apos;s on the other side yet. Glory and tokens come from what they put in.</p>
              )}
              {outlook?.upTo && <p className="outlook up">Ranks you up to {outlook.upTo}</p>}
              {outlook?.dropTo && <p className="outlook drop">Lose this and you drop to {outlook.dropTo}</p>}
              <p className="small-left">Estimate. It changes as more people pick a side.</p>
            </div>
          )}

          {error && <p className="error">{error}</p>}

          <button className="main" onClick={backIt} disabled={!side || !stake || saving}>
            {saving ? "Saving..." : !side ? "Pick a side" : validStake ? `Back ${sideName(call, side)} with ${amount}` : `Back ${sideName(call, side)}`}
          </button>
          <p className="muted small">
            {kind === "multi" ? "Everyone who picks the winner splits the pot by stake." : "You can't switch sides once you pick."}
          </p>
        </div>
      )}
      {/* reactions are the only commentary on a call now. real conversation happens in Chat */}
      {call.text && (
        <section className="call-reactions">
          <h2>Reactions</h2>
          <CallReactions callId={call.id} myUid={authUser.uid} />
        </section>
      )}

      {/* the creator can stop a repeating call. this copy still settles as normal */}
      {call.repeating && isCreator && (
        <button
          type="button"
          className="link-button stop-repeat"
          onClick={() => httpsCallable(functions, "stopRepeat")({ predictionId: call.id }).catch((err) => setError(errorText(err)))}
        >
          Stop posting this every week
        </button>
      )}

      {/* the person it's about can always take it down until it's settled */}
      {!canDelete(call, authUser.uid) && (
        <TakeDown
          callId={call.id}
          myStake={mine?.stake ?? null}
          label="This call is about you. Take it down"
          onDone={() => router.push("/")}
        />
      )}
    </main>
  );
}
