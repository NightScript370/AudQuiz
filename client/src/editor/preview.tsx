import { useLayoutEffect, useRef, useState } from "react";
import Backdrop from "../components/Backdrop";
import { ProgressCounter, useUploadedFont } from "../components/ThemeExtras";
import { CornerQr, JoinPill } from "../pages/HostGame";
import { PlayerGame } from "../pages/Play";
import { themeStyle } from "../lib";
import type { HostState, PlayerState, QuizInput, Theme } from "../../../shared/types";

/** The editor draws the projector at this size, then scales it to fit its panel. */
export const STAGE_W = 1280;
export const STAGE_H = 720;
export const SAMPLE_CODE = "ABC123";
const SAMPLE_NAMES = ["Ada", "Ben", "Chen", "Dina", "Eli", "Farah", "Gil", "Hana"];
const SAMPLE_SCORES = [4820, 4310, 3975, 3400, 2950, 2210, 1800, 950];

export function sampleJoin(): { joinUrl: string; qrUrl: string } {
  return { joinUrl: `${location.host}/play`, qrUrl: `${location.origin}/play?code=${SAMPLE_CODE}` };
}

/**
 * A scaled-down projector screen. `bar` is the top bar, `corner` adds the late-joiner QR,
 * `bodyClass` is added to the stage body (e.g. a transition class).
 */
export function StageFrame({ theme, quizTitle, progress, royale, corner = false, bodyKey, bodyClass = "", children }: {
  theme: Theme;
  quizTitle: string;
  /** Shows the question counter. */
  progress?: { index: number; total: number };
  royale?: boolean;
  corner?: boolean;
  bodyKey?: string;
  bodyClass?: string;
  children: React.ReactNode;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useUploadedFont(theme.fontMediaId);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / STAGE_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { joinUrl, qrUrl } = sampleJoin();
  return (
    <div ref={frame} className="editor-frame">
      <div
        className={`stage reveal-${theme.reveal?.kind ?? "outline"}`}
        style={{ ...themeStyle(theme), width: STAGE_W, height: STAGE_H, zoom: scale }}
      >
        <Backdrop backdrop={theme.backdrop} />
        <div className="stage-bar">
          <span className="pill">{quizTitle || "Untitled quiz"}</span>
          {progress && <ProgressCounter style={theme.progress} index={progress.index} total={progress.total} />}
          {royale && <span className="pill">⚔ Battle Royale · 6 left</span>}
          <div className="spacer" />
          <JoinPill joinUrl={joinUrl} code={SAMPLE_CODE} />
        </div>
        <div key={bodyKey} className={`stage-body ${corner ? "has-corner" : ""} ${bodyClass}`}>{children}</div>
        {corner && <CornerQr url={qrUrl} code={SAMPLE_CODE} />}
      </div>
    </div>
  );
}

/** A made-up room for previewing the lobby and final screens. */
export function sampleHostState(quiz: QuizInput, phase: "lobby" | "final"): HostState {
  const players = SAMPLE_NAMES.map((name, i) => ({ id: `p${i}`, name, connected: true, teamId: null, left: false }));
  return {
    code: SAMPLE_CODE,
    phase,
    quizTitle: quiz.title,
    questionIndex: phase === "final" ? quiz.questions.length - 1 : -1,
    totalQuestions: quiz.questions.length,
    question: null,
    quizTheme: quiz.theme,
    music: null,
    endsAt: null,
    serverNow: Date.now(),
    players,
    answeredCount: 0,
    eligibleCount: 0,
    answerCounts: null,
    leaderboard: players.map((p, i) => ({
      playerId: p.id, name: p.name, score: SAMPLE_SCORES[i], rank: i + 1, lastPoints: 0,
      eliminated: false, teamId: null, left: false, streak: 0,
    })),
    royale: quiz.mode === "battle_royale" ? { aliveCount: 6, nextRule: null, lastElimination: null } : null,
    teams: null,
    streaks: true,
  };
}

/** A made-up player for the phone preview. */
export function samplePlayerState(phase: PlayerState["phase"], opts: { questionIndex: number; total: number; optionColors: string[]; optionCount: number }): PlayerState {
  return {
    code: SAMPLE_CODE,
    phase,
    name: "Ada",
    hostConnected: true,
    questionIndex: opts.questionIndex,
    totalQuestions: opts.total,
    optionCount: opts.optionCount,
    optionColors: opts.optionColors,
    endsAt: null,
    serverNow: Date.now(),
    canAnswer: phase === "question",
    awaitingMedia: false,
    answeredOption: null,
    result: null,
    streaks: true,
    score: phase === "lobby" ? 0 : SAMPLE_SCORES[0],
    rank: phase === "lobby" ? null : 1,
    standing: phase === "lobby" ? null : { of: SAMPLE_NAMES.length, ahead: null, leadBy: SAMPLE_SCORES[0] - SAMPLE_SCORES[1] },
    royale: null,
    team: null,
    teamChoice: null,
  };
}

/** A phone-shaped frame showing what players see. */
export function PhoneFrame({ state }: { state: PlayerState }) {
  return (
    <div className="phone-frame" aria-label="Phone preview">
      <PlayerGame key={`${state.phase}-${state.questionIndex}`} state={state} preview onLeave={() => {}} />
    </div>
  );
}
