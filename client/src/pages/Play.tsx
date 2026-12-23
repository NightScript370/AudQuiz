import { useEffect, useRef, useState } from "react";
import Field from "../components/Field";
import { Link, useSearchParams } from "react-router-dom";
import { emit, getSocket, useCountdown, OPTION_LETTERS, OPTION_SHAPES } from "../lib";
import { answerTextSide, MAX_NAME_LENGTH, ROOM_CODE_LENGTH, type PlayerState } from "../../../shared/types";
import { LanguageMenu, ruleText, teamLabel, useT } from "../i18n";
import { DisplayButton, displayClass, usePlayerDisplay } from "../components/PlayerDisplay";
import LiveRegion from "../components/LiveRegion";
import { useLiveGame } from "../reveal";
import ConnectionNotice from "../components/ConnectionNotice";
import ConfirmPicks from "../components/ConfirmPicks";
import CodeText from "../components/CodeText";
import { plainText } from "../../../shared/richText";

const SESSION = "audquiz.player";

export default function Play() {
  const t = useT();
  const display = usePlayerDisplay();
  const [params] = useSearchParams();
  const [step, setStep] = useState<"code" | "name" | "game" | "closed">("code");
  // Why the game screen went away (shown on the "closed" screen).
  const [closedReason, setClosedReason] = useState<"closed" | "gone">("closed");
  const [code, setCode] = useState((params.get("code") ?? "").toUpperCase());
  const [quizTitle, setQuizTitle] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<PlayerState | null>(null);
  /** Shown on the join page after the host removed this player. */
  const [kicked, setKicked] = useState(false);
  useLiveGame(state !== null);

  useEffect(() => {
    const socket = getSocket();
    const onState = (s: PlayerState) => {
      setState(s);
      setStep("game");
    };
    const onClosed = () => {
      sessionStorage.removeItem(SESSION);
      setClosedReason("closed");
      setStep("closed");
    };
    // The host removed this player: back to the join page.
    const onKicked = () => {
      sessionStorage.removeItem(SESSION);
      setState(null);
      setCode("");
      setName("");
      setError("");
      setKicked(true);
      setStep("code");
    };
    // Resume after reload / phone sleep.
    const resume = async () => {
      const saved = sessionStorage.getItem(SESSION);
      if (!saved) return;
      const ack = await emit("player:resume", JSON.parse(saved));
      if (!ack.ok) {
        // The room is gone (closed, or the server restarted): don't leave the old game on screen.
        sessionStorage.removeItem(SESSION);
        setState(null);
        setStep((s) => {
          if (s !== "game") return s;
          setClosedReason("gone");
          return "closed";
        });
      }
    };
    socket.on("player:state", onState);
    socket.on("room:closed", onClosed);
    socket.on("player:kicked", onKicked);
    socket.on("connect", resume);
    resume();
    return () => {
      socket.off("player:state", onState);
      socket.off("room:closed", onClosed);
      socket.off("player:kicked", onKicked);
      socket.off("connect", resume);
    };
  }, []);

  async function checkCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setKicked(false);
    const ack = await emit<{ code: string; quizTitle: string }>("player:check", { code });
    setBusy(false);
    if (!ack.ok) return setError(ack.error ?? t.server.noGame());
    setQuizTitle(ack.data!.quizTitle);
    setStep("name");
  }

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const ack = await emit<{ code: string; token: string }>("player:join", { code, name });
    setBusy(false);
    if (!ack.ok) return setError(ack.error ?? t.play.couldNotJoin);
    sessionStorage.setItem(SESSION, JSON.stringify(ack.data));
  }

  async function leave() {
    if (!confirm(t.play.leaveConfirm)) return;
    await emit("player:leave");
    sessionStorage.removeItem(SESSION);
    setState(null);
    setCode("");
    setName("");
    setError("");
    setStep("code");
  }

  if (step === "game" && state) return <><ConnectionNotice /><PlayerGame state={state} onLeave={leave} /></>;

  return (
    <main className={`phone ${displayClass(display)}`}>
      <div className="phone-join-bar">
        <LanguageMenu />
        <DisplayButton />
      </div>
      <div className="phone-center">
        <Link to="/" className="logo big" aria-label="AudQuiz">Aud<span>Quiz</span></Link>
        <h1 className="sr-only">{t.home.join}</h1>
        {step === "closed" && (
          <>
            <p role="status">{closedReason === "closed" ? t.play.closedThanks : t.play.noLongerRunning}</p>
            <button onClick={() => { setStep("code"); setState(null); setCode(""); }}>{t.play.joinAnother}</button>
          </>
        )}
        {step === "code" && kicked && <p className="error flush" role="alert">{t.play.removed}</p>}
        {step === "code" && (
          <form className="join-form" onSubmit={checkCode}>
            <Field label={t.play.gameCode}>
            <input
              className="code"
              value={code}
              maxLength={ROOM_CODE_LENGTH}
              autoFocus
              autoComplete="off"
              aria-describedby={error ? "join-error" : undefined}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            />
            </Field>
            <button className="primary big" disabled={busy || code.length !== ROOM_CODE_LENGTH}>{t.play.enter}</button>
          </form>
        )}
        {step === "name" && (
          <form className="join-form" onSubmit={join}>
            <div className="muted" dir="auto">{quizTitle}</div>
            <Field label={t.play.yourName}>
            <input
              value={name}
              maxLength={MAX_NAME_LENGTH}
              autoFocus
              dir="auto"
              aria-describedby={error ? "join-error" : undefined}
              onChange={(e) => setName(e.target.value)}
            />
            </Field>
            <button className="primary big" disabled={busy || !name.trim()}>{t.common.join}</button>
            <button type="button" onClick={() => { setStep("code"); setError(""); }}>{t.common.back}</button>
          </form>
        )}
        {error && <div className="error" id="join-error" role="alert">{error}</div>}
      </div>
    </main>
  );
}

/** Counts up from 0 to `to` over ~0.8 s (instantly with reduced motion). */
function useCountUp(to: number): number {
  const [n, setN] = useState(0);
  const raf = useRef(0);
  useEffect(() => {
    if (to <= 0 || document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setN(to);
      return;
    }
    const start = performance.now();
    const tick = (time: number) => {
      const k = Math.min(1, (time - start) / 800);
      setN(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [to]);
  return n;
}

/** "#4 of 23 · 120 pts behind Ada", or the lead when first. */
function StandingLine({ state }: { state: PlayerState }) {
  const t = useT().play;
  const s = state.standing;
  if (!state.rank || !s) return null;
  let gap = "";
  if (s.ahead) gap = t.behind(s.ahead.gap, s.ahead.name);
  else if (s.leadBy === 0) gap = t.tiedFirst;
  else if (s.leadBy !== null) gap = t.leadBy(s.leadBy);
  return (
    <div className="phone-standing">
      <div className="phone-rank">#{state.rank} <span>{t.rankOf(s.of)}</span></div>
      {gap && <div className="phone-gap">{gap}</div>}
    </div>
  );
}

/** An answer's words for the phone: its text, or "Answer B (picture)". */
function optionWords(t: ReturnType<typeof useT>, text: string, i: number) {
  return text || t.play.pictureAnswer(OPTION_LETTERS[i]);
}

function ResultScreen({ state, r }: { state: PlayerState; r: NonNullable<PlayerState["result"]> }) {
  const t = useT();
  const shown = useCountUp(r.points);
  const display = usePlayerDisplay();
  const right = display.showText && state.text?.correct && (state.text.correct.length || state.selectAll) ? (
    <p className="phone-right-answer">
      {t.play.rightAnswer}{" "}
      {!state.text.correct.length && <span className="phone-right-option">{t.play.none}</span>}
      {state.text.correct.map((k) => (
        <span key={k} dir="auto" className="phone-right-option">{OPTION_LETTERS[k]}. <CodeText text={optionWords(t, state.text!.options[k], k)} /></span>
      ))}
    </p>
  ) : null;
  if (r.voided) {
    return (
      <>
        <div className="result-badge" aria-hidden="true">🚫</div>
        <h2 className="flush">{t.play.voided}</h2>
        <p className="muted">{t.play.voidedText}</p>
        <StandingLine state={state} />
      </>
    );
  }
  return (
    <>
      <div className="result-badge" aria-hidden="true">{r.correct ? "✅" : r.partial ? "🌓" : "❌"}</div>
      <h2 className="flush">{resultTitle(t, state, r)}</h2>
      {r.partial && <p className="flush">{t.play.partlyDetail(r.partial.found, r.partial.total, r.partial.wrong)}</p>}
      {r.points > 0 && <p className="phone-points">+{shown}</p>}
      {r.streak >= 2 && (
        <p className="phone-streak"><span aria-hidden="true">🔥 </span>{t.play.inARow(r.streak)}{r.streakBonus > 0 ? ` · ${t.play.streakBonus(r.streakBonus)}` : ""}</p>
      )}
      {right}
      <StandingLine state={state} />
    </>
  );
}

function resultTitle(t: ReturnType<typeof useT>, state: PlayerState, r: NonNullable<PlayerState["result"]>): string {
  return r.correct ? t.play.correct : r.partial ? t.play.partly : state.answered === null ? t.play.noAnswer : t.play.notQuite;
}

/** What a screen reader hears when the phone's screen changes. */
function announcement(t: ReturnType<typeof useT>, state: PlayerState, showText: boolean, chosen: number[] | null): string {
  const r = state.result;
  switch (state.phase) {
    case "lobby":
      return t.play.youreIn;
    case "question":
      if (chosen !== null) return t.play.lockedIn;
      if (state.awaitingMedia) return state.mascotHolds ? t.play.answersAfterMascot : t.play.answersAfterClip;
      if (!state.canAnswer) return t.play.joinedDuring;
      return [t.play.question(state.questionIndex + 1), showText && state.text ? state.text.question : "", state.selectAll ? t.stage.selectAll : t.play.chooseAnswer].filter(Boolean).join(". ");
    case "reveal":
      if (!r) return t.play.scoreFromNext;
      if (r.voided) return t.play.voided;
      return `${resultTitle(t, state, r)}${r.points ? ` +${r.points}` : ""}`;
    case "final":
      return t.play.gameOver;
    case "elimination":
      return state.royale?.eliminatedNow ? t.play.eliminated : state.royale?.eliminated ? t.play.spectating : t.play.survived;
    default:
      return "";
  }
}

/**
 * The game on a player's phone. With `preview` (the quiz editor) nothing is sent to the
 * server and no socket events are listened to.
 */
export function PlayerGame({ state, onLeave, preview = false }: { state: PlayerState; onLeave: () => void; preview?: boolean }) {
  const t = useT();
  const display = usePlayerDisplay();
  const secondsLeft = useCountdown(state.endsAt, state.serverNow);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<number[] | null>(null);
  /** Select-all: the answers ticked but not sent yet. */
  const [ticked, setTicked] = useState<number[]>([]);

  useEffect(() => {
    setPending(null);
    setTicked([]);
    setError("");
  }, [state.questionIndex, state.phase]);

  // "The host renamed you to …", shown for a few seconds.
  const [renamedTo, setRenamedTo] = useState("");
  useEffect(() => {
    if (preview) return;
    const socket = getSocket();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onRenamed = ({ name }: { name: string }) => {
      setRenamedTo(name);
      clearTimeout(timer);
      timer = setTimeout(() => setRenamedTo(""), 6000);
    };
    socket.on("player:renamed", onRenamed);
    return () => {
      socket.off("player:renamed", onRenamed);
      clearTimeout(timer);
    };
  }, [preview]);
  const renameNotice = renamedTo && <div className="rename-notice" role="status">{t.play.renamed(renamedTo)}</div>;

  async function answer(picks: number[]) {
    if (pending !== null) return;
    setPending(picks);
    if (preview) return;
    const ack = await emit("player:answer", state.selectAll ? { picks } : { optionIndex: picks[0] });
    if (!ack.ok) {
      setError(ack.error ?? t.play.couldNotSend);
      setPending(null);
    } else {
      navigator.vibrate?.(40); // a short buzz: the answer counted (Android; iPhones ignore it)
    }
  }

  const chosen = state.phase === "question" ? state.answered ?? pending : null;
  const toggle = (i: number) => setTicked((list) => (list.includes(i) ? list.filter((k) => k !== i) : [...list, i].sort((a, b) => a - b)));
  // Spoken when the screen changes; the countdown is spoken at 10 and 5 seconds.
  const spoken = announcement(t, state, display.showText, chosen);
  const timeWarning = state.phase === "question" && chosen === null && state.canAnswer && (secondsLeft === 10 || secondsLeft === 5) ? t.play.timeLeft(secondsLeft) : "";

  const header = (
    <header className="stage-bar phone-bar">
      <span className="pill" dir="auto">{state.name}</span>
      {state.team && (
        <span className="pill phone-team" style={{ background: state.team.color }} dir="auto">{teamLabel(t, state.team)}</span>
      )}
      <div className="spacer" />
      {state.phase === "question" && secondsLeft !== null && (
        <span className="pill" aria-label={t.play.timeLeft(secondsLeft)}><span aria-hidden="true">⏱ </span>{secondsLeft}</span>
      )}
      <span className="pill">{t.common.pts(state.score)}</span>
      {!preview && <DisplayButton />}
      <button className="leave-btn" onClick={onLeave} aria-label={t.play.leaveGame}>{t.play.leave}</button>
    </header>
  );
  const hostAway = !state.hostConnected && state.phase !== "final" && (
    <div className="host-away" role="status">{t.play.hostAway}</div>
  );

  const shell = (body: React.ReactNode) => (
    <div className={`phone ${preview ? "" : displayClass(display)}`}>
      {header}
      {hostAway}
      {renameNotice}
      <LiveRegion message={spoken} />
      <LiveRegion message={timeWarning} />
      <main className="phone-main">{body}</main>
    </div>
  );
  const center = (children: React.ReactNode) => shell(<div className="phone-center">{children}</div>);

  const team = state.team;
  const teamName = team ? teamLabel(t, team) : "";
  const teamLine = team && team.teamCount > 1 && (
    <p className="muted">{t.play.teamRank(teamName, team.rank, team.teamCount, team.score)}</p>
  );

  // "Players choose": pick a team (not during a question; anyone left over is placed when it starts).
  if (state.teamChoice && state.phase !== "question") {
    return center(<TeamPicker choices={state.teamChoice} />);
  }

  const royale = state.royale;
  const royaleHint = royale?.nextRule && state.phase === "leaderboard" && (
    <p className="phone-warning"><span aria-hidden="true">⚔ </span>{t.play.eliminationNext(ruleText(t, royale.nextRule))}</p>
  );

  // Battle Royale: the moment of elimination, then spectating until the end.
  if (royale && state.phase === "elimination") {
    return royale.eliminatedNow
      ? center(
          <>
            <div className="result-badge" aria-hidden="true">💀</div>
            <h2>{t.play.eliminated}</h2>
            <p className="phone-score">{t.common.points(state.score)}</p>
            {state.rank && <p className="muted">{t.play.youPlaced(state.rank)}</p>}
          </>,
        )
      : royale.eliminated
        ? center(<><h2>{t.play.spectating}</h2><p className="muted">{t.play.remain(royale.aliveCount)}</p></>)
        : center(
            <>
              <div className="result-badge" aria-hidden="true">🛡️</div>
              <h2>{t.play.survived}</h2>
              <p className="muted">{royale.aliveCount === 1 ? t.play.lastStanding : t.play.remain(royale.aliveCount)}</p>
            </>,
          );
  }
  if (royale?.eliminated && state.phase !== "final") {
    return center(
      <>
        <div className="result-badge" aria-hidden="true">👀</div>
        <h2>{t.play.spectating}</h2>
        <p className="muted">{t.play.youWereEliminated(state.rank)}</p>
      </>,
    );
  }

  switch (state.phase) {
    case "teams":
      return center(
        team ? (
          <>
            <p className="muted flush">{t.play.yourTeamIs}</p>
            <div className="team-badge" style={{ background: team.color }} dir="auto">{teamName}</div>
            <p className="muted">{t.play.findTeammates}</p>
          </>
        ) : (
          <><h2>{t.play.teamsRevealed}</h2><p className="muted">{t.play.watch}</p></>
        ),
      );

    case "intro":
      return center(
        <>
          <p className="muted flush">{t.play.upNext}</p>
          <h2 dir="auto">{state.segment?.name ?? t.play.nextRound}</h2>
          {state.segment?.description && <p dir="auto">{state.segment.description}</p>}
          {state.segment && state.segment.pointsMultiplier > 1 && <p className="phone-score">{t.play.timesPoints(state.segment.pointsMultiplier)}</p>}
          <p className="muted">{t.play.watch}</p>
        </>,
      );

    case "lobby":
      return center(
        <>
          <h2>{t.play.youreIn}</h2>
          {team && <p className="phone-score">{t.play.yourTeam} <span style={{ color: team.color }} dir="auto">{teamName}</span></p>}
          <p className="muted">{t.play.startsSoon}</p>
        </>,
      );

    case "question": {
      const glass = state.surfaces === "glass" ? `glass answers-${answerTextSide(state.optionColors)}` : "";
      const words = display.showText ? state.text : null;
      const questionWords = words && <p className="phone-question" dir="auto"><CodeText text={words.question} /></p>;
      if (chosen !== null) {
        return center(
          <>
            <div className={`phone-chosen ${chosen.length > 1 ? "many" : ""}`} aria-hidden="true">
              {chosen.map((k) => (
                <div key={k} className={`phone-btn chosen ${glass}`} style={{ backgroundColor: state.optionColors[k], color: state.optionTextColors[k] }}>{OPTION_SHAPES[k]}</div>
              ))}
            </div>
            <h2>{t.play.lockedIn}</h2>
            {!chosen.length && <p className="phone-score">{t.play.youPickedNone}</p>}
            {state.selectAll && !words && chosen.length > 0 && <p>{chosen.map((k) => OPTION_LETTERS[k]).join(" · ")}</p>}
            {words && chosen.map((k) => <p key={k} className="flush" dir="auto">{OPTION_LETTERS[k]}. <CodeText text={optionWords(t, words.options[k], k)} /></p>)}
            <p className="muted">{t.play.waitingOthers}</p>
          </>,
        );
      }
      if (state.awaitingMedia) {
        return center(<><div className="result-badge" aria-hidden="true">🎬</div><h2>{t.play.watchClip}</h2>{questionWords}<p className="muted">{state.mascotHolds ? t.play.answersAfterMascot : t.play.answersAfterClip}</p></>);
      }
      if (!state.canAnswer) {
        return center(<><h2>{t.play.getReady}</h2><p className="muted">{t.play.joinedDuring}</p></>);
      }
      return shell(
        <>
          <h2 className="sr-only">{t.play.question(state.questionIndex + 1)}</h2>
          {questionWords && <div className="phone-question-box">{questionWords}</div>}
          {state.selectAll && <p className="phone-select-all">{t.stage.selectAll}</p>}
          <div className={`phone-buttons n${state.optionCount}${words ? " with-text" : ""}${state.selectAll ? " multi" : ""}`} role="group" aria-label={state.selectAll ? t.stage.selectAll : t.play.chooseAnswer}>
            {Array.from({ length: state.optionCount }, (_, i) => (
              <button
                key={i}
                type="button"
                className={`phone-btn ${glass}${ticked.includes(i) ? " ticked" : ""}`}
                style={{ backgroundColor: state.optionColors[i], color: state.optionTextColors[i] }}
                onClick={() => (state.selectAll ? toggle(i) : answer([i]))}
                aria-pressed={state.selectAll ? ticked.includes(i) : undefined}
                aria-label={words ? `${OPTION_LETTERS[i]}. ${plainText(optionWords(t, words.options[i], i))}` : t.play.option(OPTION_LETTERS[i])}
              >
                <span aria-hidden="true">{OPTION_SHAPES[i]}</span>
                <span className="phone-btn-letter" aria-hidden="true">{OPTION_LETTERS[i]}</span>
                {words && <span className="phone-btn-text" dir="auto" aria-hidden="true"><CodeText text={optionWords(t, words.options[i], i)} /></span>}
                {state.selectAll && <span className="tick-box" aria-hidden="true">{ticked.includes(i) ? "✓" : ""}</span>}
              </button>
            ))}
          </div>
          {state.selectAll && (
            <div className="phone-confirm">
              <ConfirmPicks key={state.questionIndex} count={ticked.length} pointer="tap" disabled={pending !== null} onConfirm={() => answer(ticked)} />
            </div>
          )}
          {error && <div className="error phone-error" role="alert">{error}</div>}
        </>,
      );
    }

    case "reveal":
    case "leaderboard": {
      const r = state.result;
      return center(
        r ? (
          <>
            <ResultScreen key={state.questionIndex} state={state} r={r} />
            {teamLine}
            {royaleHint}
          </>
        ) : (
          <><h2>{t.play.nextIsYours}</h2><p className="muted">{t.play.scoreFromNext}</p>{royaleHint}</>
        ),
      );
    }

    case "final":
      return center(
        <>
          <div className="result-badge" aria-hidden="true">🏁</div>
          <h2>{t.play.gameOver}</h2>
          <p className="phone-points">{t.common.points(state.score)}</p>
          {state.rank && <p className="muted">{t.play.finalPlace(state.rank, state.standing?.of ?? null)}</p>}
          {team && team.teamCount > 1 && (
            <p className="strong">{t.play.teamFinished(teamName, team.rank, team.teamCount)}</p>
          )}
        </>,
      );
  }
}

function TeamPicker({ choices }: { choices: NonNullable<PlayerState["teamChoice"]> }) {
  const t = useT();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function pick(teamId: string) {
    setBusy(true);
    setError("");
    const ack = await emit("player:team", { teamId });
    setBusy(false);
    if (!ack.ok) setError(ack.error ?? t.play.couldNotJoinTeam);
  }
  return (
    <>
      <h2>{t.play.pickTeam}</h2>
      <p className="muted">{t.play.cantChange}</p>
      <div className="team-pick">
        {choices.map((c) => (
          <button key={c.id} disabled={busy || c.full} onClick={() => pick(c.id)} style={{ borderInlineStartColor: c.color }}>
            <span dir="auto">{teamLabel(t, c)}</span>
            <span className="muted">{c.full ? t.play.full : t.common.players(c.members)}</span>
          </button>
        ))}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
    </>
  );
}
