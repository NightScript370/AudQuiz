// Types and constants shared by the AudQuiz server and client.

/** Most questions one quiz may hold. */
export const MAX_QUESTIONS = 500;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;
export const MIN_TIME_LIMIT_SEC = 5;
export const MAX_TIME_LIMIT_SEC = 240;

/** Points for a correct answer decay linearly from MAX to MIN over the time limit. */
export const MAX_POINTS = 1000;
export const MIN_POINTS = 500;

export function scoreFor(correct: boolean, elapsedMs: number, limitMs: number): number {
  if (!correct) return 0;
  const t = Math.min(Math.max(elapsedMs / limitMs, 0), 1);
  return Math.round(MAX_POINTS - (MAX_POINTS - MIN_POINTS) * t);
}

/**
 * Answer streaks: from the 2nd correct answer in a row, each correct answer earns a bonus of
 * STREAK_BONUS_STEP per step (+50, +100, …) up to STREAK_BONUS_MAX. A wrong or missing answer resets it.
 */
export const STREAK_BONUS_STEP = 50;
export const STREAK_BONUS_MAX = 250;
export function streakBonus(streak: number): number {
  return streak >= 2 ? Math.min(STREAK_BONUS_STEP * (streak - 1), STREAK_BONUS_MAX) : 0;
}

export const TRANSITIONS = ["none", "fade", "slide-left", "slide-up", "zoom", "flip"] as const;
export type Transition = (typeof TRANSITIONS)[number];

/** Theme = CSS custom properties applied to the host screen (and option colors on phones). */
export interface Theme {
  background: string;
  surface: string;
  text: string;
  accent: string;
  fontFamily: string;
  optionColors: string[]; // up to MAX_OPTIONS colors
  /**
   * Each answer's text color, picked by the author; null or missing = automatic (a shade of the
   * answer color). Always shown at 4.5:1 or better: a color that falls short is moved toward
   * white or black until it reads (see `answerTextColor`).
   */
  optionTextColors?: (string | null)[] | null;
  /** Uploaded font (a media file) used before `fontFamily`; null = just `fontFamily`. */
  fontMediaId?: string | null;
  /** Animated background behind the projector screen; missing/null = plain background color. */
  backdrop?: Backdrop | null;
  /** How the question counter in the top bar looks. */
  progress?: ProgressStyle | null;
  /** How the correct answer is highlighted at the reveal. */
  reveal?: RevealStyle | null;
  /** Darker edges on the projector screen, under everything on it; missing/null = off. */
  vignette?: VignetteKind | null;
  /** A set drawn around the question and its answers; missing = none. */
  frame?: Frame | null;
  /** A floor along the bottom of the question screen; missing = none. */
  floor?: Floor | null;
  /** The shape of the boxes on the projector screen (not the top bar); missing = "rounded". */
  boxes?: BoxStyle | null;
  /** How wrong answers look at the reveal; missing = "dim". */
  wrongMarks?: WrongMarks | null;
  /** Material shading with glass controls, or flat; missing = "flat" (quizzes made before this setting). */
  surfaces?: SurfaceStyle | null;
  /** Quiz-wide only (ignored in question overrides): greeting on the lobby screen. */
  lobby?: LobbyGreeting | null;
  /** Quiz-wide only (ignored in question overrides): pictures that pour down on the final results. */
  celebration?: Celebration | null;
  /** A character on the projector that reacts and speaks; missing/null = none. Segments and questions override it piece by piece (see `mergeMascot`). */
  mascot?: Mascot | null;
}

// ---------- Question screen set, box shape, wrong answers ----------

// "none" (rather than a missing value) lets a segment or question switch the quiz's set off.
export const FRAME_KINDS = ["none", "tv"] as const;
export type FrameKind = (typeof FRAME_KINDS)[number];
export interface Frame { kind: FrameKind; color: string }
export const DEFAULT_FRAME: Frame = { kind: "none", color: "#7a3b16" };

export const FLOOR_KINDS = ["none", "stage"] as const;
export type FloorKind = (typeof FLOOR_KINDS)[number];
export interface Floor { kind: FloorKind; color: string }
export const DEFAULT_FLOOR: Floor = { kind: "none", color: "#c98a45" };

/** "double": square corners with a double border in the theme's text color. */
export const BOX_STYLES = ["rounded", "double"] as const;
export type BoxStyle = (typeof BOX_STYLES)[number];

/** "glass": raised content boxes and glass controls (the site's design language). */
export const SURFACE_STYLES = ["glass", "flat"] as const;
export type SurfaceStyle = (typeof SURFACE_STYLES)[number];

/** "crosses": one X for each player who picked a wrong answer, up to CROSS_LIMIT, then the number. */
export const WRONG_MARKS = ["dim", "crosses"] as const;
export type WrongMarks = (typeof WRONG_MARKS)[number];
export const CROSS_LIMIT = 3;

// ---------- Mascot (projector only) ----------

/**
 * When the mascot can speak. "right", "wrong" and "noAnswer" are the answer reveal; an empty
 * "noAnswer" falls back to "wrong". "teams" is the hidden-teams reveal screen.
 */
export const MASCOT_MOMENTS = ["lobby", "teams", "intro", "question", "right", "wrong", "noAnswer", "leaderboard", "elimination", "final"] as const;
export type MascotMoment = (typeof MASCOT_MOMENTS)[number];
/** Moments a segment / a single question can override. */
export const SEGMENT_MASCOT_MOMENTS = ["intro", "question", "right", "wrong", "noAnswer", "leaderboard", "elimination"] as const satisfies readonly MascotMoment[];
export const QUESTION_MASCOT_MOMENTS = ["question", "right", "wrong", "noAnswer", "leaderboard"] as const satisfies readonly MascotMoment[];

/** How the mascot takes the answer reveal. */
export type MascotReaction = "right" | "wrong" | "noAnswer";

/** How the mascot's picture changes into the next one (pictures only: a 3D model has its own animations). */
export const MASCOT_MOVES = ["hop", "squash", "shake", "spin", "fade", "none"] as const;
export type MascotMove = (typeof MASCOT_MOVES)[number];

/** One picture + textbox, shown before the next one. */
export interface MascotStep {
  /** Picture for this step; null = the 3D model, or else the idle picture. */
  mediaId: string | null;
  /** Name of one of the 3D model's animations (without a picture on this step); missing/null = the idle one. */
  animation?: string | null;
  /** Plays the animation through once, then goes back to idle; missing = it loops. */
  once?: boolean;
  /** How this step's picture comes in; missing/null = the mascot's usual way. */
  move?: MascotMove | null;
  /** On a version's last step: its picture and text stay up until the next screen. */
  stay?: boolean;
  /** Speech bubble; empty = no bubble. */
  text: string;
  /** How long it stays (automatic advance only); null = by the length of the text. */
  seconds: number | null;
}

/** Steps played one after the other. A moment can have several scripts: one is picked at random. */
export type MascotScript = MascotStep[];
export type MascotMoments = Partial<Record<MascotMoment, MascotScript[]>>;

/** "auto": steps move on by themselves; "key": the host presses Space, Enter, Next or clicks the mascot. */
export const MASCOT_ADVANCE = ["auto", "key"] as const;
export type MascotAdvance = (typeof MASCOT_ADVANCE)[number];
/** "end": the late-joiner QR code's corner (above it); "start": the opposite corner. */
export const MASCOT_SIDES = ["end", "start"] as const;
export type MascotSide = (typeof MASCOT_SIDES)[number];

export interface Mascot {
  on: boolean;
  /** Shown while it has nothing to say, and in place of a 3D model that can't be shown. */
  idleMediaId: string | null;
  /** The character as a 3D model (a .glb file); missing/null = pictures only. */
  modelId?: string | null;
  /** The model's animation while idle; missing/null = picked automatically (see `pickAnimation`). */
  idleAnimation?: string | null;
  /** How far the model is turned, in degrees; missing = 0 (facing the audience). */
  turn?: number;
  /** How its pictures change, also back to the idle one; missing = "hop". */
  move?: MascotMove;
  /** Strength of "squash" in percent; missing = 100. */
  squash?: number;
  side: MascotSide;
  /** Height in percent of the screen's height. */
  size: number;
  advance: MascotAdvance;
  /** Group games: the "right" reaction needs at least this percent of the players who could answer to be right. */
  happyPercent: number;
  /** Answers (and the timer) open only after the question's last step. Set per question; missing = false. */
  answersWait?: boolean;
  moments: MascotMoments;
  /** Final results: lines by how the game went (quiz-wide only); missing = only the "final" moment's lines. */
  finale?: MascotFinale;
}

/** Lines for the final results by how the game went, played instead of the "final" moment's (see `finaleScripts`). */
export interface MascotFinale {
  /** First place is shared. */
  tie?: MascotScript[];
  /** First and second place are at most `points` apart. */
  close?: { points: number; scripts: MascotScript[] };
  /** First and second place are at least `points` apart. */
  runaway?: { points: number; scripts: MascotScript[] };
  /** From this percent of right answers; the highest one reached counts. */
  ranges?: { from: number; scripts: MascotScript[] }[];
}

/** How a finished game went. */
export interface GameOutcome {
  /** Everyone in first place: teams in a team game, otherwise players; empty in solo play. */
  winners: { name: string; auto?: TeamAutoName }[];
  /** Points between first and second place; null on a tie, without a second place, in Battle Royale and in solo play. */
  gap: number | null;
  /** Right answers out of everyone who could answer, without voided questions, 0–100; null when no question counted. */
  percent: number | null;
}

/** In a final results text: replaced by the winner's name (all of them on a tie). */
export const WINNER_TOKEN = "{winner}";

/** A segment's or question's changes: only the fields (and moments) it sets. An empty moment = says nothing. */
export type MascotOverride = Partial<Mascot>;

export const MASCOT_LIMITS = {
  size: { min: 10, max: 60 },
  happyPercent: { min: 1, max: 100 },
  seconds: { min: 1, max: 60 },
  turn: { min: -180, max: 180 },
  squash: { min: 10, max: 150 },
  /** Points between first and second place, for a close or runaway win. */
  gap: { min: 1, max: 1_000_000 },
  ranges: 101,
  textLength: 300,
  /** Safety caps on one save, far above what a quiz needs. */
  steps: 50,
  scripts: 30,
} as const;

export const DEFAULT_MASCOT: Mascot = { on: true, idleMediaId: null, side: "end", size: 28, advance: "auto", happyPercent: 50, moments: {} };

/** `override` on top of `base`, moment by moment. Overriding a theme without a mascot starts from a hidden default one. */
export function mergeMascot(base: Mascot | null | undefined, override: MascotOverride | null | undefined): Mascot | null {
  if (!override) return base ?? null;
  const from: Mascot = base ?? { ...DEFAULT_MASCOT, on: false };
  const set = Object.fromEntries(Object.entries(override).filter(([, v]) => v !== undefined)) as MascotOverride;
  return { ...from, ...set, moments: { ...from.moments, ...override.moments } };
}

/** Whether a step does anything: it has text, a picture, an animation of the mascot's model, or a move of its own for the idle picture. */
export function mascotStepActs(mascot: Mascot, step: MascotStep): boolean {
  return !!step.text.trim() || !!step.mediaId || (mascot.modelId ? !!step.animation : !!mascot.idleMediaId && !!step.move && step.move !== "none");
}

/**
 * The animation to play out of a model's `names`: the wanted one, else the idle one (after switching
 * to another model, a step's animation may not exist), else one called "idle…", else the first.
 */
export function pickAnimation(names: string[], wanted: string | null | undefined, idle: string | null | undefined): string | null {
  if (wanted && names.includes(wanted)) return wanted;
  if (idle && names.includes(idle)) return idle;
  return names.find((n) => /idle/i.test(n)) ?? names[0] ?? null;
}

/** What the mascot can play at a moment: empty steps and scripts left out, nothing while it's hidden. */
export function mascotScripts(mascot: Mascot | null | undefined, moment: MascotMoment): MascotScript[] {
  const scripts = playableScripts(mascot, mascot?.moments[moment]);
  return !scripts.length && moment === "noAnswer" ? mascotScripts(mascot, "wrong") : scripts;
}

/** `scripts` without empty steps and versions; none while the mascot is hidden. */
export function playableScripts(mascot: Mascot | null | undefined, scripts: MascotScript[] | null | undefined): MascotScript[] {
  if (!mascot?.on) return [];
  return (scripts ?? []).map((s) => s.filter((st) => mascotStepActs(mascot, st))).filter((s) => s.length);
}

/** The one answer with the most votes; null on a tie for the most, or when nobody answered. */
export function topPick(counts: readonly number[]): number | null {
  const most = Math.max(0, ...counts);
  const at = counts.indexOf(most);
  return most > 0 && counts.lastIndexOf(most) === at ? at : null;
}

function finaleLists(f: MascotFinale | undefined): { moment: FinaleMoment; scripts: MascotScript[] }[] {
  return [
    { moment: "tie", scripts: f?.tie ?? [] },
    { moment: "close", scripts: f?.close?.scripts ?? [] },
    { moment: "runaway", scripts: f?.runaway?.scripts ?? [] },
    ...(f?.ranges ?? []).map((r) => ({ moment: "range" as const, scripts: r.scripts })),
  ];
}
export type FinaleMoment = "tie" | "close" | "runaway" | "range";

/**
 * The lines for how this game went: the first of a tie, a close win, a runaway win and the highest
 * score range reached that has any; null = the "final" moment's own lines.
 */
export function finaleScripts(mascot: Mascot | null | undefined, outcome: GameOutcome | null): MascotScript[] | null {
  const f = mascot?.finale;
  if (!f || !outcome) return null;
  const { winners, gap, percent } = outcome;
  const reached = percent === null ? [] : (f.ranges ?? []).filter((r) => percent >= r.from);
  const range = reached.reduce<(typeof reached)[number] | null>((best, r) => (best && best.from >= r.from ? best : r), null);
  for (const scripts of [
    winners.length > 1 ? f.tie : null,
    gap !== null && f.close && gap <= f.close.points ? f.close.scripts : null,
    gap !== null && f.runaway && gap >= f.runaway.points ? f.runaway.scripts : null,
    range?.scripts,
  ]) {
    const own = playableScripts(mascot, scripts);
    if (own.length) return own;
  }
  return null;
}

/** Answers stay closed until the mascot has finished talking. */
export function mascotHoldsAnswers(mascot: Mascot | null | undefined): boolean {
  return !!mascot?.answersWait && mascotScripts(mascot, "question").length > 0;
}

/** How long a step stays up by itself: its own seconds, or time to type out and read its text. */
export function mascotStepSeconds(step: MascotStep): number {
  if (step.seconds !== null) return step.seconds;
  const n = step.text.trim().length;
  return n ? Math.max(2.5, Math.round((1.5 + n * 0.07) * 10) / 10) : 2;
}

/**
 * Everything a mascot (or an override of one) has been given to say, for reviewing a quiz: one entry
 * per version. Includes a hidden mascot's lines, since a segment or question may show it again.
 */
export function mascotLines(mascot: MascotOverride | null | undefined): { moment: MascotMoment | FinaleMoment; lines: string[] }[] {
  return [...MASCOT_MOMENTS.map((moment) => ({ moment, scripts: mascot?.moments?.[moment] })), ...finaleLists(mascot?.finale)]
    .flatMap(({ moment, scripts }) => scriptLines(scripts).map((lines) => ({ moment, lines })));
}

/** The texts of each version that has any, in playing order. */
export function scriptLines(scripts: MascotScript[] | null | undefined): string[][] {
  return (scripts ?? []).map((script) => script.map((s) => s.text.trim()).filter(Boolean)).filter((lines) => lines.length);
}

/** Every picture a mascot uses, with those of `extra` scripts (to load them ahead). */
export function mascotMediaIds(mascot: Mascot | null | undefined, extra: MascotScript[] = []): string[] {
  if (!mascot?.on) return [];
  const ids = [mascot.idleMediaId, ...[...Object.values(mascot.moments).flatMap((scripts) => scripts ?? []), ...finaleLists(mascot.finale).flatMap((l) => l.scripts), ...extra].flat().map((s) => s.mediaId)];
  return [...new Set(ids.filter((id): id is string => !!id))];
}

/** Clears pictures that are not among `images` from mascot scripts; their texts stay. */
export function cleanScripts(scripts: MascotScript[], images: Set<string>): MascotScript[] {
  return scripts.map((s) => s.map((st) => ({ ...st, mediaId: st.mediaId && images.has(st.mediaId) ? st.mediaId : null })));
}

/** Clears mascot pictures that are not among `images`, and a model not among `models`; its texts stay. */
function cleanMascotMedia(m: MascotOverride, images: Set<string>, models?: Set<string>): MascotOverride {
  const out: MascotOverride = { ...m };
  if (m.idleMediaId !== undefined) out.idleMediaId = m.idleMediaId && images.has(m.idleMediaId) ? m.idleMediaId : null;
  if (m.modelId && models && !models.has(m.modelId)) out.modelId = null;
  if (m.moments) {
    out.moments = Object.fromEntries(Object.entries(m.moments).map(([k, scripts]) => [k, cleanScripts(scripts ?? [], images)]));
  }
  if (m.finale) {
    const { tie, close, runaway, ranges } = m.finale;
    out.finale = {
      ...(tie && { tie: cleanScripts(tie, images) }),
      ...(close && { close: { ...close, scripts: cleanScripts(close.scripts, images) } }),
      ...(runaway && { runaway: { ...runaway, scripts: cleanScripts(runaway.scripts, images) } }),
      ...(ranges && { ranges: ranges.map((r) => ({ ...r, scripts: cleanScripts(r.scripts, images) })) }),
    };
  }
  return out;
}

// ---------- Question counter, reveal highlight, lobby greeting, final celebration ----------

export const PROGRESS_KINDS = ["text", "bar", "candles"] as const;
export type ProgressKind = (typeof PROGRESS_KINDS)[number];

/** "candles": a row of candles (like a menorah) that light up as the game goes on. */
export interface ProgressStyle {
  kind: ProgressKind;
  /** Number of candles ("candles" only). */
  count: number;
  /** A raised helper candle in the middle, lit from the start (like a shamash). */
  helper: boolean;
  /** Flame / filled-bar color. */
  color: string;
  /** Candle and holder color. */
  baseColor: string;
}

export const VIGNETTE_KINDS = ["off", "subtle", "strong"] as const;
export type VignetteKind = (typeof VIGNETTE_KINDS)[number];

export const REVEAL_KINDS = ["outline", "glow", "pulse", "flicker"] as const;
export type RevealKind = (typeof REVEAL_KINDS)[number];

export interface RevealStyle {
  kind: RevealKind;
  color: string;
}

export interface LobbyGreeting {
  /** Shown above the join code; empty = none. */
  message: string;
  /** Picture shown beside the message. */
  mediaId: string | null;
}

export interface Celebration {
  /** Pictures that pour down once when the final results appear (mixed at random). */
  mediaIds: string[];
  /** How many fall in total. */
  count: number;
  size: number;
  /** Seconds over which they are released. */
  durationSec: number;
  /** Fall speed in pixels per second. */
  speed: number;
  /** Percent (0–100) of the pictures that tumble in 3D. Missing = 0. */
  tumble?: number;
}

export const CELEBRATION_LIMITS = {
  count: { min: 5, max: 300 },
  size: { min: 8, max: 200 },
  durationSec: { min: 1, max: 30 },
  speed: { min: 20, max: 800 },
  candles: { min: 2, max: 12 },
  messageLength: 200,
} as const;

export const DEFAULT_PROGRESS: ProgressStyle = { kind: "text", count: 8, helper: true, color: "#fbbf24", baseColor: "#e2e8f0" };
export const DEFAULT_REVEAL: RevealStyle = { kind: "outline", color: "#ffffff" };
export const DEFAULT_CELEBRATION: Celebration = { mediaIds: [], count: 80, size: 48, durationSec: 6, speed: 220, tumble: 30 };

/** How many candles are lit after `questionIndex` (0-based) of `total` questions. */
export function litCandles(count: number, questionIndex: number, total: number): number {
  if (questionIndex < 0 || total <= 0) return 0;
  return Math.min(count, Math.ceil((count * (questionIndex + 1)) / total));
}

// ---------- Background effects (projector only) ----------

export const PATTERN_KINDS = ["stripes", "squares", "diamonds", "dots", "stars", "fivePointStars", "flames", "matrix", "image"] as const;
export type PatternKind = (typeof PATTERN_KINDS)[number];

export const PATTERN_DIRECTIONS = ["up", "down", "left", "right", "up-left", "up-right", "down-left", "down-right"] as const;
export type PatternDirection = (typeof PATTERN_DIRECTIONS)[number];

export const FALL_DIRECTIONS = ["down", "up"] as const;
export type FallDirection = (typeof FALL_DIRECTIONS)[number];

/** A repeating pattern (or uploaded picture) that scrolls across the background. */
export interface PatternLayer {
  kind: PatternKind;
  /** Picture to repeat (kind "image" only). */
  mediaId: string | null;
  /** Tile size in pixels. */
  size: number;
  /** Scroll speed in pixels per second; 0 = still. */
  speed: number;
  direction: PatternDirection;
  /** Shape color (not used by "image"). */
  color: string;
  /** 0–1. */
  opacity: number;
  /** Kind "matrix": what falls instead of 0s and 1s (see `patternTokens`); missing or empty = 0s and 1s. */
  chars?: string;
}

export const MAX_PATTERN_CHARS = 60;
/** The pieces a "matrix" background shows: words when the text has spaces, otherwise single characters. */
export function patternTokens(chars: string | undefined): string[] {
  const text = (chars ?? "").trim();
  const tokens = /\s/.test(text) ? text.split(/\s+/) : Array.from(text);
  return tokens.length ? tokens : ["1", "0"];
}

/** Uploaded pictures falling (or rising) across the screen, like snow. */
export interface FallingLayer {
  /** One or more pictures, mixed at random. */
  mediaIds: string[];
  /** Object size in pixels (each varies a little). */
  size: number;
  /** Fall speed in pixels per second (each varies a little). */
  speed: number;
  direction: FallDirection;
  /** Objects on screen at once. */
  density: number;
  /** 0–1. */
  opacity: number;
  /** Percent (0–100) of the pictures that tumble in 3D like a coin or leaf; the rest rock gently. Missing = 0. */
  tumble?: number;
}

export interface Backdrop {
  pattern: PatternLayer | null;
  falling: FallingLayer | null;
}

export const BACKDROP_LIMITS = {
  patternSize: { min: 8, max: 400 },
  patternSpeed: { min: 0, max: 300 },
  fallSize: { min: 8, max: 200 },
  fallSpeed: { min: 5, max: 400 },
  density: { min: 1, max: 150 },
  maxFallingImages: 6,
} as const;

/**
 * Drops background-effect pictures that are not (or no longer) among the quiz's own images.
 * A pattern left without its picture, or a falling layer left with none, is removed.
 */
export function cleanThemeMedia<T extends ThemeOverride | null | undefined>(theme: T, images: Set<string>, fonts?: Set<string>, models?: Set<string>): T {
  if (!theme) return theme;
  const out: ThemeOverride = { ...theme };
  const b = theme.backdrop;
  if (b) {
    let pattern = b.pattern ?? null;
    if (pattern?.kind === "image" && !(pattern.mediaId && images.has(pattern.mediaId))) pattern = null;
    else if (pattern && pattern.kind !== "image") pattern = { ...pattern, mediaId: null };
    let falling = b.falling ?? null;
    if (falling) {
      const ids = falling.mediaIds.filter((id) => images.has(id));
      falling = ids.length ? { ...falling, mediaIds: ids } : null;
    }
    out.backdrop = { pattern, falling };
  }
  if (theme.lobby) {
    const mediaId = theme.lobby.mediaId && images.has(theme.lobby.mediaId) ? theme.lobby.mediaId : null;
    out.lobby = theme.lobby.message || mediaId ? { ...theme.lobby, mediaId } : null;
  }
  if (theme.celebration) {
    const ids = theme.celebration.mediaIds.filter((id) => images.has(id));
    out.celebration = ids.length ? { ...theme.celebration, mediaIds: ids } : null;
  }
  if (theme.mascot) out.mascot = cleanMascotMedia(theme.mascot, images, models);
  if (theme.fontMediaId !== undefined && fonts) out.fontMediaId = theme.fontMediaId && fonts.has(theme.fontMediaId) ? theme.fontMediaId : null;
  return out as T;
}

export const DEFAULT_PATTERN: PatternLayer = {
  kind: "stripes", mediaId: null, size: 80, speed: 20, direction: "down-right", color: "#ffffff", opacity: 0.08,
};
export const DEFAULT_FALLING: FallingLayer = {
  mediaIds: [], size: 36, speed: 60, direction: "down", density: 30, opacity: 0.8, tumble: 30,
};

export const DEFAULT_THEME: Theme = {
  background: "#1e1b4b",
  surface: "#312e81",
  text: "#ffffff",
  accent: "#facc15",
  fontFamily: "system-ui, sans-serif",
  // All six take light text at 4.5:1 or better (answers share one text polarity).
  optionColors: ["#e11d48", "#2563eb", "#a16207", "#15803d", "#9333ea", "#c2410c"],
};

/**
 * The look of a brand-new quiz: the default theme with a subtle vignette. (Not part of DEFAULT_THEME,
 * which fills in missing fields of saved quizzes: quizzes made before the vignette keep none.)
 */
export const NEW_QUIZ_THEME: Theme = { ...DEFAULT_THEME, surfaces: "glass", vignette: "subtle" };

/** A question-level theme overrides only the fields it sets. */
export type ThemeOverride = Partial<Omit<Theme, "mascot">> & { mascot?: MascotOverride | null };

/** Theme fields that only the quiz-wide theme sets (lobby and final screens). */
export const QUIZ_ONLY_THEME_KEYS: readonly (keyof Theme)[] = ["lobby", "celebration"];

export function mergeTheme(base: Theme, override?: ThemeOverride | null): Theme {
  if (!override) return base;
  const out: Theme = { ...base };
  for (const [k, v] of Object.entries(override)) {
    if (QUIZ_ONLY_THEME_KEYS.includes(k as keyof Theme) || k === "mascot") continue;
    if (v !== undefined && v !== null && v !== "") (out as any)[k] = v;
  }
  // The font is one choice: overriding the family drops the quiz's uploaded font unless the override sets its own.
  if (override.fontFamily && override.fontMediaId === undefined) out.fontMediaId = null;
  // The mascot merges piece by piece: a question can replace one reaction and keep the rest.
  if (override.mascot) out.mascot = mergeMascot(base.mascot, override.mascot);
  return out;
}

// ---------- shared segment looks ----------

/** A named set of theme changes that several segments share: changing it changes all of them. */
export interface SegmentLook {
  id: string;
  name: string;
  /** Without a mascot, lobby greeting or celebration: those stay with the quiz and its segments. */
  theme: ThemeOverride;
}
export const MAX_LOOKS = 50;
export const MAX_LOOK_NAME_LENGTH = 40;

/** A segment's full theme: the quiz's, then its shared look, then the segment's own changes. */
export function segmentTheme(quiz: { theme: Theme; looks?: SegmentLook[] }, segment: { theme: ThemeOverride | null; lookId?: string | null } | null | undefined): Theme {
  const look = segment?.lookId ? quiz.looks?.find((l) => l.id === segment.lookId) : undefined;
  return mergeTheme(mergeTheme(quiz.theme, look?.theme), segment?.theme);
}

// ---------- a person's own presets ----------

/** What a personal preset holds: the look, like the built-in presets, plus the vignette. */
export type PresetTheme = Omit<Theme, "lobby" | "celebration" | "mascot">;
export interface PersonalPreset {
  id: string;
  name: string;
  theme: PresetTheme;
  /** Its own copies of the pictures and font the theme uses. */
  media: MediaInfo[];
}
export const MAX_PRESETS = 50;
export const MAX_PRESET_NAME_LENGTH = 40;
/** One pattern picture, the falling pictures and a font. */
export const MAX_PRESET_FILES = 2 + BACKDROP_LIMITS.maxFallingImages;

export function presetTheme(theme: Theme): PresetTheme {
  const { lobby: _l, celebration: _c, mascot: _m, ...look } = theme;
  return look;
}

/** The files a preset's theme uses, each once. */
export function presetMediaIds(theme: PresetTheme): string[] {
  const { pattern, falling } = theme.backdrop ?? {};
  const ids = [theme.fontMediaId, pattern?.kind === "image" ? pattern.mediaId : null, ...(falling?.mediaIds ?? [])];
  return [...new Set(ids.filter((id): id is string => !!id))];
}

/** Points a preset's theme at copies of its files; files that weren't copied are dropped. */
export function remapPresetMedia(theme: PresetTheme, ids: Map<string, string>): PresetTheme {
  const b = theme.backdrop;
  const falling = b?.falling ? b.falling.mediaIds.flatMap((id) => ids.get(id) ?? []) : [];
  const picture = b?.pattern?.kind === "image" ? ids.get(b.pattern.mediaId ?? "") : null;
  return {
    ...theme,
    fontMediaId: (theme.fontMediaId && ids.get(theme.fontMediaId)) || null,
    backdrop: b ? {
      pattern: !b.pattern || (b.pattern.kind === "image" && !picture) ? null : { ...b.pattern, mediaId: picture ?? null },
      falling: b.falling && falling.length ? { ...b.falling, mediaIds: falling } : null,
    } : null,
  };
}

/** CSS family name under which an uploaded font is registered (see the client's FontLoader). */
export function uploadedFontFamily(mediaId: string): string {
  return `aq-font-${mediaId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/** Relative luminance of a #rrggbb color (WCAG 2.x). */
function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast ratio of two colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text contrast every answer gets (WCAG AA for normal text). */
export const ANSWER_TEXT_CONTRAST = 4.5;

/**
 * Text color for `bg`: `wanted` (default: `bg` itself) moved toward white or black just enough to
 * reach 4.5:1 — so with no `wanted` it's a shade of the background. At worst it ends at white or
 * black, so it always passes; a `wanted` that already passes is returned as is.
 */
/**
 * All answers share one text polarity (light or dark), so the tiles look even: the side most
 * answer colors prefer, and on a tie the side whose hardest answer reads best.
 */
export function answerTextSide(colors: string[]): "light" | "dark" {
  let light = 0;
  let worstLight = Infinity;
  let worstDark = Infinity;
  for (const c of colors) {
    const w = contrastRatio("#ffffff", c);
    const b = contrastRatio("#000000", c);
    if (w >= b) light++;
    worstLight = Math.min(worstLight, w);
    worstDark = Math.min(worstDark, b);
  }
  const dark = colors.length - light;
  if (light !== dark) return light > dark ? "light" : "dark";
  return worstLight >= worstDark ? "light" : "dark";
}

/**
 * Text for a background: the wanted color if it reads at 4.5:1 (and is on the given side), else
 * the smallest step from it toward white or black that does. If even white or black falls short
 * on that side, white or black itself (the editor warns about it).
 */
export function textColorOn(bg: string, wanted?: string | null, side?: "light" | "dark"): string {
  const hex = /^#?([0-9a-f]{6})$/i;
  if (!hex.test(bg.trim())) return "#ffffff";
  const from = wanted && hex.test(wanted.trim()) ? wanted.trim() : bg;
  const n = parseInt(hex.exec(from)![1], 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  // Toward whichever of white or black stands out more on the background.
  const target = side ? (side === "light" ? 255 : 0) : contrastRatio("#ffffff", bg) >= contrastRatio("#000000", bg) ? 255 : 0;
  const onSide = (c: string) => (target === 255 ? luminance(c) > luminance(bg) : luminance(c) < luminance(bg));
  const mix = (t: number) =>
    "#" + rgb.map((v) => Math.round(v + (target - v) * t).toString(16).padStart(2, "0")).join("");
  if (from !== bg && onSide(from) && contrastRatio(from, bg) >= ANSWER_TEXT_CONTRAST) return from.toLowerCase();
  // The smallest step toward white/black that reaches 4.5:1 (contrast grows with the step).
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 16; k++) {
    const mid = (lo + hi) / 2;
    if (contrastRatio(mix(mid), bg) >= ANSWER_TEXT_CONTRAST) hi = mid;
    else lo = mid;
  }
  return mix(hi);
}

/** The text color answer `i` is shown in: the author's pick (kept readable) or automatic. */
export function answerTextColor(theme: Pick<Theme, "optionColors" | "optionTextColors">, i: number): string {
  return textColorOn(theme.optionColors[i] ?? DEFAULT_THEME.optionColors[i], theme.optionTextColors?.[i], answerTextSide(theme.optionColors));
}

export function themeToCssVars(theme: Theme): Record<string, string> {
  const vars: Record<string, string> = {
    "--aq-bg": theme.background,
    "--aq-surface": theme.surface,
    "--aq-text": theme.text,
    "--aq-accent": theme.accent,
    "--aq-font": theme.fontMediaId ? `"${uploadedFontFamily(theme.fontMediaId)}", ${theme.fontFamily}` : theme.fontFamily,
    "--aq-reveal": theme.reveal?.color ?? "#ffffff",
  };
  theme.optionColors.forEach((c, i) => {
    vars[`--aq-option-${i + 1}`] = c;
    vars[`--aq-option-${i + 1}-text`] = answerTextColor(theme, i);
  });
  return vars;
}

// ---------- Quiz content (as edited by creators) ----------

export interface OptionInput {
  id?: string;
  /** May be empty when the answer has a picture. */
  text: string;
  isCorrect: boolean;
  /** Picture for this answer (images only); shown on the projector only. */
  mediaId: string | null;
  /** Keeps its written position when the answers are shuffled (e.g. "All of the above"). */
  pinned: boolean;
  /** What the mascot does when this is the most-picked answer, instead of its right/wrong reaction; missing/null = that reaction. */
  mascot?: MascotScript[] | null;
}

// ---------- Question & answer media ----------

export type MediaKind = "image" | "video" | "audio" | "font" | "model";

/** Upload types accepted for each kind (SVG is excluded: it can carry scripts). */
export const MEDIA_MIME: Record<MediaKind, readonly string[]> = {
  image: ["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"],
  video: ["video/mp4", "video/webm", "video/ogg"],
  audio: ["audio/"], // any audio type (prefix)
  font: ["font/woff2", "font/woff", "font/ttf", "font/otf"],
  model: ["model/gltf-binary"],
};

/** Font and 3D model files by extension (browsers often send no useful type for them). */
export const EXTENSION_MIME: Record<string, string> = { ".glb": "model/gltf-binary", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };

export function mediaKindOf(mime: string): MediaKind | null {
  for (const kind of ["image", "video", "audio", "font", "model"] as const) {
    if (MEDIA_MIME[kind].some((m) => (m.endsWith("/") ? mime.startsWith(m) : mime === m))) return kind;
  }
  return null;
}

/** Kinds whose first upload asks the uploader to confirm they may use such files. */
export const needsRights = (kind: MediaKind | null) => kind === "audio" || kind === "video" || kind === "model";

/** When the answer timer of a question with a video/audio clip starts. */
export const TIMER_STARTS = ["with_question", "after_media"] as const;
export type TimerStart = (typeof TIMER_STARTS)[number];

// ---------- Music ----------

/** One music choice: an uploaded track, looping or played once. */
export interface MusicSlot {
  mediaId: string;
  loop: boolean;
}

/** Screens of a live game that can have their own music ("intro" = a segment's title screen). */
export const MUSIC_SCREENS = ["lobby", "intro", "question", "reveal", "leaderboard", "elimination", "final"] as const;
export type MusicScreen = (typeof MUSIC_SCREENS)[number];

/** Screens a single question can override. */
export const QUESTION_MUSIC_SCREENS = ["question", "reveal", "leaderboard"] as const;
export type QuestionMusicScreen = (typeof QUESTION_MUSIC_SCREENS)[number];

/** Screens a segment can override (elimination: after the segment, in Battle Royale). */
export const SEGMENT_MUSIC_SCREENS = ["intro", "question", "reveal", "leaderboard", "elimination"] as const;
export type SegmentMusicScreen = (typeof SEGMENT_MUSIC_SCREENS)[number];

/** Quiz-wide music: a general default plus one optional slot per screen. */
export type QuizMusic = Partial<Record<"default" | MusicScreen, MusicSlot>>;
export type QuestionMusic = Partial<Record<QuestionMusicScreen, MusicSlot>>;
export type SegmentMusic = Partial<Record<SegmentMusicScreen, MusicSlot>>;

/**
 * Picks the track for a screen: question override → segment override → quiz slot for that
 * screen → quiz default. Returns null for silence (nothing set anywhere).
 */
export function resolveMusic(
  screen: MusicScreen,
  quiz: QuizMusic,
  segment?: SegmentMusic | null,
  question?: QuestionMusic | null,
): MusicSlot | null {
  const fromQuestion = question && (QUESTION_MUSIC_SCREENS as readonly string[]).includes(screen)
    ? question[screen as QuestionMusicScreen]
    : undefined;
  const fromSegment = segment && (SEGMENT_MUSIC_SCREENS as readonly string[]).includes(screen)
    ? segment[screen as SegmentMusicScreen]
    : undefined;
  return fromQuestion ?? fromSegment ?? quiz[screen] ?? quiz.default ?? null;
}

export interface QuestionInput {
  id?: string;
  text: string;
  timeLimitSec: number;
  music: QuestionMusic | null;
  transition: Transition | null; // null = use quiz default
  theme: ThemeOverride | null;
  /** Picture, video or audio clip shown with the question on the projector. */
  mediaId: string | null;
  /** Only matters for a video/audio clip: "after_media" opens answers when the clip ends. */
  timerStart: TimerStart;
  /** Show the answers in a new random order each game; pinned answers keep their place. */
  shuffleAnswers: boolean;
  /**
   * "Select all correct answers": players tick any number of answers (maybe none) and confirm.
   * Left out when off, so quizzes without it keep their content hash (and their approval).
   */
  selectAll?: boolean;
  /** How a select-all question scores; missing = "exact". */
  scoring?: MultiScoring;
  /** Editor only: the creator turned down "switch to single answer?" for this question. */
  singleHintDismissed?: boolean;
  options: OptionInput[];
}

/**
 * Select-all scoring: "exact" = only the exact set of answers; "wrongCosts" = (right − wrong
 * picks) / number of correct answers, never below 0; "anyWrongZero" = the share of the correct
 * answers found, nothing with any wrong pick.
 */
export const MULTI_SCORINGS = ["exact", "wrongCosts", "anyWrongZero"] as const;
export type MultiScoring = (typeof MULTI_SCORINGS)[number];

/**
 * The share of a question's points (0–1) that a select-all submission earns; 1 = fully correct.
 * With no correct answer at all, only submitting nothing is right.
 */
export function selectAllShare(picks: readonly number[], correct: readonly boolean[], scoring: MultiScoring = "exact"): number {
  const total = correct.filter(Boolean).length;
  const found = picks.filter((k) => correct[k]).length;
  const wrong = picks.length - found;
  if (found === total && wrong === 0) return 1;
  if (scoring === "exact" || total === 0 || (scoring === "anyWrongZero" && wrong > 0)) return 0;
  return Math.max(0, found - wrong) / total;
}

export interface QuizInput {
  title: string;
  description: string;
  isPublic: boolean;
  mode: QuizMode;
  theme: Theme;
  music: QuizMusic;
  transition: Transition;
  /** Play the questions in a new random order each game, within their segment (all of them when there are no segments). */
  shuffleQuestions: boolean;
  /** Play the segments in a new random order each game; questions outside segments keep their place. */
  shuffleSegments: boolean;
  /** Battle Royale without segment eliminations: eliminations spread evenly over the game. */
  royaleAuto: RoyaleAuto | null;
  questions: QuestionInput[];
  /** Sorted, non-overlapping ranges of `questions`. */
  segments: SegmentInput[];
  /** Looks that segments share. Left out when there are none, so quizzes without them keep their content hash (and their approval). */
  looks?: SegmentLook[];
}

// ---------- Segments ----------

/** "every": leaderboard after each question; "end": only after the segment's last question. */
export const LEADERBOARD_AFTER = ["every", "end"] as const;
export type LeaderboardAfter = (typeof LEADERBOARD_AFTER)[number];
export const POINTS_MULTIPLIERS = [1, 2, 3] as const;
export const MAX_SEGMENT_NAME_LENGTH = 80;
export const MAX_SEGMENT_DESCRIPTION_LENGTH = 200;

/**
 * A run of consecutive questions (a round): its own title screen, look, music, scoring,
 * leaderboard timing and (Battle Royale) the elimination after it.
 */
export interface SegmentInput {
  id?: string;
  name: string;
  description: string;
  /** Picture on the title screen (images only). */
  mediaId: string | null;
  /** Show a title screen before the segment's first question. */
  showIntro: boolean;
  /** The segment holds questions[start] … questions[start + count - 1]. */
  start: number;
  count: number;
  /** The shared look it uses (QuizInput.looks); missing = the quiz's. `theme` changes it further. */
  lookId?: string;
  theme: ThemeOverride | null;
  music: SegmentMusic | null;
  transition: Transition | null; // null = quiz default
  /** Editor only: time limit for questions added to this segment. */
  defaultTimeLimitSec: number | null;
  /** Points (and streak bonus) multiplied by this. */
  pointsMultiplier: number;
  /** Streak bonuses paid during this segment (streaks keep counting either way). */
  streaks: boolean;
  /** Faster answers score more; off = every correct answer scores full points. */
  speedBonus: boolean;
  leaderboard: LeaderboardAfter;
  /** Battle Royale: elimination after the segment's last question. */
  eliminationAfter: EliminationRule | null;
}

export type SavedSegment = SegmentInput & { id: string };

/** Index of the segment holding question `index`, or -1 for a question outside segments. */
export function segmentIndexAt(segments: readonly { start: number; count: number }[], index: number): number {
  return segments.findIndex((s) => s.count > 0 && index >= s.start && index < s.start + s.count);
}

/** Points for an answer under a segment's scoring rules. */
export function segmentScore(
  correct: boolean,
  elapsedMs: number,
  limitMs: number,
  seg?: { speedBonus: boolean; pointsMultiplier: number } | null,
): number {
  const base = seg && !seg.speedBonus ? (correct ? MAX_POINTS : 0) : scoreFor(correct, elapsedMs, limitMs);
  return base * (seg?.pointsMultiplier ?? 1);
}

// ---------- Battle Royale: automatic eliminations ----------

export const ROYALE_AUTO_MODES = ["rules", "finalists"] as const;
export type RoyaleAutoMode = (typeof ROYALE_AUTO_MODES)[number];
export const ROYALE_AUTO_LIMITS = { count: { min: 1, max: 50 }, finalists: { min: 1, max: 10_000 } };

/**
 * `count` eliminations spread evenly over the game. "rules": each has its own rule (rules.length === count).
 * "finalists": the game cuts players so about `finalists` are left for the last part (at least one each time).
 */
export interface RoyaleAuto {
  count: number;
  mode: RoyaleAutoMode;
  rules: EliminationRule[];
  finalists: number;
}

/**
 * Question indexes after which the automatic eliminations happen: evenly spaced, never after
 * the last question. 12 questions, 3 eliminations → after indexes 2, 5, 8.
 */
export function autoEliminationPoints(total: number, count: number): number[] {
  const out: number[] = [];
  for (let k = 1; k <= count; k++) {
    const at = Math.round((total * k) / (count + 1)) - 1;
    if (at >= 0 && at < total - 1 && !out.includes(at)) out.push(at);
  }
  return out;
}

/**
 * "Aim for N finalists": how many to cut now, with `alive` players and `roundsLeft` eliminations
 * still to come (this one included). Shrinks the field by the same ratio each time; cuts at least
 * one player (while two or more are left) and never everyone.
 */
export function finalistsCut(alive: number, roundsLeft: number, finalists: number): number {
  if (alive < 2) return 0;
  const target = Math.max(1, finalists);
  const keep = alive > target ? Math.round(alive * Math.pow(target / alive, 1 / Math.max(1, roundsLeft))) : alive - 1;
  return Math.min(alive - 1, Math.max(1, alive - keep));
}

// ---------- Battle Royale ----------

export const QUIZ_MODES = ["classic", "battle_royale"] as const;
export type QuizMode = (typeof QUIZ_MODES)[number];

export const ELIMINATION_TYPES = ["percent", "min_points", "bottom_n"] as const;
export type EliminationType = (typeof ELIMINATION_TYPES)[number];

/** Applied after a segment (or at an automatic elimination point). */
export interface EliminationRule {
  type: EliminationType;
  value: number; // percent 1–99, minimum total points, or number of players
}

export const ELIMINATION_LIMITS: Record<EliminationType, { min: number; max: number }> = {
  percent: { min: 1, max: 99 },
  min_points: { min: 1, max: 1_000_000 },
  bottom_n: { min: 1, max: 10_000 },
};

export function describeRule(r: EliminationRule): string {
  switch (r.type) {
    case "percent": return `Bottom ${r.value}% eliminated`;
    case "min_points": return `Under ${r.value} points eliminated`;
    case "bottom_n": return `Bottom ${r.value} player${r.value === 1 ? "" : "s"} eliminated`;
  }
}

/** Ranking key for players: higher score first, then lower total time on correct answers. */
export interface Rankable {
  score: number;
  correctTimeMs: number;
}

export function compareRank(a: Rankable, b: Rankable): number {
  return b.score - a.score || a.correctTimeMs - b.correctTimeMs;
}

/**
 * Returns the players to eliminate under `rule`, given the players still in the game.
 * - Ties at the cutoff are broken by speed; players still exactly tied are all kept.
 * - Never eliminates everyone: the best player (and anyone exactly tied with them) survives.
 */
export function selectEliminated<T extends Rankable>(alive: T[], rule: EliminationRule): T[] {
  const sorted = alive.slice().sort(compareRank);
  let out: T[];
  if (rule.type === "min_points") {
    out = sorted.filter((p) => p.score < rule.value);
  } else {
    const count = rule.type === "percent" ? Math.floor((sorted.length * rule.value) / 100) : rule.value;
    const keep = Math.max(0, sorted.length - count);
    out = sorted.slice(keep);
    // A player exactly tied with the last survivor is kept too.
    if (keep > 0) {
      const last = sorted[keep - 1];
      out = out.filter((p) => compareRank(p, last) !== 0);
    }
  }
  if (out.length >= sorted.length && sorted.length > 0) {
    const best = sorted[0];
    out = out.filter((p) => compareRank(p, best) !== 0);
  }
  return out;
}

export type SavedOption = OptionInput & { id: string };
export type SavedQuestion = Omit<QuestionInput, "options"> & {
  id: string;
  options: SavedOption[];
  /** Kind of the question's media, resolved when loaded. */
  mediaKind: MediaKind | null;
};

export interface QuizFull extends Omit<QuizInput, "questions" | "segments"> {
  id: string;
  createdAt: string;
  updatedAt: string;
  questions: SavedQuestion[];
  segments: SavedSegment[];
}

/** The signed-in account, as the client sees it. */
export interface AccountInfo {
  login: string;
  name: string;
  avatarUrl: string;
  /** Quizzes this account keeps on the server. */
  quizCount: number;
  /** Most quizzes it may keep; null = no cap. */
  quizLimit: number | null;
  /** Bytes of uploaded media across its quizzes. */
  storageUsed: number;
  /** Most bytes it may keep; null = no cap. */
  storageLimit: number | null;
  /** May open the admin page. */
  isAdmin: boolean;
  /** Already confirmed it may use the music, videos and 3D models it uploads. */
  rightsConfirmed: boolean;
}

/** A file an admin removed from a quiz, shown to its owner in the editor. */
export interface MediaRemovalInfo {
  originalName: string;
  reason: string;
  createdAt: string;
}

/** Site settings the client needs (GET /api/config). */
export interface SiteConfig {
  publicUrl: string;
  /** For the legal pages; empty when not set on the server. */
  legal: { name: string; email: string };
  /** Browser error reports (Sentry), when the server has them on. */
  sentry?: { dsn: string; release: string } | null;
}

export interface MeResponse {
  user: AccountInfo | null;
  /** Signing in with GitHub is set up on this server. */
  github: boolean;
  /** Development sign-in without GitHub (DEV_LOGIN=1). */
  devLogin: boolean;
}

/**
 * What the person opening a quiz may do with it:
 * owner = everything; editor = came with the owner's shared edit link (edit and host only);
 * legacy = a quiz made before accounts, opened with its edit link (everything, until it's claimed).
 */
export type QuizRole = "owner" | "editor" | "legacy";

/** Public listing: a quiz marked public is listed only once an admin approves it. */
export type ReviewStatus = "pending" | "approved" | "rejected";

/** What the owner sees about the review of their public quiz. */
export interface QuizReview {
  status: ReviewStatus;
  /** The admin's reason, when rejected. */
  note: string;
}

/** The owner's sharing settings. */
export interface QuizSharing {
  editLinkOn: boolean;
  hostLinkOn: boolean;
  editKey: string;
  hostKey: string;
}

export interface QuizSummary {
  id: string;
  title: string;
  description: string;
  isPublic: boolean;
  /** Only in the owner's own lists: the review of a public quiz. */
  review?: QuizReview;
  questionCount: number;
  updatedAt: string;
}

// ---------- admin page ----------

/** A public quiz in the admin's review list. */
export interface AdminQuizRow {
  id: string;
  title: string;
  description: string;
  status: ReviewStatus;
  note: string;
  owner: string | null;
  questionCount: number;
  updatedAt: string;
  /** Bad words found in its text (see the server's word filter), with where. */
  flags: { where: string; words: string[] }[];
}

/** An account in the admin's list. */
export interface AdminUserRow {
  id: string;
  login: string;
  name: string;
  avatarUrl: string;
  isAdmin: boolean;
  unlimited: boolean;
  /** Personal limits; null = the free default (shown in `defaults`). */
  quizLimit: number | null;
  storageLimitMb: number | null;
  liveGameLimit: number | null;
  quizCount: number;
  storageUsed: number;
  liveGames: number;
  createdAt: string;
  lastLoginAt: string;
}

export interface AdminUsersResponse {
  users: AdminUserRow[];
  defaults: { quizLimit: number; storageLimitMb: number; liveGameLimit: number };
}

export interface MediaInfo {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  url: string;
}

// ---------- Teams (set up by the host during a live game) ----------

/** How many teams: a fixed number of teams, or a number of people per team. */
export const TEAM_SIZING = ["count", "size"] as const;
export type TeamSizingBy = (typeof TEAM_SIZING)[number];
export const TEAM_SIZING_LIMITS: Record<TeamSizingBy, { min: number; max: number }> = {
  count: { min: 2, max: 50 },
  size: { min: 2, max: 100 },
};

/** shuffle = random even split; manual = host places players; choose = players pick on their phone. */
export const TEAM_ASSIGNMENTS = ["shuffle", "manual", "choose"] as const;
export type TeamAssignment = (typeof TEAM_ASSIGNMENTS)[number];

export const TEAM_NAME_STYLES = ["colors", "numbers"] as const;
export type TeamNameStyle = (typeof TEAM_NAME_STYLES)[number];

export interface TeamConfig {
  by: TeamSizingBy;
  value: number;
  assignment: TeamAssignment;
  nameStyle: TeamNameStyle;
  /**
   * Hidden teams: set up in a separate window, kept off the projector and phones until
   * the host presses Start, which shows a team reveal screen first. Not with "choose".
   */
  hidden: boolean;
}

export const TEAM_COLORS: { name: string; hex: string }[] = [
  { name: "Red", hex: "#ef4444" },
  { name: "Blue", hex: "#3b82f6" },
  { name: "Green", hex: "#22c55e" },
  { name: "Yellow", hex: "#eab308" },
  { name: "Purple", hex: "#a855f7" },
  { name: "Orange", hex: "#f97316" },
  { name: "Pink", hex: "#ec4899" },
  { name: "Teal", hex: "#14b8a6" },
  { name: "Lime", hex: "#84cc16" },
  { name: "Brown", hex: "#a16207" },
  { name: "Gray", hex: "#6b7280" },
  { name: "Navy", hex: "#1e40af" },
];

/**
 * A team still named by default ("Red", "Team 3"): each screen shows that name in its own
 * language. null once someone renames the team.
 */
export type TeamAutoName = { style: TeamNameStyle; index: number } | null;

/** Default name (English), color and auto-name for the team at `index` (0-based). */
export function defaultTeam(index: number, style: TeamNameStyle): { name: string; color: string; auto: TeamAutoName } {
  const c = TEAM_COLORS[index % TEAM_COLORS.length];
  const round = Math.floor(index / TEAM_COLORS.length);
  const name = style === "numbers" ? `Team ${index + 1}` : round === 0 ? c.name : `${c.name} ${round + 1}`;
  return { name, color: c.hex, auto: { style, index } };
}

export const MAX_TEAM_NAME_LENGTH = 24;

/** A team's standing: score is the average of all its members' points (eliminated ones included). */
export interface TeamStanding {
  id: string;
  name: string;
  auto: TeamAutoName;
  color: string;
  memberIds: string[];
  score: number;
  rank: number;
  /** Only with "people per team" sizing. */
  capacity: number | null;
}

export interface TeamsState {
  config: TeamConfig;
  /** True while hidden teams are still secret (lobby). The projector must not show them. */
  secret: boolean;
  teams: TeamStanding[];
}

// ---------- Live game ----------

/**
 * "teams" = the hidden-teams reveal screen between the lobby and the first question.
 * "intro" = a segment's title screen before its first question.
 */
export type Phase = "lobby" | "teams" | "intro" | "question" | "reveal" | "leaderboard" | "elimination" | "final";

/** The segment being played (or introduced), for the top-bar pill and the title screen. */
export interface SegmentState {
  name: string;
  description: string;
  mediaUrl: string | null;
  /** 1-based number of the current question within the segment; null on the title screen. */
  position: number | null;
  count: number;
  pointsMultiplier: number;
  speedBonus: boolean;
  leaderboard: LeaderboardAfter;
  /** Quiz theme with the segment's look applied (the title screen uses it). */
  theme: Theme;
}

export interface LeaderboardEntry {
  playerId: string;
  name: string;
  score: number;
  rank: number;
  lastPoints: number;
  eliminated: boolean;
  teamId: string | null;
  /** The player pressed "Leave game"; their points stay on the board. */
  left: boolean;
  /** Correct answers in a row (0 when streaks are off). */
  streak: number;
}

/** Battle Royale info shared with host and players. */
export interface RoyaleState {
  aliveCount: number;
  /** Rule applied after the current question, if it ends a group. */
  nextRule: EliminationRule | null;
  /** Set during the "elimination" phase. */
  lastElimination: { rule: EliminationRule; eliminated: { id: string; name: string }[] } | null;
}

/** What the projector (host) sees. Includes question text and correct answers. */
/** How the CPU players of the editor's demo answer ("mine" = the presenter's own pick). */
export const DEMO_CROWDS = ["mine", "notMine", "right", "wrong", "mostRight", "mostWrong", "random", "tie", "nobody"] as const;
export type DemoCrowd = (typeof DEMO_CROWDS)[number];
/** CPU players in such a demo: 10 with the presenter, so every vote is 10%. */
export const DEMO_CPUS = 9;

export interface HostState {
  code: string;
  phase: Phase;
  quizTitle: string;
  questionIndex: number; // -1 in lobby
  totalQuestions: number;
  question: {
    text: string;
    options: { id: string; text: string; isCorrect: boolean; mediaUrl: string | null; mascot: MascotScript[] | null }[];
    selectAll: boolean;
    timeLimitSec: number;
    media: { url: string; kind: MediaKind } | null;
    /** True while answers are not open yet: the clip plays ("after_media") or the mascot talks. */
    awaitingMedia: boolean;
    /** Answers wait for the mascot's last step (after the clip, if there is one). */
    mascotHolds: boolean;
    theme: Theme;
    transition: Transition;
  } | null;
  quizTheme: Theme;
  /** Track for the current screen, already resolved; null = silence. */
  music: { url: string; loop: boolean } | null;
  endsAt: number | null; // server epoch ms
  serverNow: number;
  players: { id: string; name: string; connected: boolean; teamId: string | null; left: boolean }[];
  answeredCount: number;
  eligibleCount: number;
  answerCounts: number[] | null; // per option, shown at reveal
  /** At the reveal: how the mascot takes it (follows host fixes); null when the question is voided. */
  reaction: MascotReaction | null;
  /** At the reveal: the most-picked answer, when the mascot has lines of its own for it (they play instead of `reaction`). */
  reactionPick: number | null;
  /** On the final screen: how the game went. */
  outcome: GameOutcome | null;
  leaderboard: LeaderboardEntry[];
  royale: RoyaleState | null; // null in classic mode
  teams: TeamsState | null; // null when the host hasn't set up teams
  /** Streak bonuses on; the host sets this in the lobby. */
  streaks: boolean;
  segment: SegmentState | null;
  /** Solo play (the presenter answers on this screen); null in a normal game. */
  solo: {
    score: number;
    /** How each question went, by question number (for the colored question bar); null = not played yet. */
    results: SoloResult[];
    /** At the reveal: what was picked (null = time ran out). */
    pick: SoloPick | null;
    /** On the final screen: every question with the right answers and the pick. */
    review: SoloReviewItem[] | null;
    /** After a segment's last question: that segment's answers and what comes next. */
    segmentResults: {
      name: string;
      /** Question number of the segment's first question (1-based), for numbering the review. */
      firstNumber: number;
      review: SoloReviewItem[];
      next: { kind: "segment"; name: string } | { kind: "question"; number: number } | { kind: "final" };
    } | null;
  } | null;
  /** The editor's demo of one question: it stops at the answer reveal. */
  demo: boolean;
  /**
   * On the answer reveal: the host's fix for this game only (question.options already show
   * the fixed correct answers). original = the quiz's own correct answers.
   */
  fix: { voided: boolean; changed: boolean; original: boolean[] } | null;
  /** No unplayed question is left after the current one: Next leads to the final results. */
  lastQuestion: boolean;
  /** Between questions: the outline the host can jump to (null while a question is open or at the end). */
  jump: {
    questions: { text: string; segment: number | null; played: boolean }[];
    /** eliminated: an elimination already happened in it; replaying the segment undoes it and runs it again. */
    segments: { name: string; start: number; count: number; unplayed: number; eliminated: boolean }[];
  } | null;
}

/** What a jump to a segment plays: its questions not played yet, those already played (again), or all of them. */
export const SEGMENT_PLAYS = ["unplayed", "played", "all"] as const;
export type SegmentPlay = (typeof SEGMENT_PLAYS)[number];

export interface SoloReviewItem {
  text: string;
  selectAll: boolean;
  options: { text: string; isCorrect: boolean; mediaUrl: string | null }[];
  pick: SoloPick | null;
}

/** A played solo question: answered right, wrong (or time ran out), or voided by a host fix. */
export type SoloResult = "right" | "wrong" | "void" | null;

export interface SoloPick {
  /** The answers picked (one, unless the question is select-all; none = "none of these"). */
  picks: number[];
  points: number;
  /** Fully correct. */
  correct: boolean;
}

/** What an attendee's device sees. No question text, no correct answers until reveal. */
export interface PlayerState {
  code: string;
  phase: Phase;
  name: string;
  /** False while the host's screen is disconnected (the room closes if it stays away). */
  hostConnected: boolean;
  questionIndex: number;
  totalQuestions: number;
  optionCount: number;
  /** The current question is "select all correct answers". */
  selectAll: boolean;
  optionColors: string[];
  /** Each answer's text color, already made readable on its answer color. */
  optionTextColors: string[];
  /** The theme's surfaces: the answer buttons get the glass gradient too. */
  surfaces: SurfaceStyle;
  endsAt: number | null;
  serverNow: number;
  canAnswer: boolean; // false if joined mid-question or already answered
  /** Answers are not open yet: the big screen plays the question's clip, or the mascot talks. */
  awaitingMedia: boolean;
  /** What answers wait for is (also) the mascot, not just a clip. */
  mascotHolds: boolean;
  /** The submitted answer (option indexes); [] = "none of these", null = nothing submitted. */
  answered: number[] | null;
  /**
   * The current question's words, for players who turn on "Show questions on my phone" (screen
   * readers, low vision). `correct` (option indexes) only once the answer is revealed. Empty
   * option text = a picture answer.
   */
  text: { question: string; options: string[]; correct: number[] | null } | null;
  /** Set at reveal. points includes streakBonus. */
  result: {
    correct: boolean; voided: boolean; points: number; streak: number; streakBonus: number;
    /** Select-all, partly right and scored: correct answers found, how many there are, wrong picks. */
    partial?: { found: number; total: number; wrong: number };
  } | null;
  /** Streak bonuses are on in this game. */
  streaks: boolean;
  score: number;
  rank: number | null;
  /**
   * Where the player stands, for the phone's between-question screens: players on the
   * board, the nearest player ahead and how far, or (when first) the lead over second place.
   */
  standing: { of: number; ahead: { name: string; gap: number } | null; leadBy: number | null } | null;
  royale: (RoyaleState & { eliminated: boolean; eliminatedNow: boolean }) | null;
  /** The player's team, if teams are on and they have one. */
  team: { id: string; name: string; auto: TeamAutoName; color: string; score: number; rank: number; teamCount: number } | null;
  /** Set when the player must pick a team themselves ("players choose"). */
  teamChoice: { id: string; name: string; auto: TeamAutoName; color: string; members: number; full: boolean }[] | null;
  /** On a segment's title screen: what is coming up. */
  segment: { name: string; description: string; pointsMultiplier: number } | null;
}

export interface Ack<T = {}> {
  ok: boolean;
  /** English text of a refusal; `code` and `params` let each screen show it in its language (shared/messages.ts). */
  error?: string;
  code?: string;
  params?: Record<string, unknown>;
  data?: T;
}

export const ROOM_CODE_LENGTH = 6;
export const MAX_NAME_LENGTH = 24;

// ---------- game reports (saved results) ----------
// Anonymous: no player names. Saved when a finished game was hosted while signed in (kept 90 days).

export const REPORT_RETENTION_DAYS = 90;

export interface ReportQuestion {
  /** Position in the order played (1 = first). */
  number: number;
  text: string;
  /** Segment (round) name, if any. */
  segment: string | null;
  timeLimitSec: number;
  /** A select-all question (players could pick several answers, or none). */
  selectAll?: boolean;
  /** In the order shown in that game; `correct` includes the host's fixes. */
  options: { text: string; correct: boolean; count: number }[];
  /** Players who could answer (in the game, joined before it started, not eliminated). */
  players: number;
  answered: number;
  correct: number;
  /** The host voided it (nobody scored) or accepted other answers. */
  voided: boolean;
  fixed: boolean;
  /** Average time to answer, all answers / right answers only (ms); null when nobody did. */
  avgMs: number | null;
  avgCorrectMs: number | null;
}

export interface ReportElimination {
  /** After the question played at this position. */
  afterQuestion: number;
  rule: EliminationRule;
  eliminated: number;
  remaining: number;
}

export interface GameReportData {
  questions: ReportQuestion[];
  eliminations: ReportElimination[];
  scores: {
    players: number;
    average: number;
    median: number;
    top: number;
    /** How many players finished in each score range [from, to). */
    buckets: { from: number; to: number; count: number }[];
  };
}

/** Share of right answers across the questions that weren't voided; null when nobody could answer. */
export function correctRateOf(data: Pick<GameReportData, "questions">): number | null {
  const qs = data.questions.filter((q) => !q.voided);
  const players = qs.reduce((n, q) => n + q.players, 0);
  return players ? qs.reduce((n, q) => n + q.correct, 0) / players : null;
}

/** A saved game in a list. */
export interface ReportSummary {
  id: string;
  quizId: string | null;
  quizTitle: string;
  mode: QuizMode;
  playedAt: string;
  playerCount: number;
  questionCount: number;
  /** You hosted it (otherwise someone else hosted your quiz). */
  hostedByYou: boolean;
  /** Share of right answers across its questions (voided ones left out), 0–1; null when none. */
  correctRate: number | null;
}

export interface GameReport extends ReportSummary {
  data: GameReportData;
  /** When it is deleted automatically. */
  expiresAt: string;
}

/** A quiz's reports, and its hardest questions across them. */
export interface QuizReports {
  reports: ReportSummary[];
  /** Lowest share of right answers first; `players` = everyone who could answer it, across games. */
  hardest: { text: string; games: number; players: number; correct: number }[];
}

/** The admin Status panel (GET /api/admin/status). */
export interface AdminStatus {
  release: string;
  uptimeSec: number;
  node: string;
  memory: { rssMb: number; heapMb: number; systemFreeMb: number; systemTotalMb: number };
  /** process: share of one core since the last look; load1: the machine's 1-minute load average. */
  cpu: { process: number; load1: number; cores: number };
  database: { ok: boolean; ms: number | null };
  redis: { on: boolean; ok: boolean; ms: number | null; lastSaveAt: string | null };
  sentry: boolean;
  games: {
    code: string;
    quizTitle: string;
    phase: Phase;
    solo: boolean;
    players: number;
    connected: number;
    hostConnected: boolean;
    signedIn: boolean;
    startedAt: string | null;
  }[];
  players: number;
  errors: { at: string; event: string; message: string }[];
}
