import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { TopBar } from "./Home";
import Backdrop from "../components/Backdrop";
import { Celebration, ProgressCounter, useUploadedFont } from "../components/ThemeExtras";
import QuestionStage from "../components/QuestionStage";
import { StageFloor, StageSet, themeClasses } from "../components/StageSet";
import QuestionMedia from "../components/QuestionMedia";
import { TeamsDialog, TeamStandings, TeamDot } from "../components/Teams";
import { PlayersDialog, PlayerActions } from "../components/Players";
import { api, emit, getSocket, keyFromHash, mediaSrc, OPTION_LETTERS, setHostRejoin, setLocalMediaUrls, themeStyle, useCountdown, usePublicOrigin } from "../lib";
import { isLocalId, localQuizForHosting, localSummary } from "../localQuizzes";
import JoinQr from "../components/JoinQr";
import { ReportView } from "../components/ReportView";
import { createPortal } from "react-dom";
import Modal from "../components/Modal";
import LiveRegion from "../components/LiveRegion";
import Marquee from "../components/Marquee";
import { ruleText, teamLabel, useT } from "../i18n";
import { useLiveGame } from "../reveal";
import { finaleScripts, type Ack, type HostState, type QuizSummary, type SoloReviewItem, type GameReportData, type QuizMode, type DemoCrowd, type SegmentPlay } from "../../../shared/types";
import ConfirmPicks from "../components/ConfirmPicks";
import CodeText from "../components/CodeText";
import FitScreen from "../components/FitScreen";
import ConnectionNotice from "../components/ConnectionNotice";
import Vignette from "../components/Vignette";
import { MascotView, fillWinner, mascotRoom, useMascotPlayer, useMascotScript } from "../components/Mascot";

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
  return <span key={i} className="lobby-rotator" dir="auto">{lines[i] ?? ""}</span>;
}

export default function HostGame() {
  const t = useT();
  const { id = "" } = useParams();
  const key = useMemo(keyFromHash, []);
  const [summary, setSummary] = useState<QuizSummary | null>(null);
  const [state, setState] = useState<HostState | null>(null);
  /** The server no longer has this tab's game (away too long, or a restart): it can't go on. */
  const [gone, setGone] = useState(false);
  useLiveGame(state !== null);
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
    const onState = (s: HostState) => { if (!s.demo) { setState(s); setGone(false); } };
    socket.on("host:state", onState);

    const resume = async () => {
      const saved = sessionStorage.getItem(SESSION_KEY(id));
      if (!saved) return false;
      const ack = await emit("host:resume", JSON.parse(saved));
      // Only a clear "no such room" ends it: after a slow or dropped answer the next connect tries again.
      if (!ack.ok && ack.code === "roomNotFound") {
        sessionStorage.removeItem(SESSION_KEY(id));
        setGone(true);
      }
      return ack.ok;
    };
    resume();
    setHostRejoin(resume);
    socket.on("connect", resume); // re-attach after a network drop
    return () => {
      socket.off("host:state", onState);
      socket.off("connect", resume);
      setHostRejoin(null);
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
    if (!ack.ok) return setError(ack.error ?? t.host.couldNotOpen);
    sessionStorage.setItem(SESSION_KEY(id), JSON.stringify(ack.data));
  }

  async function endGame() {
    await emit("host:end");
    sessionStorage.removeItem(SESSION_KEY(id));
    setState(null);
    setGone(false);
  }

  // Final results stay up even when the room has closed: there is nothing left to play.
  if (!state || !mediaReady || (gone && state.phase !== "final")) {
    return (
      <div className="page">
        <TopBar />
        <div className="open-room">
          <Link to="/host">{t.host.chooseAnother}</Link>
          <div className="card stack">
            {gone && <p className="error" role="alert">{t.host.gameGone}</p>}
            {summary ? (
              <>
                <h1 dir="auto">{summary.title}</h1>
                {summary.description && <p className="muted" dir="auto">{summary.description}</p>}
                <p><span className="open-room-fact">{t.common.questions(summary.questionCount)}</span></p>
                <button className="primary big open-room-go" onClick={openRoom} disabled={busy || summary.questionCount === 0}>
                  {t.host.openRoom}
                </button>
              </>
            ) : (
              !error && <p className="muted">{t.common.loading}</p>
            )}
            {error && <p className="error" role="alert">{error}</p>}
          </div>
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
    if (!win) alert(t.host.popupBlocked);
    else win.focus();
  }

  return <HostStage state={state} onNext={() => emit("host:next")} onEnd={endGame} onTeamsWindow={openTeamsWindow} />;
}

/** The editor's demo of one question: its place in the whole quiz (the room holds only that question). */
export interface DemoStage {
  index: number;
  total: number;
  /** Its place in its segment, if it is in one. */
  segment: { position: number; count: number } | null;
  /** How its CPU players answer; null = there are none. */
  crowd: DemoCrowd | null;
  onReplay: () => void;
}

/** Clicks on Next this soon after confirming a solo answer are the same (double) click. */
const AFTER_CONFIRM_MS = 700;

export function HostStage({
  state, onNext, onEnd, onTeamsWindow, demo,
}: { state: HostState; onNext: () => void; onEnd: () => void; onTeamsWindow: (hidden: boolean) => void; demo?: DemoStage }) {
  const t = useT();
  const h = t.host;
  const secondsLeft = useCountdown(state.endsAt, state.serverNow);
  const theme =
    state.phase === "intro" && state.segment ? state.segment.theme
    : state.question && ["question", "reveal", "leaderboard"].includes(state.phase) ? state.question.theme
    : state.quizTheme;
  const seg = state.segment && { ...state.segment, ...demo?.segment };
  const royale = state.royale;
  const transition = state.question?.transition ?? "fade";
  // A question and its answer reveal are one screen: the reveal changes it in place (answers dim, the
  // right one stands out, counts come in) instead of fading in a new copy. Each time a question is
  // asked (a replay too) it's a new screen, with the question's transition.
  const asked = useRef({ phase: "", n: 0 });
  if (asked.current.phase !== state.phase) {
    if (state.phase === "question") asked.current.n++;
    asked.current.phase = state.phase;
  }
  const onQuestion = state.phase === "question" || state.phase === "reveal";
  const onSet = onQuestion && !!state.question; // the theme's frame and floor
  const screenKey = onQuestion ? `q-${asked.current.n}-${state.questionIndex}` : `${state.phase}-${state.questionIndex}`;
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
  /** End game pressed: asks first. */
  const [endOpen, setEndOpen] = useState(false);
  const solo = state.solo;
  /** Solo select-all: the answers ticked but not confirmed yet. */
  const [ticked, setTicked] = useState<number[]>([]);
  useEffect(() => setTicked([]), [screenKey]);
  /** The question's number in the quiz, for showing only (a demo's room has just the one question). */
  const place = demo
    ? { index: demo.index, total: demo.total, results: Array.from({ length: demo.total }, (_, i) => (i === demo.index ? solo?.results[0] ?? null : null)) }
    : { index: state.questionIndex, total: state.totalQuestions, results: solo?.results };
  const fix = state.phase === "reveal" ? state.fix : null;
  useEffect(() => { if (state.phase !== "reveal") setFixOpen(false); }, [state.phase]);
  useEffect(() => { if (!state.jump) setJumpOpen(false); }, [state.jump]);
  const dialogOpen = teamsOpen || playersOpen || actionsFor !== null || soloAsk || fixOpen || jumpOpen || endOpen;
  const idle = useIdle(3000);
  // A question clip is playing: the background music pauses meanwhile.
  const [clipPlaying, setClipPlaying] = useState(false);
  const onClipPlaying = useCallback((p: boolean) => setClipPlaying(p), []);
  const awaitingMedia = state.phase === "question" && !!state.question?.awaitingMedia;
  useUploadedFont(theme.fontMediaId);

  // The mascot: each screen is a moment, and the reveal is one of its reactions (a host fix that
  // changes the reaction plays the new one). The most-picked answer's own lines, if it has any, play
  // instead of the reaction. It stays idle while a question's clip plays.
  const mascot = (state.phase === "elimination" && seg ? seg.theme : theme).mascot;
  const moment = state.phase === "reveal" ? state.reaction : state.phase;
  const answerLines = state.question?.options.flatMap((o) => o.mascot ?? []);
  const pickLines = state.reactionPick === null ? null : state.question?.options[state.reactionPick].mascot ?? null;
  // The final results have lines by how the game went; there {winner} becomes the winners' names.
  const finalLines = finaleScripts(mascot, state.outcome);
  const mascotKey = `${screenKey}-${pickLines ? `pick${state.reactionPick}` : moment}`;
  const clipKind = state.question?.media?.kind;
  const [clipDone, setClipDone] = useState("");
  const clipFirst = state.phase === "question" && (clipKind === "video" || clipKind === "audio") && clipDone !== screenKey;
  const script = useMascotScript(mascot, moment, mascotKey, pickLines ?? finalLines);
  const mascotPlayer = useMascotPlayer(mascot, state.outcome ? fillWinner(script, state.outcome.winners.map((w) => teamLabel(t, w)), !!solo) : script, mascotKey, clipFirst, answerLines);
  const room = mascotRoom(mascotPlayer);
  /** Key-press mascots: the host's Next goes through the lines first. */
  const pressMascot = mascot?.advance === "key" && mascotPlayer.step ? mascotPlayer.press : null;
  const mascotHolds = awaitingMedia && !!state.question?.mascotHolds;
  const mascotDone = mascotHolds && !clipFirst && !mascotPlayer.step;
  useEffect(() => {
    if (mascotDone) emit("host:mediaEnded", { questionIndex: state.questionIndex });
  }, [mascotDone, state.questionIndex]);
  const waitNote = mascotHolds ? h.answersAfterMascot : h.answersAfterClip;

  const nextLabel: Record<HostState["phase"], string> = {
    lobby: h.next.start, // no hint on the projector that hidden teams exist
    teams: h.next.firstQuestion,
    intro: h.next.begin,
    question: awaitingMedia ? h.next.openAnswers : h.next.endQuestion,
    reveal: state.lastQuestion ? h.next.finalResults
      // A voided question, or a segment showing its leaderboard only at its end (an elimination always shows it).
      : solo || fix?.voided || (seg?.leaderboard === "end" && seg.position !== null && seg.position < seg.count && !royale?.nextRule) ? h.next.nextQuestion
      : h.next.leaderboard,
    leaderboard: solo ? (solo.segmentResults?.next.kind === "final" ? h.next.finalResults : h.next.continue)
      : royale?.nextRule ? h.next.eliminate : h.next.nextQuestion,
    elimination: state.lastQuestion || (royale && royale.aliveCount <= 1) ? h.next.finalResults : h.next.nextQuestion,
    final: "",
  };

  // Solo select-all: the confirm button takes Next's place in the dock, and Next comes back there. A
  // double click on it must not skip the answer.
  const confirming = !!solo && !!state.question?.selectAll && state.phase === "question" && !awaitingMedia;
  const confirmedAt = useRef(0);
  const justConfirmed = () => Date.now() - confirmedAt.current < AFTER_CONFIRM_MS;

  // An empty lobby's Start asks whether the presenter wants to play it solo.
  const advance = () => {
    if (justConfirmed()) return;
    if (pressMascot) pressMascot();
    else if (state.phase === "lobby" && state.players.length === 0) setSoloAsk(true);
    else onNext();
  };
  const advanceRef = useRef(advance);
  advanceRef.current = advance;
  // A demo stops at its answer.
  const canAdvance = (state.phase !== "final" && !(demo && state.phase === "reveal")) || !!pressMascot;

  // Space / Enter / → advance the game (handy with a presentation clicker).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!canAdvance || dialogOpen) return;
      const target = e.target as HTMLElement | null;
      // Typing, or a focused button (Space/Enter press it) or link: leave the key alone.
      if (target && ["INPUT", "SELECT", "TEXTAREA", "BUTTON", "A"].includes(target.tagName) && e.key !== "ArrowRight" && e.key !== "PageDown") return;
      if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight" || e.key === "PageDown") {
        e.preventDefault();
        advanceRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canAdvance, dialogOpen]);

  const soloPick = solo?.pick ?? null;
  // After a host fix the audience sees what changed.
  const fixNote = fix?.voided
    ? <div className="side-pill"><span className="solo-result">🚫 {h.voided}</span><br /><small>{h.noPoints}</small></div>
    : fix?.changed ? <div className="side-pill small">✎ {h.corrected}</div> : null;
  const soloSide =
    state.phase === "reveal" && fix?.voided ? fixNote
    : state.phase === "reveal"
      ? soloPick
        ? soloPick.correct
          ? <div className="side-pill"><span className="solo-result">✅ +{soloPick.points}</span></div>
          : soloPick.points > 0
          ? <div className="side-pill"><span className="solo-result">🌓 +{soloPick.points}</span><br /><small>{t.play.partly}</small></div>
          : <div className="side-pill"><span className="solo-result">❌ {h.wrong}</span></div>
        : <div className="side-pill"><span className="solo-result">⏱ {h.timesUp}</span></div>
      : awaitingMedia
        ? <div className="side-pill small">{waitNote}</div>
        : null; // the solo intro explains clicking an answer; nothing here keeps the question centered

  // Spoken by screen readers when the screen changes (the projector's host may use one).
  const spoken =
    state.phase === "question" ? h.announceQuestion(place.index + 1, place.total)
    : state.phase === "reveal" ? h.announceReveal
    : state.phase === "leaderboard" ? h.leaderboardTitle
    : state.phase === "elimination" ? h.elimination
    : state.phase === "final" ? h.finalTitle
    : state.phase === "intro" ? seg?.name ?? ""
    : "";

  return (
    <div className={`stage ${themeClasses(theme)} ${idle && !dialogOpen && !confirming ? "idle" : ""}`} style={themeStyle(theme)}>
      <Backdrop backdrop={theme.backdrop} />
      <Vignette theme={theme} />
      {onSet && <StageFloor floor={theme.floor} />}
      <ConnectionNotice />
      {state.phase === "final" && <Celebration config={state.quizTheme.celebration} />}
      <div className="stage-bar">
        <LiveRegion message={spoken} />
        <Marquee className="pill" text={state.quizTitle} />
        {seg && state.phase !== "intro" && <SegmentPill segment={seg} />}
        {royale && <span className="pill">⚔ {h.battleRoyale}{state.phase !== "lobby" ? ` · ${h.left(royale.aliveCount)}` : ""}</span>}
        <div className="spacer" />
        {!solo && <JoinPill joinUrl={joinUrl} code={state.code} />}
        {demo?.crowd && <span className="pill"><span aria-hidden="true">🤖 </span>{t.editor.demo.crowds[demo.crowd]}</span>}
        {(demo || (state.questionIndex >= 0 && state.phase !== "final" && state.phase !== "intro")) && <ProgressCounter style={theme.progress} {...place} />}
        {solo && !demo && <span className="pill">🎮 {h.solo} · <strong className="accent">{t.common.pts(solo.score)}</strong></span>}
        <Music track={state.music} paused={clipPlaying} />
      </div>

      <StageSet theme={theme} on={onSet}>
      <div key={screenKey} className={`stage-body aq-enter-${onQuestion ? transition : "fade"} ${!solo && state.phase !== "lobby" && state.phase !== "final" ? "has-corner" : ""} ${room.className}`} style={room.style}>
        {state.phase === "lobby" && <Lobby state={state} joinUrl={joinUrl} qrUrl={qrUrl} onPlayer={setActionsFor} />}
        {state.phase === "teams" && <TeamReveal state={state} />}
        {state.phase === "intro" && seg && <SegmentIntro segment={seg} />}

        {(state.phase === "question" || state.phase === "reveal") && state.question && (
          <FitScreen phase={state.phase}>
          <QuestionStage
            text={state.question.text}
            options={state.question.options}
            secondsLeft={state.phase === "question" ? secondsLeft : null}
            totalSeconds={state.question.timeLimitSec}
            reveal={state.phase === "reveal" ? { counts: solo && !demo?.crowd ? null : state.answerCounts } : null}
            onPick={solo && state.phase === "question" && !awaitingMedia
              ? (i) => state.question!.selectAll
                ? setTicked((list) => (list.includes(i) ? list.filter((k) => k !== i) : [...list, i]))
                : emit("host:answer", { optionIndex: i })
              : undefined}
            selectAll={state.question.selectAll}
            ticked={confirming ? ticked : null}
            noneCorrect={state.phase === "reveal" && state.question.selectAll && !fix?.voided && !state.question.options.some((o) => o.isCorrect)}
            picked={solo && state.phase === "reveal" ? soloPick?.picks ?? null : null}
            wrongMarks={theme.wrongMarks}
            media={
              state.question.media ? (
                <QuestionMedia
                  media={state.question.media}
                  autoPlay={state.phase === "question"}
                  onPlayingChange={onClipPlaying}
                  onEnded={() => {
                    setClipDone(screenKey);
                    if (awaitingMedia && !mascotHolds) emit("host:mediaEnded", { questionIndex: state.questionIndex });
                  }}
                />
              ) : null
            }
            sideInfo={
              solo ? soloSide : awaitingMedia ? (
                <div className="side-pill small">{waitNote}</div>
              ) : state.phase === "question" ? (
                <div className="side-pill">
                  <strong>{state.answeredCount} / {state.eligibleCount}</strong> {h.answered}
                </div>
              ) : fixNote
            }
          />
          </FitScreen>
        )}

        {state.phase === "leaderboard" && (solo?.segmentResults ? <SoloSegmentResults results={solo.segmentResults} /> : <Leaderboard state={state} />)}
        {state.phase === "elimination" && <Elimination state={state} />}
        {state.phase === "final" && (solo?.review ? <SoloReview solo={solo} /> : <Final state={state} />)}
      </div>
      </StageSet>
      {/* The host's buttons float at the bottom; the top bar only informs. From the start: the
          room, this moment, and Next pinned to the end, so it never moves or swaps places with another button.
          End game shows only once the game is over; ending early is in the Questions pop-up. */}
      <div className="host-controls host-dock" role="group" aria-label={h.controls}>
        {confirming && <button onClick={advance}>{pressMascot ? h.next.mascot : h.next.endQuestion}</button>}
        {!demo && state.phase === "final" && <button onClick={() => setEndOpen(true)}><span aria-hidden="true">✕ </span>{h.endGame}</button>}
        {!solo && <button onClick={() => setPlayersOpen(true)}><span aria-hidden="true">🧑 </span>{h.players}</button>}
        {!solo && state.phase !== "final" && <button onClick={() => setTeamsOpen(true)}><span aria-hidden="true">👥 </span>{h.teams}</button>}
        {demo && <button onClick={onEnd}>{h.backToEditor}</button>}
        {state.phase === "reveal" && !demo && <button onClick={() => setFixOpen(true)}><span aria-hidden="true">✎ </span>{h.fixAnswer}</button>}
        {state.jump && <button onClick={() => setJumpOpen(true)}><span aria-hidden="true">📋 </span>{h.jump}</button>}
        {confirming && (
          <ConfirmPicks key={screenKey} count={ticked.length} pointer="click" onConfirm={() => { confirmedAt.current = Date.now(); emit("host:answer", { picks: ticked }); }} />
        )}
        {canAdvance && !confirming && <button className="primary" onClick={advance}>{pressMascot ? h.next.mascot : nextLabel[state.phase]} <span aria-hidden="true">▶</span></button>}
        {demo && state.phase === "reveal" && !pressMascot && <button className="primary" onClick={() => { if (!justConfirmed()) demo.onReplay(); }}>{h.playAgain}</button>}
        {state.phase === "final" && !solo && <FinalReportButton />}
      </div>
      {/* Small QR in the corner during the game, for late joiners. */}
      {!solo && state.phase !== "lobby" && state.phase !== "final" && (
        <CornerQr url={qrUrl} code={state.code} />
      )}
      <MascotView player={mascotPlayer} qr={!solo && state.phase !== "lobby" && state.phase !== "final"} />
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
      {endOpen && (
        <Modal onClose={() => setEndOpen(false)} labelledBy="end-title" className="ask-dialog">
          <h2 id="end-title" style={{ margin: 0 }}>{h.endConfirm}</h2>
          <div className="row">
            <div className="spacer" />
            <button autoFocus onClick={() => setEndOpen(false)}>{t.common.cancel}</button>
            <button className="danger" onClick={onEnd}>{h.endGame}</button>
          </div>
        </Modal>
      )}
      {jumpOpen && state.jump && <JumpDialog state={state} jump={state.jump} onClose={() => setJumpOpen(false)} onEnd={() => { setJumpOpen(false); setEndOpen(true); }} />}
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
  const t = useT();
  const h = t.host;
  const options = state.question!.options;
  // Currently in force (a voided question starts from the quiz's own answers).
  const current = fix.voided ? fix.original : options.map((o) => o.isCorrect);
  const [picked, setPicked] = useState<boolean[]>(current);
  const [error, setError] = useState("");
  const send = async (payload: { correct: number[] } | { voided: true } | null) => {
    const ack = await emit("host:fix", { fix: payload });
    if (!ack.ok) setError(ack.error ?? h.couldNotFix);
    else onClose();
  };
  const unchanged = !fix.voided && picked.every((p, i) => p === current[i]);
  const counts = state.answerCounts;
  return (
    <Modal onClose={onClose} labelledBy="fix-title" className="fix-dialog">
        <h2 id="fix-title" style={{ margin: 0 }}><span aria-hidden="true">✎ </span>{h.fixTitle}</h2>
        <p className="muted" style={{ margin: 0 }}>{state.question!.selectAll ? h.fixHelpAll : h.fixHelp}</p>
        <div className="fix-options">
          {options.map((o, i) => (
            <label key={o.id} className={`fix-option ${picked[i] ? "on" : ""}`}>
              <input
                type="checkbox"
                checked={picked[i]}
                onChange={(e) => setPicked(picked.map((p, k) => (k === i ? e.target.checked : p)))}
              />
              <strong>{OPTION_LETTERS[i]}.</strong> <span className="fix-text" dir="auto">{o.text ? <CodeText text={o.text} /> : o.mediaUrl ? h.picture : ""}</span>
              {fix.original[i] && <span className="tag">{h.quizAnswer}</span>}
              {counts && <span className="muted">{h.picked(counts[i])}</span>}
            </label>
          ))}
        </div>
        {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
        <div className="row">
          {fix.changed && <button onClick={() => send(null)}>{h.undoFix}</button>}
          {!fix.voided && <button className="danger" onClick={() => send({ voided: true })}>{h.voidQuestion}</button>}
          <div className="spacer" />
          <button onClick={onClose}>{t.common.cancel}</button>
          <button
            className="primary"
            disabled={unchanged || (!state.question!.selectAll && !picked.some(Boolean))}
            title={!state.question!.selectAll && !picked.some(Boolean) ? h.tickOne : undefined}
            onClick={() => send({ correct: picked.flatMap((p, i) => (p ? [i] : [])) })}
          >
            {h.apply}
          </button>
        </div>
    </Modal>
  );
}

type JumpTarget = { question: number } | { segment: number; play: SegmentPlay } | { final: true };
/** One way to go on, on the pop-up's second step. */
interface JumpChoice { target: JumpTarget; label: string; note?: string }

/**
 * Between questions: jump to any question (a played one is replayed, its points taken back first),
 * to a segment (a partly played one asks what to play), or straight to the final results.
 * Questions jumped over come back after the end of the quiz.
 */
function JumpDialog({ state, jump, onClose, onEnd }: { state: HostState; jump: NonNullable<HostState["jump"]>; onClose: () => void; onEnd: () => void }) {
  const t = useT();
  const h = t.host;
  /** The second step: a jump that takes something back or drops something, or a partly played segment's choices. */
  const [step, setStep] = useState<{ title: string; text?: string; choices: JumpChoice[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async (target: JumpTarget) => {
    setBusy(true);
    setError("");
    const ack = await emit("host:jump", target);
    setBusy(false);
    if (!ack.ok) setError(ack.error ?? h.couldNotJump);
    else onClose();
  };
  const back = () => { setStep(null); setError(""); };
  const unplayed = jump.questions.filter((q) => !q.played).length;
  const current = ["reveal", "leaderboard", "elimination"].includes(state.phase) ? state.questionIndex : -1;
  // Only the segment being played starts open, so a long quiz still fits; the others open with a click.
  const [open, setOpen] = useState(() => new Set([jump.questions[current]?.segment ?? jump.questions.find((q) => !q.played)?.segment ?? 0]));
  const toggle = (k: number) => setOpen((o) => { const n = new Set(o); if (!n.delete(k)) n.add(k); return n; });
  const currentRow = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (!step) currentRow.current?.scrollIntoView({ block: "nearest" }); }, [step]);

  const segmentJump = (k: number) => {
    const sg = jump.segments[k];
    const played = sg.count - sg.unplayed;
    if (!played) return go({ segment: k, play: "unplayed" });
    const revive = sg.eliminated ? ` ${h.replayRevives}` : "";
    const all: JumpChoice = { target: { segment: k, play: "all" }, label: h.playAll(sg.count), note: h.playAllNote + revive };
    if (!sg.unplayed) return setStep({ title: h.replaySegmentTitle(sg.name), text: all.note, choices: [{ target: all.target, label: h.replaySegment }] });
    setStep({
      title: h.partlyPlayed(sg.name, played, sg.count),
      choices: [
        { target: { segment: k, play: "unplayed" }, label: h.playUnplayed(sg.unplayed), note: h.playUnplayedNote },
        { target: { segment: k, play: "played" }, label: h.playPlayed(played), note: h.playPlayedNote + revive },
        all,
      ],
    });
  };

  const row = (i: number) => {
    const q = jump.questions[i];
    return (
      <button
        key={`q${i}`}
        ref={i === current ? currentRow : undefined}
        disabled={busy}
        className={`jump-q ${q.segment !== null ? "in-seg" : ""} ${q.played ? "played" : ""} ${i === current ? "current" : ""}`}
        onClick={() =>
          q.played
            ? setStep({ title: h.replayQuestionTitle(i + 1), text: h.replayNote, choices: [{ target: { question: i }, label: h.replayQuestion }] })
            : go({ question: i })
        }
      >
        <span className="num">{i + 1}.</span>
        <span className="text" dir="auto">{q.text ? <CodeText text={q.text} /> : h.noText}</span>
        <span className="state">{i === current ? h.now : q.played ? h.playedReplay : ""}</span>
      </button>
    );
  };

  const problem = error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>;
  if (step) {
    const single = step.choices.length === 1;
    return (
      <Modal key="step" onClose={back} labelledBy="jump-title" className="jump-dialog">
        <h2 id="jump-title" style={{ margin: 0 }} dir="auto">{step.title}</h2>
        {step.text && <p className="muted" style={{ margin: 0 }}>{step.text}</p>}
        {!single && (
          <div className="modal-body jump-choices">
            {step.choices.map((c, i) => (
              <button key={i} autoFocus={i === 0} disabled={busy} onClick={() => go(c.target)}>
                <strong>{c.label}</strong>
                <span className="muted">{c.note}</span>
              </button>
            ))}
          </div>
        )}
        {problem}
        <div className="row">
          <div className="spacer" />
          <button onClick={back}>{t.common.back}</button>
          {single && <button className="primary" autoFocus disabled={busy} onClick={() => go(step.choices[0].target)}>{step.choices[0].label}</button>}
        </div>
      </Modal>
    );
  }
  return (
    <Modal key="list" onClose={onClose} labelledBy="jump-title" className="jump-dialog">
      <h2 id="jump-title" style={{ margin: 0 }}><span aria-hidden="true">📋 </span>{h.jumpTitle}</h2>
      <p className="muted" style={{ margin: 0 }}>
        {h.jumpHelp}
        {state.royale && h.jumpRoyale}
      </p>
      <div className="modal-body jump-list">
        {jump.questions.map((q, i) => {
          const k = q.segment;
          if (k === null) return row(i);
          const sg = jump.segments[k];
          if (sg.start !== i) return null; // listed under its segment
          return (
            <div key={`s${k}`} className="jump-group">
              <div className="jump-seg">
                <button className="jump-seg-name" aria-expanded={open.has(k)} onClick={() => toggle(k)}>
                  <span className="caret" aria-hidden="true">▸</span>
                  <strong dir="auto">{sg.name}</strong>
                  <span className="muted">{sg.unplayed ? h.notPlayed(sg.unplayed, sg.count) : h.allPlayed}</span>
                </button>
                <button disabled={busy} onClick={() => segmentJump(k)}>
                  {sg.unplayed === sg.count ? h.startSegment : sg.unplayed ? h.playSegment : h.replaySegment}
                </button>
              </div>
              {open.has(k) && Array.from({ length: sg.count }, (_, n) => row(sg.start + n))}
            </div>
          );
        })}
      </div>
      {problem}
      <div className="row">
        <button
          disabled={busy}
          onClick={() =>
            unplayed
              ? setStep({ title: h.finalNowTitle, text: h.finalNowNote(unplayed), choices: [{ target: { final: true }, label: h.showFinal }] })
              : go({ final: true })
          }
        >
          {h.finalNow}
        </button>
        <button className="danger" disabled={busy} onClick={onEnd}>{h.endGame}</button>
        <div className="spacer" />
        <button onClick={onClose}>{t.common.cancel}</button>
      </div>
    </Modal>
  );
}

/** Start with an empty room: play the quiz yourself on this screen? */
function SoloConfirm({ onClose, onPlay }: { onClose: () => void; onPlay: () => void }) {
  const h = useT().host;
  return (
    <Modal onClose={onClose} labelledBy="solo-title">
        <h2 id="solo-title" style={{ margin: 0 }}><span aria-hidden="true">🎮 </span>{h.nobodyJoined}</h2>
        <p className="muted" style={{ margin: 0 }}>{h.soloHelp}</p>
        <div className="row">
          <div className="spacer" />
          <button onClick={onClose}>{h.keepWaiting}</button>
          <button className="primary" autoFocus onClick={onPlay}>{h.playMyself}</button>
        </div>
    </Modal>
  );
}

/** Solo play's final screen: every question, the right answers and what was picked. */
function SoloReview({ solo }: { solo: NonNullable<HostState["solo"]> }) {
  const t = useT();
  const review = solo.review ?? [];
  return (
    <>
      <h1 className="stage-title smaller"><span aria-hidden="true">🏁 </span>{t.common.points(solo.score)}</h1>
      <div className="stage-subtitle">{t.host.rightOf(rightCount(review), review.length)}</div>
      <ReviewList items={review} firstNumber={1} />
    </>
  );
}

/** Solo play, after a segment's last question: its answers and what comes next. */
function SoloSegmentResults({ results }: { results: NonNullable<NonNullable<HostState["solo"]>["segmentResults"]> }) {
  const t = useT();
  const n = results.next;
  return (
    <>
      <h1 className="stage-title smaller" dir="auto">{t.host.segmentComplete(results.name)}</h1>
      <div className="stage-subtitle">{t.host.rightOf(rightCount(results.review), results.review.length)}</div>
      <ReviewList items={results.review} firstNumber={results.firstNumber} />
      <div className="solo-next">
        {t.host.upNext} <strong dir="auto">{n.kind === "final" ? t.host.finalTitle : n.kind === "segment" ? n.name : t.play.question(n.number)}</strong>
      </div>
    </>
  );
}

const pickedRight = (r: SoloReviewItem) => !!r.pick?.correct;
const rightCount = (items: SoloReviewItem[]) => items.filter(pickedRight).length;

/** Each question with the right answers and what was picked. */
function ReviewList({ items, firstNumber }: { items: SoloReviewItem[]; firstNumber: number }) {
  const t = useT();
  const h = t.host;
  return (
    <div className="solo-review">
      {items.map((r, i) => {
        const ok = pickedRight(r);
        const partly = !ok && !!r.pick && r.pick.points > 0;
        const noneRight = r.selectAll && !r.options.some((o) => o.isCorrect);
        const pickedNone = !!r.pick && !r.pick.picks.length;
        return (
          <div key={i} className="solo-review-row" style={{ animationDelay: `${Math.min(i, 12) * 60}ms` }}>
            <span className="mark" role="img" aria-label={ok ? h.right : partly ? t.play.partly : r.pick ? h.wrong : h.noAnswer}>{ok ? "✅" : partly ? "🌓" : r.pick ? "❌" : "⏱"}</span>
            <span className="q" dir="auto">{firstNumber + i}. <CodeText text={r.text} /></span>
            <span className="pts">{r.pick && r.pick.points > 0 ? `+${r.pick.points}` : "0"}</span>
            <div className="opts">
              {r.options.map((o, j) => (
                <span key={j} className={`opt ${o.isCorrect ? "right" : ""} ${r.pick?.picks.includes(j) ? "mine" : ""}`} dir="auto">
                  {o.isCorrect ? "✓ " : r.pick?.picks.includes(j) ? "✗ " : ""}
                  {o.text ? <CodeText text={o.text} /> : o.mediaUrl ? h.picturePick : ""}
                  {r.pick?.picks.includes(j) && h.you}
                </span>
              ))}
              {(noneRight || (r.selectAll && pickedNone)) && (
                <span className={`opt ${noneRight ? "right" : ""} ${pickedNone ? "mine" : ""}`}>
                  {noneRight ? "✓ " : "✗ "}{t.play.none}{pickedNone && h.you}
                </span>
              )}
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
  const h = useT().host;
  return (
    <span className="pill segment-pill">
      <bdi>{segment.name}</bdi>
      {segment.position !== null && <> · {h.positionOf(segment.position, segment.count)}</>}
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
  const t = useT();
  const perks = [
    segment.pointsMultiplier > 1 && t.host.timesPoints(segment.pointsMultiplier),
    !segment.speedBonus && t.host.noSpeedBonus,
  ].filter(Boolean) as string[];
  return (
    <div className="segment-intro">
      {edit ? edit.picture : segment.mediaUrl && <img className="segment-intro-img" src={mediaSrc(segment.mediaUrl)} alt="" />}
      {edit ? edit.name : <h1 className="segment-intro-name" dir="auto">{segment.name}</h1>}
      {edit ? edit.description : segment.description && <div className="segment-intro-desc" dir="auto">{segment.description}</div>}
      <div className="segment-intro-meta">
        <span className="side-pill small">{t.common.questions(segment.count)}</span>
        {perks.map((p) => <span key={p} className="side-pill small accent-pill">{p}</span>)}
      </div>
    </div>
  );
}

/** The "Join at … · CODE" pill in the top bar. */
export function JoinPill({ joinUrl, code }: { joinUrl: string; code: string }) {
  const h = useT().host;
  return <span className="pill">{h.joinAt} <bdi>{joinUrl}</bdi> · <strong className="accent">{code}</strong></span>;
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
  const t = useT();
  const h = t.host;
  const greeting = state.quizTheme.lobby;
  // Clicking a name opens rename / remove for that player.
  const chip = (p: HostState["players"][number]) =>
    onPlayer ? (
      <button key={p.id} className={`player-chip ${p.connected ? "" : "off"}`} onClick={() => onPlayer(p.id)} title={h.renameOrRemove} aria-label={h.playerActions(p.name, p.left)}>
        <bdi>{p.name}</bdi>{p.left ? h.leftTag : ""}
      </button>
    ) : (
      <span key={p.id} className="player-chip"><bdi>{p.name}</bdi></span>
    );
  const streaks = (
    <label className="streak-toggle">
      <input type="checkbox" checked={state.streaks} disabled={!onPlayer} onChange={(e) => emit("host:streaks", { on: e.target.checked })} />{" "}
      <span aria-hidden="true">🔥 </span>{h.streakBonus} <span className="muted">{h.streakHelp}</span>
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
          <div className="url">{h.scanOr} <strong><bdi>{joinUrl}</bdi></strong> {h.andEnter}</div>
          <div className="code">{state.code}</div>
        </div>
      </div>
      <div className="lobby-count">
        {state.players.length === 0 ? h.waitingPlayers : t.common.players(state.players.length)}
      </div>
      {state.teams && !state.teams.secret ? (
        <div className="team-columns lobby">
          {[...state.teams.teams, null].map((team) => {
            const members = state.players.filter((p) => p.teamId === (team?.id ?? null));
            if (!team && members.length === 0) return null;
            return (
              <div key={team?.id ?? "none"} className="team-col" style={{ borderTopColor: team?.color ?? "#475569" }}>
                <div className="team-col-head">
                  <strong dir="auto">{team ? teamLabel(t, team) : state.teams!.config.assignment === "choose" ? h.choosingTeam : h.noTeamYet}</strong>
                  <span>{members.length}{team?.capacity != null ? ` / ${team.capacity}` : ""}</span>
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
  const t = useT();
  const teams = (state.teams?.teams ?? []).filter((x) => x.memberIds.length > 0);
  return (
    <>
      <h1 className="stage-title"><span aria-hidden="true">👥 </span>{t.host.theTeams}</h1>
      <div className="team-columns lobby reveal">
        {teams.map((team, i) => (
          <div key={team.id} className="team-col" style={{ borderTopColor: team.color, animationDelay: `${i * 0.35}s` }}>
            <div className="team-col-head">
              <span className="team-dot" style={{ background: team.color }} />
              <strong dir="auto">{teamLabel(t, team)}</strong>
              <span>{team.memberIds.length}</span>
            </div>
            {state.players.filter((p) => p.teamId === team.id).map((p) => (
              <span key={p.id} className={`player-chip ${p.connected ? "" : "off"}`}><bdi>{p.name}</bdi></span>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

export function Leaderboard({ state }: { state: HostState }) {
  const t = useT();
  const h = t.host;
  return (
    <>
      <h1 className="stage-title">{h.leaderboardTitle}</h1>
      {state.royale?.nextRule && (
        <div className="stage-warning">
          <span aria-hidden="true">⚔ </span>{h.endOfGroup(ruleText(t, state.royale.nextRule))}
        </div>
      )}
      <div className={state.teams ? "board-split" : ""}>
        {state.teams && (
          <div>
            <h2 className="board-title">{h.teams}</h2>
            <TeamStandings state={state} limit={10} />
          </div>
        )}
        <div>
          {state.teams && <h2 className="board-title">{h.players}</h2>}
          <div className="leaderboard">
            {state.leaderboard.slice(0, 10).map((e, i) => (
              <div key={e.playerId} className={`lb-row ${e.eliminated ? "out" : ""}`} style={{ animationDelay: `${i * 60}ms` }}>
                <span>#{e.rank}</span>
                <span>
                  <TeamDot state={state} teamId={e.teamId} /><bdi>{e.name}</bdi>{e.left && <span className="left-tag">{h.leftLabel}</span>}
                  {e.streak >= 2 && <span className="streak-tag" title={h.inARow(e.streak)} aria-label={h.inARow(e.streak)}>🔥{e.streak}</span>}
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
  const t = useT();
  const h = t.host;
  const alive = state.royale!.aliveCount;
  return (
    <>
      <h1 className="stage-title"><span aria-hidden="true">⚔ </span>{h.elimination}</h1>
      <div className="stage-subtitle">{ruleText(t, last.rule)}</div>
      {last.eliminated.length === 0 ? (
        <div className="stage-subtitle strong">{h.nobodyOut}</div>
      ) : (
        <div className="elim-list">
          {last.eliminated.map((e, i) => (
            <span key={e.id} className="elim-chip" style={{ animationDelay: `${0.3 + i * 0.12}s` }}><bdi>{e.name}</bdi></span>
          ))}
        </div>
      )}
      <div className="alive-count">{alive} {alive === 1 ? h.survivor : h.playersRemain}</div>
    </>
  );
}

export function Final({ state }: { state: HostState }) {
  const top = state.leaderboard.slice(0, 3);
  const order = [top[1], top[0], top[2]]; // 2nd, 1st, 3rd
  // Shorter podium when team standings share the screen.
  const heights = state.teams ? [90, 130, 70] : [160, 230, 120];
  const t = useT();
  const h = t.host;
  return (
    <>
      <h1 className={`stage-title ${state.teams ? "smaller" : ""}`}><span aria-hidden="true">🏆 </span>{h.finalTitle}</h1>
      {state.teams && (
        <>
          <h2 className="board-title">{h.teams}</h2>
          <TeamStandings state={state} limit={5} compact />
          <h2 className="board-title">{h.players}</h2>
        </>
      )}
      <div className={`podium ${state.teams ? "tight" : ""}`}>
        {order.map((e, i) =>
          e ? (
            <div key={e.playerId} className="place" style={{ animation: `slide-up-in 0.6s ${[0.4, 0.9, 0][i]}s both` }}>
              <div className="name"><TeamDot state={state} teamId={e.teamId} /><bdi>{e.name}</bdi></div>
              <div>{t.common.pts(e.score)}</div>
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
              <span><TeamDot state={state} teamId={e.teamId} /><bdi>{e.name}</bdi>{e.left && <span className="left-tag">{h.leftLabel}</span>}</span>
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
  const h = useT().host;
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
          aria-pressed={blocked ? undefined : muted}
          onClick={() => {
            const cur = players.current[active.current];
            if (blocked && cur) {
              cur.volume = 1;
              cur.play().then(() => setBlocked(false)).catch(() => {});
            } else setMuted((m) => !m);
          }}
        >
          {blocked ? h.enableSound : <span role="img" aria-label={muted ? h.unmute : h.mute}>{muted ? "🔇" : "🔊"}</span>}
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
  const t = useT();
  const h = t.host;
  const [report, setReport] = useState<{ id?: string; print?: { quizTitle: string; mode: QuizMode; playedAt: string; data: GameReportData } } | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    emit<{ id?: string; print?: any }>("host:report").then((ack) => ack.ok && setReport(ack.data ?? null));
  }, []);
  if (report?.id) return <a className="btn" href={`/reports/${report.id}`} target="_blank" rel="noreferrer">{h.viewReport}</a>;
  if (!report?.print) return null;
  const p = report.print;
  return (
    <>
      <button onClick={() => setOpen(true)}>{h.printReport}</button>
      {open &&
        createPortal(
          <div className="report-print-overlay" role="dialog" aria-modal="true" aria-label={h.gameReport}>
            <div className="row spread no-print">
              <span className="muted">{h.printOnlyNote}</span>
              <div className="row">
                <button className="primary" autoFocus onClick={() => window.print()}>{h.printOrPdf}</button>
                <button onClick={() => setOpen(false)}>{t.common.close}</button>
              </div>
            </div>
            <ReportView quizTitle={p.quizTitle} mode={p.mode} playedAt={p.playedAt} data={p.data} />
          </div>,
          document.body,
        )}
    </>
  );
}
