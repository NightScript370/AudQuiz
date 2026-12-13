import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { emit, getSocket, useCountdown, OPTION_LETTERS, OPTION_SHAPES } from "../lib";
import { MAX_NAME_LENGTH, ROOM_CODE_LENGTH, describeRule, type PlayerState } from "../../../shared/types";

const SESSION = "audquiz.player";

export default function Play() {
  const [params] = useSearchParams();
  const [step, setStep] = useState<"code" | "name" | "game" | "closed">("code");
  // Why the game screen went away (shown on the "closed" screen).
  const [closedReason, setClosedReason] = useState("");
  const [code, setCode] = useState((params.get("code") ?? "").toUpperCase());
  const [quizTitle, setQuizTitle] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<PlayerState | null>(null);
  /** Shown on the join page, e.g. after the host removed this player. */
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const socket = getSocket();
    const onState = (s: PlayerState) => {
      setState(s);
      setStep("game");
    };
    const onClosed = () => {
      sessionStorage.removeItem(SESSION);
      setClosedReason("The game was closed. Thanks for playing!");
      setStep("closed");
    };
    // The host removed this player: back to the join page.
    const onKicked = () => {
      sessionStorage.removeItem(SESSION);
      setState(null);
      setCode("");
      setName("");
      setError("");
      setNotice("The host removed you from the game.");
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
          setClosedReason("This game is no longer running.");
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
    setNotice("");
    const ack = await emit<{ code: string; quizTitle: string }>("player:check", { code });
    setBusy(false);
    if (!ack.ok) return setError(ack.error ?? "No game with that code");
    setQuizTitle(ack.data!.quizTitle);
    setStep("name");
  }

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const ack = await emit<{ code: string; token: string }>("player:join", { code, name });
    setBusy(false);
    if (!ack.ok) return setError(ack.error ?? "Could not join");
    sessionStorage.setItem(SESSION, JSON.stringify(ack.data));
  }

  async function leave() {
    if (!confirm("Leave this game? Your points stay on the leaderboard, but you can't come back to this game.")) return;
    await emit("player:leave");
    sessionStorage.removeItem(SESSION);
    setState(null);
    setCode("");
    setName("");
    setError("");
    setStep("code");
  }

  if (step === "game" && state) return <PlayerGame state={state} onLeave={leave} />;

  return (
    <div className="phone">
      <div className="phone-center">
        <Link to="/" className="logo big">Aud<span>Quiz</span></Link>
        {step === "closed" && (
          <>
            <p>{closedReason}</p>
            <button onClick={() => { setStep("code"); setState(null); setCode(""); }}>Join another game</button>
          </>
        )}
        {step === "code" && notice && <p className="error flush">{notice}</p>}
        {step === "code" && (
          <form className="join-form" onSubmit={checkCode}>
            <input
              className="code"
              placeholder="Game code"
              value={code}
              maxLength={ROOM_CODE_LENGTH}
              autoFocus
              autoComplete="off"
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
            />
            <button className="primary big" disabled={busy || code.length !== ROOM_CODE_LENGTH}>Enter</button>
          </form>
        )}
        {step === "name" && (
          <form className="join-form" onSubmit={join}>
            <div className="muted">{quizTitle}</div>
            <input placeholder="Your name" value={name} maxLength={MAX_NAME_LENGTH} autoFocus onChange={(e) => setName(e.target.value)} />
            <button className="primary big" disabled={busy || !name.trim()}>Join</button>
            <button type="button" onClick={() => { setStep("code"); setError(""); }}>Back</button>
          </form>
        )}
        {error && <div className="error">{error}</div>}
      </div>
    </div>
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
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 800);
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
  const s = state.standing;
  if (!state.rank || !s) return null;
  let gap = "";
  if (s.ahead) gap = `${s.ahead.gap} pts behind ${s.ahead.name}`;
  else if (s.leadBy === 0) gap = "Tied for first";
  else if (s.leadBy !== null) gap = `In the lead by ${s.leadBy} pts`;
  return (
    <div className="phone-standing">
      <div className="phone-rank">#{state.rank} <span>of {s.of}</span></div>
      {gap && <div className="phone-gap">{gap}</div>}
    </div>
  );
}

function ResultScreen({ state, r }: { state: PlayerState; r: NonNullable<PlayerState["result"]> }) {
  const shown = useCountUp(r.points);
  if (r.voided) {
    return (
      <>
        <div className="result-badge">🚫</div>
        <h2 className="flush">Question voided</h2>
        <p className="muted">The host cancelled this question: no points for anyone, and streaks stay as they were.</p>
        <StandingLine state={state} />
      </>
    );
  }
  return (
    <>
      <div className="result-badge">{r.correct ? "✅" : "❌"}</div>
      <h2 className="flush">{r.correct ? "Correct!" : state.answeredOption === null ? "No answer" : "Not quite"}</h2>
      {r.points > 0 && <p className="phone-points">+{shown}</p>}
      {r.streak >= 2 && (
        <p className="phone-streak">🔥 {r.streak} in a row{r.streakBonus > 0 ? ` · +${r.streakBonus} streak bonus` : ""}</p>
      )}
      <StandingLine state={state} />
    </>
  );
}

/**
 * The game on a player's phone. With `preview` (the quiz editor) nothing is sent to the
 * server and no socket events are listened to.
 */
export function PlayerGame({ state, onLeave, preview = false }: { state: PlayerState; onLeave: () => void; preview?: boolean }) {
  const secondsLeft = useCountdown(state.endsAt, state.serverNow);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<number | null>(null);

  useEffect(() => {
    setPending(null);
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
  const renameNotice = renamedTo && <div className="rename-notice" role="status">The host renamed you to {renamedTo}</div>;

  async function answer(i: number) {
    if (pending !== null) return;
    setPending(i);
    if (preview) return;
    const ack = await emit("player:answer", { optionIndex: i });
    if (!ack.ok) {
      setError(ack.error ?? "Could not send answer");
      setPending(null);
    } else {
      navigator.vibrate?.(40); // a short buzz: the answer counted (Android; iPhones ignore it)
    }
  }

  const header = (
    <div className="stage-bar phone-bar">
      <span className="pill">{state.name}</span>
      {state.team && (
        <span className="pill phone-team" style={{ background: state.team.color }}>{state.team.name}</span>
      )}
      <div className="spacer" />
      {state.phase === "question" && secondsLeft !== null && <span className="pill">⏱ {secondsLeft}</span>}
      <span className="pill">{state.score} pts</span>
      <button className="leave-btn" onClick={onLeave} aria-label="Leave game">Leave</button>
    </div>
  );
  const hostAway = !state.hostConnected && state.phase !== "final" && (
    <div className="host-away">The host disconnected. Waiting for them to come back… (the game closes if they don't return within 2 minutes)</div>
  );

  const center = (children: React.ReactNode) => (
    <div className="phone">
      {header}
      {hostAway}
      {renameNotice}
      <div className="phone-center">{children}</div>
    </div>
  );

  const team = state.team;
  const teamLine = team && team.teamCount > 1 && (
    <p className="muted">{team.name} is #{team.rank} of {team.teamCount} teams ({team.score} avg)</p>
  );

  // "Players choose": pick a team (not during a question; anyone left over is placed when it starts).
  if (state.teamChoice && state.phase !== "question") {
    return center(<TeamPicker choices={state.teamChoice} />);
  }

  const royale = state.royale;
  const royaleHint = royale?.nextRule && state.phase === "leaderboard" && (
    <p className="phone-warning">⚔ Elimination next: {describeRule(royale.nextRule)}</p>
  );

  // Battle Royale: the moment of elimination, then spectating until the end.
  if (royale && state.phase === "elimination") {
    return royale.eliminatedNow
      ? center(
          <>
            <div className="result-badge">💀</div>
            <h2>Eliminated!</h2>
            <p className="phone-score">{state.score} points</p>
            {state.rank && <p className="muted">You placed #{state.rank}</p>}
          </>,
        )
      : royale.eliminated
        ? center(<><h2>Spectating</h2><p className="muted">{royale.aliveCount} players remain.</p></>)
        : center(
            <>
              <div className="result-badge">🛡️</div>
              <h2>You survived!</h2>
              <p className="muted">{royale.aliveCount === 1 ? "You're the last one standing!" : `${royale.aliveCount} players remain.`}</p>
            </>,
          );
  }
  if (royale?.eliminated && state.phase !== "final") {
    return center(
      <>
        <div className="result-badge">👀</div>
        <h2>Spectating</h2>
        <p className="muted">You were eliminated{state.rank ? ` in place #${state.rank}` : ""}. Watch the big screen to see who wins.</p>
      </>,
    );
  }

  switch (state.phase) {
    case "teams":
      return center(
        team ? (
          <>
            <p className="muted flush">Your team is…</p>
            <div className="team-badge" style={{ background: team.color }}>{team.name}</div>
            <p className="muted">Look at the big screen to find your teammates.</p>
          </>
        ) : (
          <><h2>Teams are being revealed</h2><p className="muted">Watch the big screen.</p></>
        ),
      );

    case "intro":
      return center(
        <>
          <p className="muted flush">Up next</p>
          <h2>{state.segment?.name ?? "Next round"}</h2>
          {state.segment?.description && <p>{state.segment.description}</p>}
          {state.segment && state.segment.pointsMultiplier > 1 && <p className="phone-score">×{state.segment.pointsMultiplier} points</p>}
          <p className="muted">Watch the big screen.</p>
        </>,
      );

    case "lobby":
      return center(
        <>
          <h2>You're in!</h2>
          {team && <p className="phone-score">Your team: <span style={{ color: team.color }}>{team.name}</span></p>}
          <p className="muted">Watch the big screen. The game starts soon.</p>
        </>,
      );

    case "question": {
      const chosen = state.answeredOption ?? pending;
      if (chosen !== null) {
        return center(
          <>
            <div className="phone-btn chosen" style={{ background: state.optionColors[chosen] }}>{OPTION_SHAPES[chosen]}</div>
            <h2>Answer locked in</h2>
            <p className="muted">Waiting for the others…</p>
          </>,
        );
      }
      if (state.awaitingMedia) {
        return center(<><div className="result-badge">🎬</div><h2>Watch the big screen</h2><p className="muted">Answers open when the clip ends.</p></>);
      }
      if (!state.canAnswer) {
        return center(<><h2>Get ready</h2><p className="muted">You joined during this question. You can play from the next one.</p></>);
      }
      return (
        <div className="phone">
          {header}
          {hostAway}
          {renameNotice}
          <div className={`phone-buttons n${state.optionCount}`}>
            {Array.from({ length: state.optionCount }, (_, i) => (
              <button key={i} className="phone-btn" style={{ background: state.optionColors[i] }} onClick={() => answer(i)} aria-label={`Option ${OPTION_LETTERS[i]}`}>
                <span>{OPTION_SHAPES[i]}</span>
                <span className="phone-btn-letter">{OPTION_LETTERS[i]}</span>
              </button>
            ))}
          </div>
          {error && <div className="error phone-error">{error}</div>}
        </div>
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
          <><h2>Next question is yours</h2><p className="muted">You'll score from the next question.</p>{royaleHint}</>
        ),
      );
    }

    case "final":
      return center(
        <>
          <div className="result-badge">🏁</div>
          <h2>Game over</h2>
          <p className="phone-points">{state.score} points</p>
          {state.rank && <p className="muted">Final place: #{state.rank}{state.standing ? ` of ${state.standing.of}` : ""}</p>}
          {team && team.teamCount > 1 && (
            <p className="strong">{team.name} finished #{team.rank} of {team.teamCount} teams</p>
          )}
        </>,
      );
  }
}

function TeamPicker({ choices }: { choices: NonNullable<PlayerState["teamChoice"]> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function pick(teamId: string) {
    setBusy(true);
    setError("");
    const ack = await emit("player:team", { teamId });
    setBusy(false);
    if (!ack.ok) setError(ack.error ?? "Could not join that team");
  }
  return (
    <>
      <h2>Pick your team</h2>
      <p className="muted">You can't change it afterwards.</p>
      <div className="team-pick">
        {choices.map((t) => (
          <button key={t.id} disabled={busy || t.full} onClick={() => pick(t.id)} style={{ borderLeftColor: t.color }}>
            <span>{t.name}</span>
            <span className="muted">{t.full ? "Full" : `${t.members} player${t.members === 1 ? "" : "s"}`}</span>
          </button>
        ))}
      </div>
      {error && <div className="error">{error}</div>}
    </>
  );
}
