import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Backdrop from "../components/Backdrop";
import { ProgressCounter, useUploadedFont } from "../components/ThemeExtras";
import { CornerQr, JoinPill, SegmentPill } from "../pages/HostGame";
import { PlayerGame } from "../pages/Play";
import { themeStyle } from "../lib";
import { useFocusTrap } from "../components/Modal";
import { useT } from "../i18n";
import { answerTextColor, type HostState, type MascotScript, type PlayerState, type QuizInput, type Theme } from "../../../shared/types";
import Vignette from "../components/Vignette";
import { StageFloor, StageSet, themeClasses } from "../components/StageSet";
import { MascotView, mascotRoom, useMascotPlayer } from "../components/Mascot";

/** The editor draws the projector at this size, then scales it to fit its panel. */
export const STAGE_W = 1280;
export const STAGE_H = 720;
export const SAMPLE_CODE = "ABC123";
const SAMPLE_NAMES = ["Ada", "Ben", "Chen", "Dina", "Eli", "Farah", "Gil", "Hana"];
/** Winners' names for trying out the mascot's final lines. */
export const SAMPLE_WINNERS = SAMPLE_NAMES.slice(0, 2);
const SAMPLE_SCORES = [4820, 4310, 3975, 3400, 2950, 2210, 1800, 950];

export function sampleJoin(): { joinUrl: string; qrUrl: string } {
  return { joinUrl: `${location.host}/play`, qrUrl: `${location.origin}/play?code=${SAMPLE_CODE}` };
}

/** Phone-sized window: the editor reflows the stage and moves settings into a sheet. */
export const NARROW_QUERY = "(max-width: 700px)";
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const mq = matchMedia(NARROW_QUERY);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

/** Mascot steps being tried out on the stage; `n` goes up each time Play is pressed. */
export interface MascotPlay {
  n: number;
  steps: MascotScript;
}

/**
 * A scaled-down projector screen. On a phone-sized window (unless `exact`) the stage is
 * drawn at the window's own width instead, like the host screen on a small window, so
 * its text and buttons stay readable and tappable. `bar` is the top bar, `corner` adds the late-joiner QR,
 * `bodyClass` is added to the stage body (e.g. a transition class).
 */
export function StageFrame({ theme, quizTitle, progress, segment, royale, corner = false, bodyKey, bodyClass = "", onSet = false, exact = false, play, children }: {
  theme: Theme;
  quizTitle: string;
  /** Shows the question counter. */
  progress?: { index: number; total: number };
  /** Shows the segment pill ("Geography · 2 of 5"). */
  segment?: { name: string; position: number | null; count: number; pointsMultiplier: number };
  royale?: boolean;
  corner?: boolean;
  bodyKey?: string;
  bodyClass?: string;
  /** A question screen: shows the theme's frame and floor. */
  onSet?: boolean;
  /** Always the true 16:9 projector look (the phone's "Projector view"). */
  exact?: boolean;
  /** Steps the mascot plays (it stands idle without them). */
  play?: MascotPlay | null;
  children: React.ReactNode;
}) {
  const t = useT();
  const mascot = useMascotPlayer(theme.mascot, play?.steps ?? NO_STEPS, `play-${play?.n ?? 0}`);
  const room = mascotRoom(mascot);
  const fluid = useNarrow() && !exact;
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useUploadedFont(theme.fontMediaId);
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el || fluid) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / STAGE_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, [fluid]);
  const { joinUrl, qrUrl } = sampleJoin();
  return (
    <div ref={frame} className={`editor-frame ${fluid ? "fluid" : ""}`}>
      <div
        className={`stage ${themeClasses(theme)} ${fluid ? "fluid" : ""}`}
        style={fluid ? themeStyle(theme) : { ...themeStyle(theme), width: STAGE_W, height: STAGE_H, zoom: scale }}
      >
        <Backdrop backdrop={theme.backdrop} />
        <Vignette theme={theme} />
        {onSet && <StageFloor floor={theme.floor} />}
        <div className="stage-bar">
          <span className="pill" dir="auto">{quizTitle || t.editor.untitled}</span>
          {progress && <ProgressCounter style={theme.progress} index={progress.index} total={progress.total} />}
          {segment && <SegmentPill segment={segment} />}
          {royale && <span className="pill">⚔ {t.host.battleRoyale} · {t.host.left(6)}</span>}
          <div className="spacer" />
          <JoinPill joinUrl={joinUrl} code={SAMPLE_CODE} />
        </div>
        <StageSet theme={theme} on={onSet}>
          <div key={bodyKey} className={`stage-body ${corner && !fluid ? "has-corner" : ""} ${room.className} ${bodyClass}`} style={room.style}>{children}</div>
        </StageSet>
        {corner && !fluid && <CornerQr url={qrUrl} code={SAMPLE_CODE} />}
        <MascotView player={mascot} qr={corner && !fluid} />
      </div>
    </div>
  );
}

const NO_STEPS: MascotScript = [];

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
    reaction: null,
    reactionPick: null,
    outcome: null,
    leaderboard: players.map((p, i) => ({
      playerId: p.id, name: p.name, score: SAMPLE_SCORES[i], rank: i + 1, lastPoints: 0,
      eliminated: false, teamId: null, left: false, streak: 0,
    })),
    royale: quiz.mode === "battle_royale" ? { aliveCount: 6, nextRule: null, lastElimination: null } : null,
    teams: null,
    streaks: true,
    segment: null,
    solo: null,
    demo: false,
    fix: null,
    lastQuestion: false,
    jump: null,
  };
}

/** A made-up player for the phone preview. */
export function samplePlayerState(phase: PlayerState["phase"], opts: { questionIndex: number; total: number; optionColors: string[]; optionTextColors?: (string | null)[] | null; surfaces?: Theme["surfaces"]; optionCount: number; selectAll?: boolean }): PlayerState {
  return {
    code: SAMPLE_CODE,
    phase,
    name: "Ada",
    hostConnected: true,
    questionIndex: opts.questionIndex,
    totalQuestions: opts.total,
    optionCount: opts.optionCount,
    selectAll: !!opts.selectAll,
    optionColors: opts.optionColors,
    optionTextColors: opts.optionColors.map((_, i) => answerTextColor(opts, i)),
    surfaces: opts.surfaces ?? "flat",
    endsAt: null,
    serverNow: Date.now(),
    canAnswer: phase === "question",
    awaitingMedia: false,
    mascotHolds: false,
    answered: null,
    text: null,
    result: null,
    segment: null,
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
    <div className="phone-frame" role="region" aria-label={useT().editor.phonePreview}>
      <PlayerGame key={`${state.phase}-${state.questionIndex}`} state={state} preview onLeave={() => {}} />
    </div>
  );
}

/** Phones: the exact 16:9 projector look, full width, over the editor (read-only). */
export function ProjectorPeek({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  useFocusTrap(box, onClose);
  return createPortal(
    <div className="peek" onClick={onClose}>
      <div ref={box} className="peek-body" role="dialog" aria-modal="true" aria-label={t.editor.projectorView} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
        {children}
        <p className="muted hint">{t.editor.peekHint}</p>
        <button className="primary" onClick={onClose}>{t.common.close}</button>
      </div>
    </div>,
    document.body,
  );
}

/**
 * The settings panel: a column on the right, or on a phone a sheet that slides up from
 * the bottom behind a "⚙ Settings" button.
 */
export function Inspector({ label, buttonLabel, children }: { label: string; buttonLabel?: string; children: React.ReactNode }) {
  const t = useT();
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  if (!narrow) return <aside className="inspector" aria-label={label}>{children}</aside>;
  return (
    <>
      <button className="sheet-fab primary" aria-expanded={open} onClick={() => setOpen(true)}>{buttonLabel ?? t.editor.settingsButton}</button>
      {open &&
        createPortal(
          <div className="sheet-backdrop" onClick={() => setOpen(false)}>
            <Sheet label={label} onClose={() => setOpen(false)}>{children}</Sheet>
          </div>,
          document.body,
        )}
    </>
  );
}

function Sheet({ label, onClose, children }: { label: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  const box = useRef<HTMLElement>(null);
  useFocusTrap(box, onClose);
  return (
    <aside ref={box} className="inspector sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(e) => e.stopPropagation()}>
      <div className="sheet-handle">
        <span aria-hidden />
        <button onClick={onClose}>{t.common.done}</button>
      </div>
      {children}
    </aside>
  );
}
