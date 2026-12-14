import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import Backdrop from "../components/Backdrop";
import { Celebration, ProgressCounter, useUploadedFont } from "../components/ThemeExtras";
import QuestionStage from "../components/QuestionStage";
import QuestionMedia from "../components/QuestionMedia";
import { TeamsDialog, TeamStandings, TeamDot } from "../components/Teams";
import { PlayersDialog, PlayerActions } from "../components/Players";
import { api, emit, getSocket, keyFromHash, mediaSrc, OPTION_LETTERS, setLocalMediaUrls, themeStyle, useCountdown, usePublicOrigin } from "../lib";
import { isLocalId, localQuizForHosting, localSummary } from "../localQuizzes";
import JoinQr from "../components/JoinQr";
import { ReportView } from "../components/ReportView";
import { createPortal } from "react-dom";
import { describeRule, type Ack, type HostState, type QuizSummary, type SoloReviewItem, type GameReportData, type QuizMode } from "../../../shared/types";

const SESSION_KEY = (quizId: string) => `audquiz.host.${quizId}`;

/** A lobby message with "|"-separated parts rotates through them; one part just sits there as before. */
function RotatingLine({ text }: { text: string }) {
  const lines = useMemo(() => text.split("|").map((s) => s.trim()).filter(Boolean), [text]);
  const [i, setI] = useState(0);
  useEffect(() => {
    if (lines.length < 2) return;
    const id = setInterval(() => setI((n) => (n + 1) % lines.length), 2200);
    return () => clearInterval(id);
  }, [lines]);
  return <span key={i} className="lobby-rotator">{lines[i] ?? ""}</span>;
}

export default function HostGame() {
  const { id = "" } = useParams();
  const key = useMemo(keyFromHash, []);
  const [summary, setSummary] = useState<QuizSummary | null>(null);
  const [state, setState] = useState<HostState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const local = isLocalId(id);
  /** Device-only quiz: its files' addresses in this browser are ready. */
  const [mediaReady, setMediaReady] = useState(!local);

  // Load quiz info; resume a room after a page reload if this tab already hosted one.
  useEffect(() => {
    if (local) {
      localSummary(id).then(setSummary).catch((e) => setError(e.message));
      localQuizForHosting(id)
        .then((h) => setLocalMediaUrls(h.urls))
        .catch(() => {})
        .finally(() => setMediaReady(true));
    } else {
      api.summary(id, key).then(setSummary).catch((e) => setError(e.message));
    }
    const socket = getSocket();
    const onState = (s: HostState) => setState(s);
    socket.on("host:state", onState);

    const resume = async () => {
      const saved = sessionStorage.getItem(SESSION_KEY(id));
      if (!saved) return;
      const ack = await emit("host:resume", JSON.parse(saved));
      if (!ack.ok) sessionStorage.removeItem(SESSION_KEY(id));
    };
    resume();
    socket.on("connect", resume); // re-attach after a network drop
    return () => {
      socket.off("host:state", onState);
      socket.off("connect", resume);
    };
  }, [id, key]);

  async function openRoom() {
    setBusy(true);
    setError("");
    let ack: Ack<{ code: string; hostToken: string }>;
    if (local) {
      try {
        const h = await localQuizForHosting(id);
        setLocalMediaUrls(h.urls);
        ack = await emit<{ code: string; hostToken: string }>("host:createLocal", { quiz: h.quiz, media: h.media });
      } catch (e: any) {
        ack = { ok: false as const, error: e.message as string };
      }
    } else {
      ack = await emit<{ code: string; hostToken: string }>("host:create", { quizId: id, key });
    }
    setBusy(false);
    if (!ack.ok) return setError(ack.error ?? "Could not open a room");
    sessionStorage.setItem(SESSION_KEY(id), JSON.stringify(ack.data));
  }

  async function endGame() {
    if (!confirm("End the game and close the room?")) return;
    await emit("host:end");
    sessionStorage.removeItem(SESSION_KEY(id));
    setState(null);
  }

  if (!state || !mediaReady) {
    return (
      <div className="page">
        <div className="topbar">
          <Link to="/" className="logo">Aud<span>Quiz</span></Link>
        </div>
        <div className="card stack open-room">
          {summary ? (
            <>
              <h1>{summary.title}</h1>
              {summary.description && <p className="muted">{summary.description}</p>}
              <p className="muted">{summary.questionCount} question{summary.questionCount === 1 ? "" : "s"}</p>
              <button className="primary big" onClick={openRoom} disabled={busy || summary.questionCount === 0}>
                Open a room
              </button>
            </>
          ) : (
            !error && <p className="muted">Loading…</p>
          )}
          {error && <p className="error">{error}</p>}
          <Link to="/host">← Choose another quiz</Link>
        </div>
      </div>
    );
  }

  // The separate Teams window authenticates with this room's host token (in the URL fragment).
  function openTeamsWindow(hidden: boolean) {
    const saved = sessionStorage.getItem(SESSION_KEY(id));
    if (!saved) return;
    const { code, hostToken } = JSON.parse(saved);
    const hash = new URLSearchParams({ code, token: hostToken, ...(hidden ? { hidden: "1" } : {}) });
    const win = window.open(`/host-teams#${hash}`, `audquiz-teams-${code}`, "popup,width=1000,height=760");
    if (!win) alert("Your browser blocked the Teams window. Allow pop-ups for this site and try again.");
    else win.focus();
  }

  return <HostStage state={state} onNext={() => emit("host:next")} onEnd={endGame} onTeamsWindow={openTeamsWindow} />;
}

function HostStage({
  state, onNext, onEnd, onTeamsWindow,
}: { state: HostState; onNext: () => void; onEnd: () => void; onTeamsWindow: (hidden: boolean) => void }) {
  const secondsLeft = useCountdown(state.endsAt, state.serverNow);
  const theme =
    state.phase === "intro" && state.segment ? state.segment.theme
    : state.question && ["question", "reveal", "leaderboard"].includes(state.phase) ? state.question.theme
    : state.quizTheme;
  const seg = state.segment;
  const royale = state.royale;
  const transition = state.question?.transition ?? "fade";
  const origin = usePublicOrigin();
  const joinUrl = `${origin.replace(/^https?:\/\//, "")}/play`;
  const qrUrl = `${origin}/play?code=${state.code}`;
  const [teamsOpen, setTeamsOpen] = useState(false);
  const [playersOpen, setPlayersOpen] = useState(false);
  /** Lobby: the player whose name was clicked (rename / remove). */
  const [actionsFor, setActionsFor] = useState<string | null>(null);
  /** Start pressed with nobody in the room: offer to play it yourself. */
  const [soloAsk, setSoloAsk] = useState(false);
  /** Answer reveal: fix the answer (accept others, swap, void) for this game only. */
  const [fixOpen, setFixOpen] = useState(false);
  /** Between questions: jump to a question or segment, or straight to the final results. */
  const [jumpOpen, setJumpOpen] = useState(false);
  const solo = state.solo;
  const fix = state.phase === "reveal" ? state.fix : null;
  useEffect(() => { if (state.phase !== "reveal") setFixOpen(false); }, [state.phase]);
  useEffect(() => { if (!state.jump) setJumpOpen(false); }, [state.jump]);
  const dialogOpen = teamsOpen || playersOpen || actionsFor !== null || soloAsk || fixOpen || jumpOpen;
  const idle = useIdle(3000);
  // A question clip is playing: the background music pauses meanwhile.
  const [clipPlaying, setClipPlaying] = useState(false);
  const onClipPlaying = useCallback((p: boolean) => setClipPlaying(p), []);
  const awaitingMedia = state.phase === "question" && !!state.question?.awaitingMedia;
  useUploadedFont(theme.fontMediaId);

  const nextLabel: Record<HostState["phase"], string> = {
    lobby: "Start", // no hint on the projector that hidden teams exist
    teams: "First question",
    intro: "Begin",
    question: awaitingMedia ? "Open answers" : "End question",
    reveal: state.lastQuestion ? "Final results"
      // A voided question, or a segment showing its leaderboard only at its end (an elimination always shows it).
      : solo || fix?.voided || (seg?.leaderboard === "end" && seg.position !== null && seg.position < seg.count && !royale?.nextRule) ? "Next question"
      : "Leaderboard",
    leaderboard: solo ? (solo.segmentResults?.next.kind === "final" ? "Final results" : "Continue")
      : royale?.nextRule ? "Eliminate ⚔" : "Next question",
    elimination: royale && royale.aliveCount <= 1 ? "Final results" : "Next question",
    final: "",
  };

  // An empty lobby's Start asks whether the presenter wants to play it solo.
  const advance = useCallback(() => {
    if (state.phase === "lobby" && state.players.length === 0) setSoloAsk(true);
    else onNext();
  }, [state.phase, state.players.length, onNext]);

  // Space / Enter / → advance the game (handy with a presentation clicker).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (state.phase === "final" || dialogOpen) return;
      const t = e.target as HTMLElement | null;
      if (t && ["INPUT", "SELECT", "TEXTAREA"].includes(t.tagName)) return;
      if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        advance();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.phase, advance, dialogOpen]);

  const soloPick = solo?.pick ?? null;
  // After a host fix the audience sees what changed.
  const fixNote = fix?.voided
    ? <div className="side-pill"><span className="solo-result">🚫 Question voided</span><br /><small>No points for anyone</small></div>
    : fix?.changed ? <div className="side-pill small">✎ Answer corrected by the host</div> : null;
  const soloSide =
    state.phase === "reveal" && fix?.voided ? fixNote
    : state.phase === "reveal"
      ? soloPick
        ? state.question?.options[soloPick.optionIndex]?.isCorrect
          ? <div className="side-pill"><span className="solo-result">✅ +{soloPick.points}</span></div>
          : <div className="side-pill"><span className="solo-result">❌ Wrong</span></div>
        : <div className="side-pill"><span className="solo-result">⏱ Time's up</span></div>
      : awaitingMedia
        ? <div className="side-pill small">Answers open when the clip ends</div>
        : <div className="side-pill small">Click your answer</div>;

  return (
    <div className={`stage reveal-${theme.reveal?.kind ?? "outline"} ${idle && !dialogOpen ? "idle" : ""}`} style={themeStyle(theme)}>
      <Backdrop backdrop={theme.backdrop} />
      {state.phase === "final" && <Celebration config={state.quizTheme.celebration} />}
      <div className="stage-bar">
        <span className="pill">{state.quizTitle}</span>
        {state.questionIndex >= 0 && state.phase !== "final" && state.phase !== "intro" && (
          <ProgressCounter style={theme.progress} index={state.questionIndex} total={state.totalQuestions} />
        )}
        {seg && state.phase !== "intro" && <SegmentPill segment={seg} />}
        {royale && <span className="pill">⚔ Battle Royale{state.phase !== "lobby" ? ` · ${royale.aliveCount} left` : ""}</span>}
        <div className="spacer" />
        {solo ? <span className="pill">🎮 Solo · <strong className="accent">{solo.score}</strong> pts</span> : <JoinPill joinUrl={joinUrl} code={state.code} />}
        <Music track={state.music} paused={clipPlaying} />
        <div className="host-controls" aria-label="Host controls (they fade out while the mouse is still)">
          {!solo && <button onClick={() => setPlayersOpen(true)}>🧑 Players</button>}
          {!solo && state.phase !== "final" && <button onClick={() => setTeamsOpen(true)}>👥 Teams</button>}
          {state.phase === "reveal" && <button onClick={() => setFixOpen(true)}>✎ Fix answer</button>}
          {state.jump && <button onClick={() => setJumpOpen(true)}>⤳ Jump</button>}
          {state.phase !== "final" && <button className="primary" onClick={advance}>{nextLabel[state.phase]} ▶</button>}
          {state.phase === "final" && !solo && <FinalReportButton />}
          <button onClick={onEnd}>End game</button>
        </div>
      </div>

      <div key={`${state.phase}-${state.questionIndex}`} className={`stage-body aq-enter-${state.phase === "question" ? transition : "fade"} ${!solo && state.phase !== "lobby" && state.phase !== "final" ? "has-corner" : ""}`}>
        {state.phase === "lobby" && <Lobby state={state} joinUrl={joinUrl} qrUrl={qrUrl} onPlayer={setActionsFor} />}
        {state.phase === "teams" && <TeamReveal state={state} />}
        {state.phase === "intro" && seg && <SegmentIntro segment={seg} />}

        {(state.phase === "question" || state.phase === "reveal") && state.question && (
          <QuestionStage
            text={state.question.text}
            options={state.question.options}
            secondsLeft={state.phase === "question" ? secondsLeft : null}
            totalSeconds={state.question.timeLimitSec}
            reveal={state.phase === "reveal" ? { counts: solo ? null : state.answerCounts } : null}
            onPick={solo && state.phase === "question" && !awaitingMedia ? (i) => emit("host:answer", { optionIndex: i }) : undefined}
            picked={solo && state.phase === "reveal" ? soloPick?.optionIndex ?? null : null}
            media={
              state.question.media ? (
                <QuestionMedia
                  media={state.question.media}
                  autoPlay={state.phase === "question"}
                  onPlayingChange={onClipPlaying}
                  onEnded={() => awaitingMedia && emit("host:mediaEnded", { questionIndex: state.questionIndex })}
                />
              ) : null
            }
            sideInfo={
              solo ? soloSide : awaitingMedia ? (
                <div className="side-pill small">Answers open when the clip ends</div>
              ) : state.phase === "question" ? (
                <div className="side-pill">
                  <strong>{state.answeredCount} / {state.eligibleCount}</strong> answered
                </div>
              ) : fixNote
            }
          />
        )}

        {state.phase === "leaderboard" && (solo?.segmentResults ? <SoloSegmentResults results={solo.segmentResults} /> : <Leaderboard state={state} />)}
        {state.phase === "elimination" && <Elimination state={state} />}
        {state.phase === "final" && (solo?.review ? <SoloReview solo={solo} /> : <Final state={state} />)}
      </div>
      {/* Small QR in the corner during the game, for late joiners. */}
      {!solo && state.phase !== "lobby" && state.phase !== "final" && (
        <CornerQr url={qrUrl} code={state.code} />
      )}
      {teamsOpen && (
        <TeamsDialog
          state={state}
          onClose={() => setTeamsOpen(false)}
          onPopOut={(hidden) => { setTeamsOpen(false); onTeamsWindow(hidden); }}
        />
      )}
      {soloAsk && (
        <SoloConfirm
          onClose={() => setSoloAsk(false)}
          onPlay={() => {
            setSoloAsk(false);
            emit("host:solo");
          }}
        />
      )}
      {jumpOpen && state.jump && <JumpDialog state={state} jump={state.jump} onClose={() => setJumpOpen(false)} />}
      {fixOpen && state.question && fix && <FixDialog state={state} fix={fix} onClose={() => setFixOpen(false)} />}
      {playersOpen && <PlayersDialog state={state} onClose={() => setPlayersOpen(false)} />}
      {actionsFor && <PlayerActions state={state} playerId={actionsFor} onClose={() => setActionsFor(null)} />}
    </div>
  );
}

/**
 * The crowd disagrees with the answer: accept other answers (or swap the right one), or void
 * the question. Only this game changes; the saved quiz stays as it is. Undo works until Next.
 */
function FixDialog({ state, fix, onClose }: { state: HostState; fix: NonNullable<HostState["fix"]>; onClose: () => void }) {
  const options = state.question!.options;
  // Currently in force (a voided question starts from the quiz's own answers).
  const current = fix.voided ? fix.original : options.map((o) => o.isCorrect);
  const [picked, setPicked] = useState<boolean[]>(current);
  const [error, setError] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const send = async (payload: { correct: number[] } | { voided: true } | null) => {
    const ack = await emit("host:fix", { fix: payload });
    if (!ack.ok) setError(ack.error ?? "Could not fix the answer");
    else onClose();
  };
  const unchanged = !fix.voided && picked.every((p, i) => p === current[i]);
  const counts = state.answerCounts;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal fix-dialog" role="dialog" aria-label="Fix the answer">
        <h2 style={{ margin: 0 }}>✎ Fix the answer</h2>
        <p className="muted" style={{ margin: 0 }}>
          Tick every answer that should count as right. Players who picked a ticked answer score as if right
          (speed points and streak included); the others lose this question's points. Only this game changes.
        </p>
        <div className="fix-options">
          {options.map((o, i) => (
            <label key={o.id} className={`fix-option ${picked[i] ? "on" : ""}`}>
              <input
                type="checkbox"
                checked={picked[i]}
                onChange={(e) => setPicked(picked.map((p, k) => (k === i ? e.target.checked : p)))}
              />
              <strong>{OPTION_LETTERS[i]}.</strong> <span className="fix-text">{o.text || (o.mediaUrl ? "(picture)" : "")}</span>
              {fix.original[i] && <span className="tag">quiz answer</span>}
              {counts && <span className="muted">{counts[i]} picked</span>}
            </label>
          ))}
        </div>
        {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
        <div className="row">
          {fix.changed && <button onClick={() => send(null)}>↺ Undo fix</button>}
          {!fix.voided && <button className="danger" onClick={() => send({ voided: true })}>🚫 Void question</button>}
          <div className="spacer" />
          <button onClick={onClose}>Cancel</button>
          <button
            className="primary"
            disabled={unchanged || !picked.some(Boolean)}
            title={!picked.some(Boolean) ? "Tick at least one answer, or void the question" : undefined}
            onClick={() => send({ correct: picked.flatMap((p, i) => (p ? [i] : [])) })}
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Between questions: jump to any question (a played one is replayed, its points taken back first),
 * to a segment's first unplayed question, or straight to the final results. Questions jumped over
 * come back after the end of the quiz.
 */
function JumpDialog({ state, jump, onClose }: { state: HostState; jump: NonNullable<HostState["jump"]>; onClose: () => void }) {
  type Target = { question: number } | { segment: number } | { final: true };
  /** A jump that needs a second click (replaying a question, ending early). */
  const [confirm, setConfirm] = useState<{ target: Target; text: string } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (confirm ? setConfirm(null) : onClose());
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, confirm]);
  const go = async (target: Target) => {
    const ack = await emit("host:jump", target);
    if (!ack.ok) setError(ack.error ?? "Could not jump");
    else onClose();
  };
  const unplayed = jump.questions.filter((q) => !q.played).length;
  const current = ["reveal", "leaderboard", "elimination"].includes(state.phase) ? state.questionIndex : -1;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal jump-dialog" role="dialog" aria-label="Jump to">
        <h2 style={{ margin: 0 }}>⤳ Jump to…</h2>
        <p className="muted" style={{ margin: 0 }}>
          Questions you jump over come back after the end of the quiz. A question already played is asked again:
          the points from the first time are taken back.
          {state.royale && " If you jump ahead over an elimination, that elimination happens first; any others you jump over are dropped."}
        </p>
        {confirm ? (
          <>
            <p style={{ margin: 0 }}><strong>{confirm.text}</strong></p>
            <div className="row">
              <div className="spacer" />
              <button onClick={() => setConfirm(null)}>Back</button>
              <button className="primary" autoFocus onClick={() => go(confirm.target)}>Yes, jump</button>
            </div>
          </>
        ) : (
          <>
            <div className="modal-body jump-list">
              {jump.questions.map((q, i) => {
                const k = q.segment;
                const sg = k !== null ? jump.segments[k] : null;
                return (
                  <div key={i}>
                    {sg && k !== null && sg.start === i && (
                      <div className="jump-seg">
                        <strong>{sg.name}</strong>
                        <span className="muted">{sg.unplayed ? `${sg.unplayed} of ${sg.count} not played` : "all played"}</span>
                        <div className="spacer" />
                        <button disabled={!sg.unplayed} onClick={() => go({ segment: k })}>Start segment ▶</button>
                      </div>
                    )}
                    <button
                      className={`jump-q ${sg ? "in-seg" : ""} ${q.played ? "played" : ""} ${i === current ? "current" : ""}`}
                      onClick={() =>
                        q.played
                          ? setConfirm({ target: { question: i }, text: `Replay question ${i + 1}? The points everyone earned on it are taken back, then it is scored again.` })
                          : go({ question: i })
                      }
                    >
                      <span className="num">{i + 1}.</span>
                      <span className="text">{q.text || "(no text)"}</span>
                      <span className="state">{i === current ? "now" : q.played ? "✓ played · replay" : ""}</span>
                    </button>
                  </div>
                );
              })}
            </div>
            {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
            <div className="row">
              <button
                onClick={() =>
                  unplayed
                    ? setConfirm({ target: { final: true }, text: `Go to the final results now? ${unplayed} question${unplayed === 1 ? "" : "s"} not played yet will be dropped.` })
                    : go({ final: true })
                }
              >
                🏁 Final results now
              </button>
              <div className="spacer" />
              <button onClick={onClose}>Cancel</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Start with an empty room: play the quiz yourself on this screen? */
function SoloConfirm({ onClose, onPlay }: { onClose: () => void; onPlay: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Play it yourself?">
        <h2 style={{ margin: 0 }}>🎮 Nobody has joined yet</h2>
        <p className="muted" style={{ margin: 0 }}>
          Do you want to play this quiz yourself? You answer by clicking the answers on this screen. The room
          closes to other players, and at the end you see the right answers next to yours.
        </p>
        <div className="row">
          <div className="spacer" />
          <button onClick={onClose}>Keep waiting</button>
          <button className="primary" autoFocus onClick={onPlay}>Play it myself ▶</button>
        </div>
      </div>
    </div>
  );
}

/** Solo play's final screen: every question, the right answers and what was picked. */
function SoloReview({ solo }: { solo: NonNullable<HostState["solo"]> }) {
  const review = solo.review ?? [];
  return (
    <>
      <h1 className="stage-title smaller">🏁 {solo.score} points</h1>
      <div className="stage-subtitle">{rightCount(review)} of {review.length} right</div>
      <ReviewList items={review} firstNumber={1} />
    </>
  );
}

/** Solo play, after a segment's last question: its answers and what comes next. */
function SoloSegmentResults({ results }: { results: NonNullable<NonNullable<HostState["solo"]>["segmentResults"]> }) {
  const n = results.next;
  return (
    <>
      <h1 className="stage-title smaller">{results.name} complete</h1>
      <div className="stage-subtitle">{rightCount(results.review)} of {results.review.length} right</div>
      <ReviewList items={results.review} firstNumber={results.firstNumber} />
      <div className="solo-next">
        Up next: <strong>{n.kind === "final" ? "Final results" : n.kind === "segment" ? n.name : `Question ${n.number}`}</strong>
      </div>
    </>
  );
}

const pickedRight = (r: SoloReviewItem) => !!r.pick && !!r.options[r.pick.optionIndex]?.isCorrect;
const rightCount = (items: SoloReviewItem[]) => items.filter(pickedRight).length;

/** Each question with the right answers and what was picked. */
function ReviewList({ items, firstNumber }: { items: SoloReviewItem[]; firstNumber: number }) {
  return (
    <div className="solo-review">
      {items.map((r, i) => {
        const ok = pickedRight(r);
        return (
          <div key={i} className="solo-review-row" style={{ animationDelay: `${Math.min(i, 12) * 60}ms` }}>
            <span className="mark" aria-label={ok ? "Right" : r.pick ? "Wrong" : "No answer"}>{ok ? "✅" : r.pick ? "❌" : "⏱"}</span>
            <span className="q">{firstNumber + i}. {r.text}</span>
            <span className="pts">{r.pick && r.pick.points > 0 ? `+${r.pick.points}` : "0"}</span>
            <div className="opts">
              {r.options.map((o, j) => (
                <span key={j} className={`opt ${o.isCorrect ? "right" : ""} ${r.pick?.optionIndex === j ? "mine" : ""}`}>
                  {o.isCorrect ? "✓ " : r.pick?.optionIndex === j ? "✗ " : ""}
                  {o.text || (o.mediaUrl ? "🖼 picture" : "")}
                  {r.pick?.optionIndex === j && " (you)"}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

type SegmentInfo = Pick<NonNullable<HostState["segment"]>, "name" | "description" | "mediaUrl" | "count" | "pointsMultiplier" | "speedBonus">;

/** Top bar: the segment being played and where in it ("Geography · 2 of 5"). */
export function SegmentPill({ segment }: { segment: Pick<SegmentInfo, "name" | "count" | "pointsMultiplier"> & { position: number | null } }) {
  return (
    <span className="pill segment-pill">
      {segment.name}
      {segment.position !== null && <> · {segment.position} of {segment.count}</>}
      {segment.pointsMultiplier > 1 && <strong className="accent"> ×{segment.pointsMultiplier}</strong>}
    </span>
  );
}

/**
 * A segment's title screen. In the editor, `edit` puts inputs (and the picture menu) where the
 * name, description and picture go.
 */
export function SegmentIntro({ segment, edit }: {
  segment: SegmentInfo;
  edit?: { name: React.ReactNode; description: React.ReactNode; picture: React.ReactNode };
}) {
  const perks = [
    segment.pointsMultiplier > 1 && `×${segment.pointsMultiplier} points`,
    !segment.speedBonus && "No speed bonus: every right answer scores full points",
  ].filter(Boolean) as string[];
  return (
    <div className="segment-intro">
      {edit ? edit.picture : segment.mediaUrl && <img className="segment-intro-img" src={mediaSrc(segment.mediaUrl)} alt="" />}
      {edit ? edit.name : <h1 className="segment-intro-name">{segment.name}</h1>}
      {edit ? edit.description : segment.description && <div className="segment-intro-desc">{segment.description}</div>}
      <div className="segment-intro-meta">
        <span className="side-pill small">{segment.count} question{segment.count === 1 ? "" : "s"}</span>
        {perks.map((p) => <span key={p} className="side-pill small accent-pill">{p}</span>)}
      </div>
    </div>
  );
}

/** The "Join at … · CODE" pill in the top bar. */
export function JoinPill({ joinUrl, code }: { joinUrl: string; code: string }) {
  return <span className="pill">Join at {joinUrl} · <strong className="accent">{code}</strong></span>;
}

/** Small QR in the corner during the game, for late joiners. */
export function CornerQr({ url, code }: { url: string; code: string }) {
  return (
    <div className="corner-qr">
      <JoinQr url={url} size={96} />
      <div>{code}</div>
    </div>
  );
}

/** True once the mouse, keyboard and touch have been still for `ms`. */
function useIdle(ms: number): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    let timer = setTimeout(() => setIdle(true), ms);
    const wake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = setTimeout(() => setIdle(true), ms);
    };
    const events = ["mousemove", "pointerdown", "keydown", "wheel", "focusin"] as const;
    for (const e of events) window.addEventListener(e, wake, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, wake);
    };
  }, [ms]);
  return idle;
}

/**
 * The lobby. `onPlayer` makes names clickable (rename / remove); without it (the editor's
 * preview) names are plain and the streak switch does nothing. `greeting` replaces the
 * greeting line (the editor puts an editable one there).
 */
export function Lobby({ state, joinUrl, qrUrl, onPlayer, greeting: greetingOverride }: {
  state: HostState;
  joinUrl: string;
  qrUrl: string;
  onPlayer?: (id: string) => void;
  greeting?: React.ReactNode;
}) {
  const greeting = state.quizTheme.lobby;
  // Clicking a name opens rename / remove for that player.
  const chip = (p: HostState["players"][number]) =>
    onPlayer ? (
      <button key={p.id} className={`player-chip ${p.connected ? "" : "off"}`} onClick={() => onPlayer(p.id)} title="Rename or remove" aria-label={`${p.name}${p.left ? " (left)" : ""}: rename or remove`}>
        {p.name}{p.left ? " · left" : ""}
      </button>
    ) : (
      <span key={p.id} className="player-chip">{p.name}</span>
    );
  const streaks = (
    <label className="streak-toggle">
      <input type="checkbox" checked={state.streaks} disabled={!onPlayer} onChange={(e) => emit("host:streaks", { on: e.target.checked })} />{" "}
      🔥 Streak bonus <span className="muted">(+50 per correct answer in a row, up to +250)</span>
    </label>
  );
  return (
    <>
      {greetingOverride ??
        (greeting && (greeting.message || greeting.mediaId) && (
          <div className="lobby-greeting">
            {greeting.mediaId && <img src={mediaSrc(`/media/${greeting.mediaId}`)} alt="" />}
            {greeting.message && <RotatingLine text={greeting.message} />}
          </div>
        ))}
      <div className="join-banner with-qr">
        <JoinQr url={qrUrl} size={220} />
        <div>
          <div className="url">Scan the code, or go to <strong>{joinUrl}</strong> and enter</div>
          <div className="code">{state.code}</div>
        </div>
      </div>
      <div className="lobby-count">
        {state.players.length === 0 ? "Waiting for players…" : `${state.players.length} player${state.players.length === 1 ? "" : "s"}`}
      </div>
      {state.teams && !state.teams.secret ? (
        <div className="team-columns lobby">
          {[...state.teams.teams, null].map((t) => {
            const members = state.players.filter((p) => p.teamId === (t?.id ?? null));
            if (!t && members.length === 0) return null;
            return (
              <div key={t?.id ?? "none"} className="team-col" style={{ borderTopColor: t?.color ?? "#475569" }}>
                <div className="team-col-head">
                  <strong>{t?.name ?? (state.teams!.config.assignment === "choose" ? "Choosing a team…" : "No team yet")}</strong>
                  <span>{members.length}{t?.capacity != null ? ` / ${t.capacity}` : ""}</span>
                </div>
                {members.map(chip)}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="player-cloud">
          {state.players.map(chip)}
        </div>
      )}
      {streaks}
    </>
  );
}

/** Hidden teams: revealed after Start, before the first question. */
function TeamReveal({ state }: { state: HostState }) {
  const teams = (state.teams?.teams ?? []).filter((t) => t.memberIds.length > 0);
  return (
    <>
      <h1 className="stage-title">👥 The teams</h1>
      <div className="team-columns lobby reveal">
        {teams.map((t, i) => (
          <div key={t.id} className="team-col" style={{ borderTopColor: t.color, animationDelay: `${i * 0.35}s` }}>
            <div className="team-col-head">
              <span className="team-dot" style={{ background: t.color }} />
              <strong>{t.name}</strong>
              <span>{t.memberIds.length}</span>
            </div>
            {state.players.filter((p) => p.teamId === t.id).map((p) => (
              <span key={p.id} className={`player-chip ${p.connected ? "" : "off"}`}>{p.name}</span>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

export function Leaderboard({ state }: { state: HostState }) {
  return (
    <>
      <h1 className="stage-title">Leaderboard</h1>
      {state.royale?.nextRule && (
        <div className="stage-warning">
          ⚔ End of group: {describeRule(state.royale.nextRule)}
        </div>
      )}
      <div className={state.teams ? "board-split" : ""}>
        {state.teams && (
          <div>
            <h2 className="board-title">Teams</h2>
            <TeamStandings state={state} limit={10} />
          </div>
        )}
        <div>
          {state.teams && <h2 className="board-title">Players</h2>}
          <div className="leaderboard">
            {state.leaderboard.slice(0, 10).map((e, i) => (
              <div key={e.playerId} className={`lb-row ${e.eliminated ? "out" : ""}`} style={{ animationDelay: `${i * 60}ms` }}>
                <span>#{e.rank}</span>
                <span>
                  <TeamDot state={state} teamId={e.teamId} />{e.name}{e.left && <span className="left-tag"> left</span>}
                  {e.streak >= 2 && <span className="streak-tag" title={`${e.streak} correct answers in a row`}>🔥{e.streak}</span>}
                </span>
                <span className="gain">{e.lastPoints > 0 ? `+${e.lastPoints}` : ""}</span>
                <span>{e.score}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

function Elimination({ state }: { state: HostState }) {
  const last = state.royale?.lastElimination;
  if (!last) return null;
  const alive = state.royale!.aliveCount;
  return (
    <>
      <h1 className="stage-title">⚔ Elimination</h1>
      <div className="stage-subtitle">{describeRule(last.rule)}</div>
      {last.eliminated.length === 0 ? (
        <div className="stage-subtitle strong">Nobody is out this round!</div>
      ) : (
        <div className="elim-list">
          {last.eliminated.map((e, i) => (
            <span key={e.id} className="elim-chip" style={{ animationDelay: `${0.3 + i * 0.12}s` }}>{e.name}</span>
          ))}
        </div>
      )}
      <div className="alive-count">{alive} {alive === 1 ? "survivor — we have a winner!" : "players remain"}</div>
    </>
  );
}

export function Final({ state }: { state: HostState }) {
  const top = state.leaderboard.slice(0, 3);
  const order = [top[1], top[0], top[2]]; // 2nd, 1st, 3rd
  // Shorter podium when team standings share the screen.
  const heights = state.teams ? [90, 130, 70] : [160, 230, 120];
  return (
    <>
      <h1 className={`stage-title ${state.teams ? "smaller" : ""}`}>🏆 Final results</h1>
      {state.teams && (
        <>
          <h2 className="board-title">Teams</h2>
          <TeamStandings state={state} limit={5} compact />
          <h2 className="board-title">Players</h2>
        </>
      )}
      <div className={`podium ${state.teams ? "tight" : ""}`}>
        {order.map((e, i) =>
          e ? (
            <div key={e.playerId} className="place" style={{ animation: `slide-up-in 0.6s ${[0.4, 0.9, 0][i]}s both` }}>
              <div className="name"><TeamDot state={state} teamId={e.teamId} />{e.name}</div>
              <div>{e.score} pts</div>
              <div className="block" style={{ height: heights[i] }}>{e.rank}</div>
            </div>
          ) : (
            <div key={i} className="place" />
          ),
        )}
      </div>
      {state.leaderboard.length > 3 && (
        <div className="leaderboard">
          {state.leaderboard.slice(3, 15).map((e) => (
            <div key={e.playerId} className="lb-row small">
              <span>#{e.rank}</span>
              <span><TeamDot state={state} teamId={e.teamId} />{e.name}{e.left && <span className="left-tag"> left</span>}</span>
              <span />
              <span>{e.score}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const CROSSFADE_MS = 1000;

/** Fully stops a player (also cancels a play() that is still starting). */
function stop(el: HTMLAudioElement) {
  el.pause();
  el.removeAttribute("src");
  el.load();
}

/**
 * Ramps an element's volume; returns a cancel function. Uses a timer rather than
 * requestAnimationFrame, which stops in background tabs and would leave music silent.
 */
function fade(el: HTMLAudioElement, to: number, onDone?: () => void): () => void {
  const from = el.volume;
  const start = performance.now();
  const timer = setInterval(() => {
    const t = Math.min(1, (performance.now() - start) / CROSSFADE_MS);
    el.volume = from + (to - from) * t;
    if (t >= 1) {
      clearInterval(timer);
      onDone?.();
    }
  }, 40);
  return () => clearInterval(timer);
}

/**
 * Background music for the current screen. Two players crossfade (~1 s) when the track
 * changes; the same track on the next screen keeps playing without restarting.
 * Browsers may block autoplay until the host interacts with the page.
 */
function Music({ track, paused = false }: { track: HostState["music"]; paused?: boolean }) {
  const players = useRef<[HTMLAudioElement | null, HTMLAudioElement | null]>([null, null]);
  const active = useRef(0); // index of the player carrying the current track
  const currentUrl = useRef<string | null>(null);
  const cancels = useRef<(() => void)[]>([() => {}, () => {}]);
  const [muted, setMuted] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const pausedRef = useRef(paused);

  const url = mediaSrc(track?.url ?? null);
  const loop = track?.loop ?? true;

  useEffect(() => {
    const cur = players.current[active.current];
    if (!cur) return;
    if (url === currentUrl.current) {
      cur.loop = loop; // same track: keep playing, just follow the loop setting
      return;
    }
    // Fade out whatever is playing.
    const outIdx = active.current;
    const out = players.current[outIdx]!;
    cancels.current[outIdx]();
    if (currentUrl.current) cancels.current[outIdx] = fade(out, 0, () => stop(out));
    else stop(out);
    currentUrl.current = url;
    if (!url) return;
    // Fade the new track in on the other player.
    const inIdx = 1 - outIdx;
    const next = players.current[inIdx]!;
    cancels.current[inIdx]();
    next.src = url;
    next.loop = loop;
    next.volume = 0;
    active.current = inIdx;
    if (pausedRef.current) return; // a question clip is playing: start when it ends
    next
      .play()
      .then(() => setBlocked(false))
      // NotAllowedError = autoplay blocked; AbortError just means we stopped it ourselves.
      .catch((e: DOMException) => e.name === "NotAllowedError" && setBlocked(true));
    cancels.current[inIdx] = fade(next, 1);
  }, [url, loop]);

  useEffect(() => {
    for (const p of players.current) if (p) p.muted = muted;
  }, [muted]);

  // Fade out and pause while a question clip plays; resume afterwards.
  useEffect(() => {
    pausedRef.current = paused;
    const idx = active.current;
    const cur = players.current[idx];
    if (!cur || !currentUrl.current || cur.ended) return; // a finished "play once" track stays finished
    cancels.current[idx]();
    if (paused) {
      cancels.current[idx] = fade(cur, 0, () => cur.pause());
    } else {
      cur.play().then(() => setBlocked(false)).catch((e: DOMException) => e.name === "NotAllowedError" && setBlocked(true));
      cancels.current[idx] = fade(cur, 1);
    }
  }, [paused]);

  // On unmount, stop everything and forget the current track, so a remount starts it afresh.
  useEffect(
    () => () => {
      cancels.current.forEach((c) => c());
      for (const p of players.current) if (p) stop(p);
      currentUrl.current = null;
    },
    [],
  );

  return (
    <>
      <audio ref={(el) => { players.current[0] = el; }} preload="auto" />
      <audio ref={(el) => { players.current[1] = el; }} preload="auto" />
      {url && (
        <button
          className="pill"
          onClick={() => {
            const cur = players.current[active.current];
            if (blocked && cur) {
              cur.volume = 1;
              cur.play().then(() => setBlocked(false)).catch(() => {});
            } else setMuted((m) => !m);
          }}
        >
          {blocked ? "🔈 Enable sound" : muted ? "🔇" : "🔊"}
        </button>
      )}
    </>
  );
}

/**
 * Final screen: the game's report. Saved (signed-in host): opens it in a new tab. A device-only quiz
 * hosted while signed in: shown here to print, never stored. Otherwise nothing.
 */
function FinalReportButton() {
  const [report, setReport] = useState<{ id?: string; print?: { quizTitle: string; mode: QuizMode; playedAt: string; data: GameReportData } } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    emit<{ id?: string; print?: any }>("host:report").then((ack) => ack.ok && setReport(ack.data ?? null));
  }, []);
  if (report?.id) return <a className="btn" href={`/reports/${report.id}`} target="_blank" rel="noreferrer">📊 View report</a>;
  if (!report?.print) return null;
  const p = report.print;
  return (
    <>
      <button onClick={() => setOpen(true)}>🖨 Print report</button>
      {open &&
        createPortal(
          <div className="report-print-overlay" role="dialog" aria-label="Game report">
            <div className="row spread no-print">
              <span className="muted">This quiz is kept on this device only, so its report isn't saved. Print it or save it as PDF now.</span>
              <div className="row">
                <button className="primary" onClick={() => window.print()}>🖨 Print or save as PDF</button>
                <button onClick={() => setOpen(false)}>Close</button>
              </div>
            </div>
            <ReportView quizTitle={p.quizTitle} mode={p.mode} playedAt={p.playedAt} data={p.data} />
          </div>,
          document.body,
        )}
    </>
  );
}
