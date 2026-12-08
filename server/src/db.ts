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
  type EliminationType,
  type MusicSlot,
  mediaKindOf,
  cleanThemeMedia,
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

export function toQuizFull(q: QuizWithContent): QuizFull {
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
    createdAt: q.createdAt.toISOString(),
    updatedAt: q.updatedAt.toISOString(),
    questions: q.questions.map((qu) => ({
      id: qu.id,
      text: qu.text,
      timeLimitSec: qu.timeLimitSec,
      music: qu.music ? cleanMusic(qu.music, QUESTION_MUSIC_SCREENS) : null,
      transition: asTransition(qu.transition),
      theme: (qu.theme as unknown as ThemeOverride) ?? null,
      eliminationAfter:
        qu.eliminationType && (ELIMINATION_TYPES as readonly string[]).includes(qu.eliminationType) && qu.eliminationValue !== null
          ? { type: qu.eliminationType as EliminationType, value: qu.eliminationValue }
          : null,
      mediaId: qu.mediaId,
      mediaKind: qu.media ? mediaKindOf(qu.media.mimeType) : null,
      timerStart: qu.timerStart === "after_media" ? "after_media" : "with_question",
      shuffleAnswers: qu.shuffleAnswers,
      options: qu.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect, mediaId: o.mediaId, pinned: o.pinned })),
    })),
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
