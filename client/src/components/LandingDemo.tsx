// The landing page's demo: the real projector and phone screens playing a made-up game on a loop
// (lobby → question → answer reveal → leaderboard). Drawn by the same components as a real game,
// so it always matches the app. Still (on the question) for people who ask for reduced motion.
import { useEffect, useState } from "react";
import QuestionStage from "./QuestionStage";
import { StageFrame, PhoneFrame, sampleHostState, samplePlayerState, sampleJoin } from "../editor/preview";
import { Lobby, Leaderboard } from "../pages/HostGame";
import { DEFAULT_THEME, type QuizInput, type PlayerState } from "../../../shared/types";

const QUESTION = "Which planet has the most known moons?";
const OPTIONS = [
  { text: "Saturn", isCorrect: true },
  { text: "Jupiter", isCorrect: false },
  { text: "Uranus", isCorrect: false },
  { text: "Neptune", isCorrect: false },
];
const COUNTS = [5, 2, 1, 0];
const TIME = 20;

const QUIZ: QuizInput = {
  title: "Space trivia",
  description: "",
  isPublic: false,
  mode: "classic",
  theme: DEFAULT_THEME,
  music: {},
  transition: "fade",
  shuffleQuestions: false,
  shuffleSegments: false,
  royaleAuto: null,
  segments: [],
  questions: Array.from({ length: 10 }, () => ({
    text: QUESTION, timeLimitSec: TIME, music: null, transition: null, theme: null, mediaId: null,
    timerStart: "with_question", shuffleAnswers: false, options: OPTIONS.map((o) => ({ ...o, mediaId: null, pinned: false })),
  })) as QuizInput["questions"],
};

/** Each step of the loop and how long it shows. */
const STEPS: { phase: "lobby" | "question" | "reveal" | "leaderboard"; ms: number }[] = [
  { phase: "lobby", ms: 3500 },
  { phase: "question", ms: 6000 },
  { phase: "reveal", ms: 4000 },
  { phase: "leaderboard", ms: 4000 },
];

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export default function LandingDemo() {
  const still = reducedMotion();
  const [step, setStep] = useState(still ? 1 : 0);
  const [startedAt, setStartedAt] = useState(Date.now());
  const [now, setNow] = useState(Date.now());
  const phase = STEPS[step].phase;

  useEffect(() => {
    if (still) return;
    const t = setTimeout(() => {
      setStep((s) => (s + 1) % STEPS.length);
      setStartedAt(Date.now());
    }, STEPS[step].ms);
    return () => clearTimeout(t);
  }, [step, still]);

  // The countdown and the phone's tap during the question.
  useEffect(() => {
    if (phase !== "question" || still) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [phase, still]);
  const elapsed = still ? 0 : Math.max(0, now - startedAt);
  const secondsLeft = Math.max(0, TIME - Math.floor(elapsed / 1000));
  const tapped = phase === "question" && elapsed > 2500;

  const host = sampleHostState(QUIZ, "lobby");
  const { joinUrl, qrUrl } = sampleJoin();
  const board = {
    ...host,
    phase: "leaderboard" as const,
    leaderboard: host.leaderboard.map((e, i) => ({ ...e, lastPoints: [940, 0, 880, 910, 0, 0, 760, 0][i] ?? 0, streak: i === 0 ? 3 : 0 })),
  };

  const playerPhase: PlayerState["phase"] = phase;
  const player: PlayerState = {
    ...samplePlayerState(playerPhase, { questionIndex: phase === "lobby" ? -1 : 3, total: 10, optionColors: DEFAULT_THEME.optionColors, optionCount: OPTIONS.length }),
    endsAt: phase === "question" ? startedAt + TIME * 1000 : null,
    serverNow: startedAt,
    canAnswer: phase === "question" && !tapped,
    answeredOption: tapped || phase === "reveal" || phase === "leaderboard" ? 0 : null,
    result: phase === "reveal" || phase === "leaderboard" ? { correct: true, voided: false, points: 940, streak: 3, streakBonus: 100 } : null,
  };

  return (
    <div className="landing-demo" aria-label="A game in progress: the big screen and a player's phone" role="img">
      <div className="landing-projector" aria-hidden="true">
        <StageFrame theme={DEFAULT_THEME} quizTitle={QUIZ.title} progress={phase === "question" || phase === "reveal" ? { index: 3, total: 10 } : undefined} corner={phase !== "lobby"} exact>
          {phase === "lobby" && <Lobby state={host} joinUrl={joinUrl} qrUrl={qrUrl} />}
          {(phase === "question" || phase === "reveal") && (
            <QuestionStage
              text={QUESTION}
              options={OPTIONS}
              secondsLeft={phase === "question" ? secondsLeft : null}
              totalSeconds={TIME}
              reveal={phase === "reveal" ? { counts: COUNTS } : null}
              sideInfo={phase === "question" ? <div className="side-pill"><strong>{tapped ? 6 : 3} / 8</strong> answered</div> : null}
            />
          )}
          {phase === "leaderboard" && <Leaderboard state={board} />}
        </StageFrame>
      </div>
      <div className="landing-phone" aria-hidden="true" inert>
        <PhoneFrame state={player} />
      </div>
    </div>
  );
}
