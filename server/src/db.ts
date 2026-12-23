import { PrismaClient, Prisma } from "@prisma/client";
import crypto from "node:crypto";
import {
  DEFAULT_THEME,
  type QuizFull,
  type QuizSummary,
  type Theme,
  type ThemeOverride,
  type Transition,
  TRANSITIONS,
  ELIMINATION_TYPES,
  MUSIC_SCREENS,
  QUESTION_MUSIC_SCREENS,
  SEGMENT_MUSIC_SCREENS,
  ELIMINATION_LIMITS,
  ROYALE_AUTO_LIMITS,
  type EliminationRule,
  type EliminationType,
  type RoyaleAuto,
  type SavedSegment,
  type SavedQuestion,
  type MusicSlot,
  mediaKindOf,
  cleanThemeMedia,
  type SegmentLook,
  type MascotScript,
} from "../../shared/types";

export { cleanThemeMedia };

export const prisma = new PrismaClient();

export const quizInclude = {
  questions: {
    orderBy: { order: "asc" },
    include: {
      options: { orderBy: { order: "asc" } },
      media: { select: { mimeType: true } },
    },
  },
  segments: { orderBy: { order: "asc" } },
} satisfies Prisma.QuizInclude;

export type QuizWithContent = Prisma.QuizGetPayload<{ include: typeof quizInclude }>;

export function newSecret(): string {
  return crypto.randomBytes(18).toString("base64url");
}

/** Constant-time comparison of a provided key against a stored one. */
export function keyMatches(provided: unknown, stored: string): boolean {
  if (typeof provided !== "string" || provided.length === 0) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(stored);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function asTransition(v: string | null | undefined): Transition | null {
  return v && (TRANSITIONS as readonly string[]).includes(v) ? (v as Transition) : null;
}

export function mediaUrl(id: string | null): string | null {
  return id ? `/media/${id}` : null;
}

/**
 * Keeps only well-formed slots for the given screens. With `allowedMedia`, also drops
 * slots pointing at tracks that are not (or no longer) in the quiz's library.
 */
export function cleanMusic<K extends string>(raw: unknown, keys: readonly K[], allowedMedia?: Set<string>): Partial<Record<K, MusicSlot>> {
  const out: Partial<Record<K, MusicSlot>> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of keys) {
    const s = (raw as any)[k];
    if (s && typeof s.mediaId === "string" && (!allowedMedia || allowedMedia.has(s.mediaId))) {
      out[k] = { mediaId: s.mediaId, loop: s.loop !== false };
    }
  }
  return out;
}

export const QUIZ_MUSIC_KEYS = ["default", ...MUSIC_SCREENS] as const;

export function asRule(type: string | null | undefined, value: number | null | undefined): EliminationRule | null {
  if (!type || !(ELIMINATION_TYPES as readonly string[]).includes(type) || typeof value !== "number") return null;
  const lim = ELIMINATION_LIMITS[type as EliminationType];
  return value >= lim.min && value <= lim.max ? { type: type as EliminationType, value } : null;
}

/** Reads the stored automatic-elimination settings, dropping anything malformed. */
export function asRoyaleAuto(raw: unknown): RoyaleAuto | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as any;
  const count = Number(r.count);
  if (!Number.isInteger(count) || count < ROYALE_AUTO_LIMITS.count.min || count > ROYALE_AUTO_LIMITS.count.max) return null;
  const rules = Array.isArray(r.rules) ? r.rules.map((x: any) => asRule(x?.type, x?.value)).filter(Boolean) : [];
  const finalists = Number.isInteger(r.finalists) ? Math.max(ROYALE_AUTO_LIMITS.finalists.min, Math.min(ROYALE_AUTO_LIMITS.finalists.max, r.finalists)) : 5;
  return { count, mode: r.mode === "finalists" ? "finalists" : "rules", rules, finalists };
}

/** Defaults for a new segment. */
export function blankSegment(start: number, count: number, name: string): SavedSegment {
  return {
    id: crypto.randomUUID(), name, description: "", mediaId: null, showIntro: false, start, count,
    theme: null, music: null, transition: null, defaultTimeLimitSec: null,
    pointsMultiplier: 1, streaks: true, speedBonus: true, leaderboard: "every", eliminationAfter: null,
  };
}

/**
 * Quizzes saved before segments put Battle Royale eliminations on questions. Each group of
 * questions (ending at an elimination, plus the questions after the last one) becomes a
 * segment without a title screen, so the game plays exactly as before; the next save stores them.
 */
function legacySegments(questions: QuizWithContent["questions"], out: SavedQuestion[]): SavedSegment[] {
  if (!questions.some((q) => asRule(q.eliminationType, q.eliminationValue))) return [];
  const segments: SavedSegment[] = [];
  let start = 0;
  questions.forEach((q, i) => {
    const rule = asRule(q.eliminationType, q.eliminationValue);
    const last = i === questions.length - 1;
    if (!rule && !last) return;
    const seg = blankSegment(start, i - start + 1, last && !rule ? "Final round" : `Round ${segments.length + 1}`);
    seg.eliminationAfter = rule;
    // The question's elimination music now belongs to the segment.
    const elim = (q.music as any)?.elimination;
    if (elim && typeof elim.mediaId === "string") seg.music = { elimination: { mediaId: elim.mediaId, loop: elim.loop !== false } };
    segments.push(seg);
    start = i + 1;
  });
  return segments;
}

export function toQuizFull(q: QuizWithContent): QuizFull {
  const questions: SavedQuestion[] = q.questions.map((qu) => ({
    id: qu.id,
    text: qu.text,
    timeLimitSec: qu.timeLimitSec,
    music: qu.music && Object.keys(cleanMusic(qu.music, QUESTION_MUSIC_SCREENS)).length ? cleanMusic(qu.music, QUESTION_MUSIC_SCREENS) : null,
    transition: asTransition(qu.transition),
    theme: (qu.theme as unknown as ThemeOverride) ?? null,
    mediaId: qu.mediaId,
    mediaKind: qu.media ? mediaKindOf(qu.media.mimeType) : null,
    timerStart: qu.timerStart === "after_media" ? "after_media" : "with_question",
    shuffleAnswers: qu.shuffleAnswers,
    // Left out when off, so quizzes without it keep their content hash (and their approval).
    ...(qu.selectAll ? { selectAll: true } : {}),
    ...(qu.selectAll && (qu.multiScoring === "wrongCosts" || qu.multiScoring === "anyWrongZero") ? { scoring: qu.multiScoring } : {}),
    ...(qu.singleHintDismissed ? { singleHintDismissed: true } : {}),
    options: qu.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect, mediaId: o.mediaId, pinned: o.pinned,
      // Left out when empty, so quizzes without it keep their content hash (and their approval).
      ...(o.mascot ? { mascot: o.mascot as unknown as MascotScript[] } : {}),
    })),
  }));
  const segments: SavedSegment[] = q.segments.length
    ? q.segments.map((s) => {
        const music = s.music ? cleanMusic(s.music, SEGMENT_MUSIC_SCREENS) : {};
        return {
          id: s.id,
          name: s.name,
          description: s.description,
          ...(s.lookId ? { lookId: s.lookId } : {}),
          mediaId: s.mediaId,
          showIntro: s.showIntro,
          start: s.start,
          count: s.count,
          theme: (s.theme as unknown as ThemeOverride) ?? null,
          music: Object.keys(music).length ? music : null,
          transition: asTransition(s.transition),
          defaultTimeLimitSec: s.defaultTimeLimitSec,
          pointsMultiplier: [1, 2, 3].includes(s.pointsMultiplier) ? s.pointsMultiplier : 1,
          streaks: s.streaks,
          speedBonus: s.speedBonus,
          leaderboard: s.leaderboard === "end" ? "end" : "every",
          eliminationAfter: asRule(s.eliminationType, s.eliminationValue),
        };
      })
    : legacySegments(q.questions, questions);
  return {
    id: q.id,
    title: q.title,
    description: q.description,
    isPublic: q.isPublic,
    mode: q.mode === "battle_royale" ? "battle_royale" : "classic",
    theme: { ...DEFAULT_THEME, ...((q.theme as unknown as Theme) ?? {}) },
    music: cleanMusic(q.music, QUIZ_MUSIC_KEYS),
    transition: asTransition(q.transition) ?? "fade",
    shuffleQuestions: q.shuffleQuestions,
    shuffleSegments: q.shuffleSegments,
    royaleAuto: asRoyaleAuto(q.royaleAuto),
    createdAt: q.createdAt.toISOString(),
    updatedAt: q.updatedAt.toISOString(),
    questions,
    segments,
    // Left out when there are none, so quizzes without looks keep their content hash (and their approval).
    ...(Array.isArray(q.looks) && q.looks.length ? { looks: q.looks as unknown as SegmentLook[] } : {}),
  };
}

export function toSummary(q: {
  id: string;
  title: string;
  description: string;
  isPublic: boolean;
  updatedAt: Date;
  _count: { questions: number };
}): QuizSummary {
  return {
    id: q.id,
    title: q.title,
    description: q.description,
    isPublic: q.isPublic,
    questionCount: q._count.questions,
    updatedAt: q.updatedAt.toISOString(),
  };
}
