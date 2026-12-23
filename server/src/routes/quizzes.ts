import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import multer from "multer";
import { Prisma } from "@prisma/client";
import { prisma, quizInclude, toQuizFull, toSummary, newSecret, keyMatches, mediaUrl, cleanMusic, cleanThemeMedia, QUIZ_MUSIC_KEYS } from "../db";
import { config } from "../config";
import { currentUser, hasRoomFor, quizLimitOf, storageLimitOf, storageUsedBy } from "../auth";
import { msg, type ServerMessage } from "../../../shared/messages";
import { limit, quizSaveLimiter, uploadLimiter } from "../limits";
import { afterSave, reviewOf } from "../review";
import { uploadMime, uploader } from "../uploads";
import type { User, Quiz, MediaFile } from "@prisma/client";
import {
  DEFAULT_THEME,
  MAX_OPTIONS,
  MAX_QUESTIONS,
  cleanScripts,
  type MascotScript,
  MASCOT_ADVANCE,
  MASCOT_LIMITS,
  MASCOT_MOMENTS,
  MASCOT_MOVES,
  MASCOT_SIDES,
  MIN_OPTIONS,
  MAX_TIME_LIMIT_SEC,
  MIN_TIME_LIMIT_SEC,
  TRANSITIONS,
  QUIZ_MODES,
  ELIMINATION_TYPES,
  ELIMINATION_LIMITS,
  QUESTION_MUSIC_SCREENS,
  SEGMENT_MUSIC_SCREENS,
  LEADERBOARD_AFTER,
  POINTS_MULTIPLIERS,
  ROYALE_AUTO_MODES,
  ROYALE_AUTO_LIMITS,
  MAX_SEGMENT_NAME_LENGTH,
  MAX_SEGMENT_DESCRIPTION_LENGTH,
  TIMER_STARTS,
  PATTERN_KINDS,
  PATTERN_DIRECTIONS,
  FALL_DIRECTIONS,
  BACKDROP_LIMITS as BL,
  CELEBRATION_LIMITS as CL,
  PROGRESS_KINDS,
  REVEAL_KINDS,
  VIGNETTE_KINDS, FRAME_KINDS, FLOOR_KINDS, BOX_STYLES, SURFACE_STYLES, WRONG_MARKS,
  NEW_QUIZ_THEME,
  MAX_LOOKS,
  MAX_LOOK_NAME_LENGTH,
  MAX_PATTERN_CHARS,
  type SegmentLook,
  needsRights,
  mediaKindOf,
  QUIZ_ONLY_THEME_KEYS,
  type MediaInfo,
  type MediaKind,
  type QuizFull,
  MULTI_SCORINGS,
  type QuizRole,
  type QuizSharing,
  type SavedQuestion,
  type SavedSegment,
} from "../../../shared/types";

export const quizzesRouter = Router();

// ---------- validation ----------

const color = z.string().max(64);
const opacity = z.number().min(0).max(1);
const patternSchema = z.object({
  kind: z.enum(PATTERN_KINDS),
  mediaId: z.string().max(64).nullable(),
  size: z.number().min(BL.patternSize.min).max(BL.patternSize.max),
  speed: z.number().min(BL.patternSpeed.min).max(BL.patternSpeed.max),
  direction: z.enum(PATTERN_DIRECTIONS),
  color,
  opacity,
  chars: z.string().max(MAX_PATTERN_CHARS).optional(),
});
const fallingSchema = z.object({
  mediaIds: z.array(z.string().max(64)).max(BL.maxFallingImages),
  size: z.number().min(BL.fallSize.min).max(BL.fallSize.max),
  speed: z.number().min(BL.fallSpeed.min).max(BL.fallSpeed.max),
  direction: z.enum(FALL_DIRECTIONS),
  density: z.number().int().min(BL.density.min).max(BL.density.max),
  opacity,
  tumble: z.number().int().min(0).max(100).optional(),
});
const backdropSchema = z.object({ pattern: patternSchema.nullable(), falling: fallingSchema.nullable() });
const progressSchema = z.object({
  kind: z.enum(PROGRESS_KINDS),
  count: z.number().int().min(CL.candles.min).max(CL.candles.max),
  helper: z.boolean(),
  color,
  baseColor: color,
});
const revealSchema = z.object({ kind: z.enum(REVEAL_KINDS), color });
const lobbySchema = z.object({ message: z.string().max(CL.messageLength), mediaId: z.string().max(64).nullable() });
const celebrationSchema = z.object({
  mediaIds: z.array(z.string().max(64)).max(BL.maxFallingImages),
  count: z.number().int().min(CL.count.min).max(CL.count.max),
  size: z.number().min(CL.size.min).max(CL.size.max),
  durationSec: z.number().min(CL.durationSec.min).max(CL.durationSec.max),
  speed: z.number().min(CL.speed.min).max(CL.speed.max),
  tumble: z.number().int().min(0).max(100).optional(),
});
const ML = MASCOT_LIMITS;
const mascotStepSchema = z.object({
  mediaId: z.string().max(64).nullable(),
  animation: z.string().max(200).nullable().optional(),
  once: z.boolean().optional(),
  move: z.enum(MASCOT_MOVES).nullable().optional(),
  stay: z.boolean().optional(),
  text: z.string().max(ML.textLength),
  seconds: z.number().min(ML.seconds.min).max(ML.seconds.max).nullable(),
});
const mascotScriptsSchema = z.array(z.array(mascotStepSchema).max(ML.steps)).max(ML.scripts);
const mascotGapSchema = z.object({ points: z.number().int().min(ML.gap.min).max(ML.gap.max), scripts: mascotScriptsSchema });
const mascotSchema = z.object({
  on: z.boolean(),
  idleMediaId: z.string().max(64).nullable(),
  modelId: z.string().max(64).nullable().optional(),
  idleAnimation: z.string().max(200).nullable().optional(),
  turn: z.number().min(ML.turn.min).max(ML.turn.max).optional(),
  move: z.enum(MASCOT_MOVES).optional(),
  squash: z.number().min(ML.squash.min).max(ML.squash.max).optional(),
  side: z.enum(MASCOT_SIDES),
  size: z.number().min(ML.size.min).max(ML.size.max),
  advance: z.enum(MASCOT_ADVANCE),
  happyPercent: z.number().int().min(ML.happyPercent.min).max(ML.happyPercent.max),
  answersWait: z.boolean().optional(),
  moments: z.partialRecord(z.enum(MASCOT_MOMENTS), mascotScriptsSchema),
  finale: z.object({
    tie: mascotScriptsSchema,
    close: mascotGapSchema,
    runaway: mascotGapSchema,
    ranges: z.array(z.object({ from: z.number().min(0).max(100), scripts: mascotScriptsSchema })).max(ML.ranges),
  }).partial().optional(),
});
const themeSchema = z.object({
  background: color,
  surface: color,
  text: color,
  accent: color,
  fontFamily: z.string().max(200),
  optionColors: z.array(color).max(MAX_OPTIONS),
  optionTextColors: z.array(color.nullable()).max(MAX_OPTIONS).nullable().optional(),
  fontMediaId: z.string().max(64).nullable().optional(),
  backdrop: backdropSchema.nullable().optional(),
  progress: progressSchema.nullable().optional(),
  reveal: revealSchema.nullable().optional(),
  vignette: z.enum(VIGNETTE_KINDS).nullable().optional(),
  frame: z.object({ kind: z.enum(FRAME_KINDS), color }).nullable().optional(),
  floor: z.object({ kind: z.enum(FLOOR_KINDS), color }).nullable().optional(),
  boxes: z.enum(BOX_STYLES).nullable().optional(),
  wrongMarks: z.enum(WRONG_MARKS).nullable().optional(),
  surfaces: z.enum(SURFACE_STYLES).nullable().optional(),
  lobby: lobbySchema.nullable().optional(),
  celebration: celebrationSchema.nullable().optional(),
  mascot: mascotSchema.nullable().optional(),
});
/** A segment's or question's look: any of the theme's fields, and any of the mascot's. */
const themeOverrideSchema = themeSchema.partial().extend({ mascot: mascotSchema.partial().nullable().optional() });
/** A look shared by segments: the mascot, lobby and celebration aren't part of it. */
const lookSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(MAX_LOOK_NAME_LENGTH),
  theme: themeSchema.omit({ mascot: true, lobby: true, celebration: true }).partial(),
});
/** A personal preset's theme (see routes/presets.ts). */
export const presetThemeSchema = themeSchema.omit({ mascot: true, lobby: true, celebration: true });
const transition = z.enum(TRANSITIONS);

const eliminationRule = z
  .object({ type: z.enum(ELIMINATION_TYPES), value: z.number().int() })
  .refine((r) => r.value >= ELIMINATION_LIMITS[r.type].min && r.value <= ELIMINATION_LIMITS[r.type].max, "Elimination value is out of range");

const segmentSchema = z.object({
  name: z.string().trim().min(1, "Each segment needs a name").max(MAX_SEGMENT_NAME_LENGTH),
  description: z.string().trim().max(MAX_SEGMENT_DESCRIPTION_LENGTH),
  mediaId: z.string().max(64).nullable().optional(),
  showIntro: z.boolean(),
  start: z.number().int().min(0),
  count: z.number().int().min(0),
  lookId: z.string().max(64).optional(),
  theme: themeOverrideSchema.nullable(),
  music: z.record(z.string(), z.unknown()).nullable(),
  transition: transition.nullable(),
  defaultTimeLimitSec: z.number().int().min(MIN_TIME_LIMIT_SEC).max(MAX_TIME_LIMIT_SEC).nullable(),
  pointsMultiplier: z.number().int().refine((n) => (POINTS_MULTIPLIERS as readonly number[]).includes(n), "Points multiplier must be 1, 2 or 3"),
  streaks: z.boolean(),
  speedBonus: z.boolean(),
  leaderboard: z.enum(LEADERBOARD_AFTER),
  eliminationAfter: eliminationRule.nullable(),
});

const royaleAutoSchema = z
  .object({
    count: z.number().int().min(ROYALE_AUTO_LIMITS.count.min).max(ROYALE_AUTO_LIMITS.count.max),
    mode: z.enum(ROYALE_AUTO_MODES),
    rules: z.array(eliminationRule).max(ROYALE_AUTO_LIMITS.count.max),
    finalists: z.number().int().min(ROYALE_AUTO_LIMITS.finalists.min).max(ROYALE_AUTO_LIMITS.finalists.max),
  })
  .refine((a) => a.mode !== "rules" || a.rules.length === a.count, "Each automatic elimination needs a rule");

export const quizInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000),
  isPublic: z.boolean(),
  mode: z.enum(QUIZ_MODES),
  theme: themeSchema,
  music: z.record(z.string(), z.unknown()),
  transition,
  shuffleQuestions: z.boolean().optional(),
  shuffleSegments: z.boolean().optional(),
  royaleAuto: royaleAutoSchema.nullable().optional(),
  segments: z.array(segmentSchema).max(100).optional(),
  looks: z.array(lookSchema).max(MAX_LOOKS).refine((l) => new Set(l.map((x) => x.id)).size === l.length, "Two looks have the same id").optional(),
  questions: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(500),
        timeLimitSec: z.number().int().min(MIN_TIME_LIMIT_SEC).max(MAX_TIME_LIMIT_SEC),
        music: z.record(z.string(), z.unknown()).nullable(),
        transition: transition.nullable(),
        theme: themeOverrideSchema.nullable(),
        mediaId: z.string().max(64).nullable().optional(),
        timerStart: z.enum(TIMER_STARTS).optional(),
        shuffleAnswers: z.boolean().optional(),
        selectAll: z.boolean().optional(),
        scoring: z.enum(MULTI_SCORINGS).optional(),
        singleHintDismissed: z.boolean().optional(),
        options: z
          .array(
            z.object({
              text: z.string().trim().max(200),
              isCorrect: z.boolean(),
              mediaId: z.string().max(64).nullable().optional(),
              pinned: z.boolean().optional(),
              mascot: mascotScriptsSchema.nullable().optional(),
            }),
          )
          .min(MIN_OPTIONS)
          .max(MAX_OPTIONS)
          .refine((opts) => opts.every((o) => o.text || o.mediaId), "Each answer needs text or a picture"),
      })
        .refine((q) => q.selectAll || q.options.some((o) => o.isCorrect), { path: ["options"], message: "Each question needs at least one correct option" }),
    )
    .max(MAX_QUESTIONS),
}).superRefine((quiz, ctx) => {
  // Segments are sorted, non-overlapping ranges of the questions.
  let end = 0;
  for (const [i, seg] of (quiz.segments ?? []).entries()) {
    if (seg.start < end || seg.start + seg.count > quiz.questions.length) {
      ctx.addIssue({ code: "custom", path: ["segments", i], message: `Segment "${seg.name}" covers questions that don't exist or belong to another segment` });
    }
    end = seg.start + seg.count;
  }
});

// ---------- helpers ----------

/** Questions are written one by one, so a full quiz can take longer than Prisma's default of 5 s. */
const SAVE_TIMEOUT_MS = 30_000;

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res, next).catch(next);

function editKeyOf(req: Request) {
  return req.header("x-edit-key");
}

/** What this request may do with the quiz (see QuizRole), or null. */
export function roleFor(quiz: Pick<Quiz, "ownerId" | "editKey" | "editLinkOn">, user: User | null, key: unknown): QuizRole | null {
  if (user && quiz.ownerId === user.id) return "owner";
  if (!keyMatches(key, quiz.editKey)) return null;
  if (quiz.ownerId === null) return "legacy";
  return quiz.editLinkOn ? "editor" : null;
}

/** Listed for everyone: marked public and approved by an admin. */
export const isListed = (q: Pick<Quiz, "isPublic" | "reviewStatus">) => q.isPublic && q.reviewStatus === "approved";

/** Whether this request may host the quiz: listed publicly, its owner or editor, or someone with a shared host link. */
export function canHost(quiz: Pick<Quiz, "ownerId" | "editKey" | "editLinkOn" | "hostKey" | "hostLinkOn" | "isPublic" | "reviewStatus">, user: User | null, key: unknown): boolean {
  if (isListed(quiz) || roleFor(quiz, user, key)) return true;
  return keyMatches(key, quiz.hostKey) && (quiz.ownerId === null || quiz.hostLinkOn);
}

/**
 * Loads a quiz and checks that this request has one of the given roles (default: anyone who may edit).
 * Sends 404/403 and returns null on failure.
 */
async function requireEditable(req: Request, res: Response, roles: QuizRole[] = ["owner", "editor", "legacy"]) {
  const quiz = await prisma.quiz.findUnique({ where: { id: String(req.params.id) } });
  if (!quiz) {
    res.status(404).json(msg("quizNotFound"));
    return null;
  }
  const role = roleFor(quiz, await currentUser(req), editKeyOf(req));
  if (!role) {
    res.status(403).json(msg("noEditAccess"));
    return null;
  }
  if (!roles.includes(role)) {
    res.status(403).json(msg("ownerOnly"));
    return null;
  }
  return { ...quiz, role };
}

const sharingOf = (q: Pick<Quiz, "editLinkOn" | "hostLinkOn" | "editKey" | "hostKey">): QuizSharing => ({
  editLinkOn: q.editLinkOn,
  hostLinkOn: q.hostLinkOn,
  editKey: q.editKey,
  hostKey: q.hostKey,
});

/**
 * Cleans a question's music overrides. `legacyElimination`: a quiz saved before segments, whose
 * question still carries a group's elimination music (it becomes the segment's on the next save).
 */
function questionMusic(raw: unknown, ownMedia: Set<string>, legacyElimination = false) {
  const keys = legacyElimination ? [...QUESTION_MUSIC_SCREENS, "elimination" as const] : QUESTION_MUSIC_SCREENS;
  const m = cleanMusic(raw, keys, ownMedia);
  return Object.keys(m).length ? m : undefined; // undefined = column stays NULL
}

/** Cleans a segment's music overrides; the elimination slot only matters with an elimination. */
function segmentMusic(raw: unknown, ownMedia: Set<string>, hasElimination: boolean) {
  const keys = SEGMENT_MUSIC_SCREENS.filter((k) => k !== "elimination" || hasElimination);
  const m = cleanMusic(raw, keys, ownMedia);
  return Object.keys(m).length ? m : undefined;
}

/** A question's theme override: quiz-only fields dropped, media checked; null when nothing is left. */
function questionTheme(theme: Record<string, unknown> | null | undefined, images: Set<string>, fonts: Set<string>, models: Set<string>) {
  if (!theme) return null;
  const rest = Object.fromEntries(Object.entries(theme).filter(([k]) => !(QUIZ_ONLY_THEME_KEYS as readonly string[]).includes(k)));
  const cleaned = cleanThemeMedia(rest as any, images, fonts, models);
  return cleaned && Object.keys(cleaned).length ? cleaned : null;
}

function toMediaInfo(m: { id: string; originalName: string; mimeType: string; size: number }): MediaInfo {
  return { id: m.id, originalName: m.originalName, mimeType: m.mimeType, size: m.size, url: mediaUrl(m.id)! };
}

// ---------- routes ----------

/** Public quizzes anyone can host (approved by an admin). */
quizzesRouter.get(
  "/public",
  wrap(async (_req, res) => {
    const quizzes = await prisma.quiz.findMany({
      where: { isPublic: true, reviewStatus: "approved" },
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: { id: true, title: true, description: true, isPublic: true, updatedAt: true, _count: { select: { questions: true } } },
    });
    res.json(quizzes.map(toSummary));
  }),
);

/** Quizzes of the signed-in account. */
quizzesRouter.get(
  "/mine",
  wrap(async (req, res) => {
    const user = await currentUser(req);
    if (!user) return res.status(401).json(msg("signIn"));
    const quizzes = await prisma.quiz.findMany({
      where: { ownerId: user.id },
      orderBy: { updatedAt: "desc" },
      select: { id: true, title: true, description: true, isPublic: true, reviewStatus: true, reviewNote: true, updatedAt: true, _count: { select: { questions: true } } },
    });
    res.json(quizzes.map((q) => ({ ...toSummary(q), ...(q.isPublic ? { review: reviewOf(q) } : {}) })));
  }),
);

/** Create a new, empty quiz in the signed-in account. */
quizzesRouter.post(
  "/",
  limit(quizSaveLimiter, "quizzes"),
  wrap(async (req, res) => {
    const user = await currentUser(req);
    if (!user) return res.status(401).json(msg("signInToKeepOnline"));
    if (!(await hasRoomFor(user))) return res.status(409).json({ ...msg("quizLimit", { max: quizLimitOf(user) ?? 0 }), atCap: true });
    const title = typeof req.body?.title === "string" && req.body.title.trim() ? req.body.title.trim().slice(0, 200) : "Untitled quiz";
    const quiz = await prisma.quiz.create({
      data: { title, ownerId: user.id, editKey: newSecret(), hostKey: newSecret(), theme: NEW_QUIZ_THEME as any, transition: "fade" },
    });
    res.status(201).json({ id: quiz.id, title: quiz.title });
  }),
);

/**
 * Adds a quiz made before accounts to the signed-in account, given its edit link's key.
 * Its edit and host links are switched off, like those of any quiz in an account.
 */
quizzesRouter.post(
  "/:id/claim",
  limit(quizSaveLimiter, "requests"),
  wrap(async (req, res) => {
    const user = await currentUser(req);
    if (!user) return res.status(401).json(msg("signIn"));
    const quiz = await prisma.quiz.findUnique({ where: { id: String(req.params.id) } });
    if (!quiz || !keyMatches(editKeyOf(req), quiz.editKey)) return res.status(404).json(msg("wrongEditLink"));
    if (quiz.ownerId === user.id) return res.json({ ok: true });
    if (quiz.ownerId !== null) return res.status(409).json(msg("alreadyOwned"));
    if (!(await hasRoomFor(user))) return res.status(409).json({ ...msg("quizLimit", { max: quizLimitOf(user) ?? 0 }), atCap: true });
    // Only claim it if nobody else did in the meantime.
    const done = await prisma.quiz.updateMany({ where: { id: quiz.id, ownerId: null }, data: { ownerId: user.id, editLinkOn: false, hostLinkOn: false } });
    if (!done.count) return res.status(409).json(msg("alreadyOwned"));
    res.json({ ok: true });
  }),
);

/** The owner turns the shared edit/host links on or off, or replaces them with new ones. */
const sharingSchema = z.object({
  editLinkOn: z.boolean().optional(),
  hostLinkOn: z.boolean().optional(),
  resetEditKey: z.boolean().optional(),
  resetHostKey: z.boolean().optional(),
});
quizzesRouter.patch(
  "/:id/sharing",
  wrap(async (req, res) => {
    const base = await requireEditable(req, res, ["owner"]);
    if (!base) return;
    const parsed = sharingSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(msg("invalidSharing"));
    const { editLinkOn, hostLinkOn, resetEditKey, resetHostKey } = parsed.data;
    const quiz = await prisma.quiz.update({
      where: { id: base.id },
      data: {
        editLinkOn,
        hostLinkOn,
        ...(resetEditKey ? { editKey: newSecret() } : {}),
        ...(resetHostKey ? { hostKey: newSecret() } : {}),
      },
    });
    res.json(sharingOf(quiz));
  }),
);

/** Summary for hosting: public quizzes, the owner's, or with a shared host/edit link. */
quizzesRouter.get(
  "/:id/summary",
  wrap(async (req, res) => {
    const quiz = await prisma.quiz.findUnique({
      where: { id: String(req.params.id) },
      select: {
        id: true, title: true, description: true, isPublic: true, reviewStatus: true, updatedAt: true, ownerId: true,
        hostKey: true, editKey: true, editLinkOn: true, hostLinkOn: true,
        _count: { select: { questions: true } },
      },
    });
    if (!quiz || !canHost(quiz, await currentUser(req), req.header("x-host-key"))) {
      return res.status(404).json(msg("noHostAccess"));
    }
    res.json(toSummary(quiz));
  }),
);

/** Full quiz for the editor. */
quizzesRouter.get(
  "/:id/edit",
  wrap(async (req, res) => {
    const base = await requireEditable(req, res);
    if (!base) return;
    const quiz = await prisma.quiz.findUniqueOrThrow({ where: { id: base.id }, include: quizInclude });
    const media = await prisma.mediaFile.findMany({ where: { quizId: base.id }, orderBy: { createdAt: "asc" } });
    res.json({
      quiz: toQuizFull(quiz),
      media: media.map(toMediaInfo),
      role: base.role,
      // The owner manages the links; a quiz from before accounts still shows its old links.
      sharing: base.role === "editor" ? null : sharingOf(base),
      review: reviewOf(base),
      // Files an admin removed (e.g. after a copyright notice), newest first.
      removals: (await prisma.mediaRemoval.findMany({ where: { quizId: base.id }, orderBy: { createdAt: "desc" }, take: 20 })).map((r) => ({
        originalName: r.originalName, reason: r.reason, createdAt: r.createdAt.toISOString(),
      })),
    });
  }),
);

/** Media kinds by id, for checking what a quiz's content may point at. */
export type MediaKinds = Map<string, MediaKind | null>;

/**
 * Checks and tidies a quiz's content: media must be among `kinds` (the quiz's own files) and of the right
 * kind, eliminations only where they can happen. Used when saving, and when hosting a device-only quiz.
 */
export function cleanQuiz(input: z.infer<typeof quizInputSchema>, kinds: MediaKinds): { ok: true; quiz: Omit<QuizFull, "id" | "createdAt" | "updatedAt"> } | { ok: false; error: ServerMessage } {
  const ofKind = (k: MediaKind) => new Set([...kinds].filter(([, x]) => x === k).map(([id]) => id));
  const ownMedia = ofKind("audio"); // music = audio only
  const ownImages = ofKind("image");
  const ownFonts = ofKind("font");
  const ownModels = ofKind("model");
  const questionMedia = (id: string | null | undefined) => {
    const k = id ? kinds.get(id) : undefined;
    return k === "image" || k === "video" || k === "audio" ? id! : null;
  };
  const optionMedia = (id: string | null | undefined) => (id && kinds.get(id) === "image" ? id : null);
  for (const [i, q] of input.questions.entries()) {
    if (q.options.some((o) => !o.text && !optionMedia(o.mediaId))) return { ok: false, error: msg("answerNeedsContent", { question: i + 1 }) };
  }
  const looks: SegmentLook[] = (input.looks ?? []).map((l) => ({ ...l, theme: questionTheme(l.theme, ownImages, ownFonts, ownModels) ?? {} }));
  const lookIds = new Set(looks.map((l) => l.id));
  const segments: SavedSegment[] = (input.segments ?? []).map((seg) => {
    // Rules only matter in Battle Royale, and never after the last question (the game ends there).
    const last = seg.start + seg.count - 1;
    const rule = input.mode === "battle_royale" && seg.count > 0 && last < input.questions.length - 1 ? seg.eliminationAfter : null;
    return {
      id: crypto.randomUUID(),
      name: seg.name,
      description: seg.description,
      mediaId: optionMedia(seg.mediaId),
      showIntro: seg.showIntro,
      start: seg.start,
      count: seg.count,
      ...(seg.lookId && lookIds.has(seg.lookId) ? { lookId: seg.lookId } : {}),
      theme: questionTheme(seg.theme, ownImages, ownFonts, ownModels),
      music: segmentMusic(seg.music, ownMedia, !!rule) ?? null,
      transition: seg.transition,
      defaultTimeLimitSec: seg.defaultTimeLimitSec,
      pointsMultiplier: seg.pointsMultiplier,
      streaks: seg.streaks,
      speedBonus: seg.speedBonus,
      leaderboard: seg.leaderboard,
      eliminationAfter: rule,
    };
  });
  const questions: SavedQuestion[] = input.questions.map((q) => {
    const mediaId = questionMedia(q.mediaId);
    return {
      id: crypto.randomUUID(),
      text: q.text,
      timeLimitSec: q.timeLimitSec,
      transition: q.transition,
      theme: questionTheme(q.theme, ownImages, ownFonts, ownModels),
      music: questionMusic(q.music, ownMedia) ?? null,
      mediaId,
      mediaKind: mediaId ? kinds.get(mediaId) ?? null : null,
      timerStart: q.timerStart ?? "with_question",
      shuffleAnswers: q.shuffleAnswers ?? true,
      ...(q.selectAll ? { selectAll: true } : {}),
      ...(q.selectAll && q.scoring && q.scoring !== "exact" ? { scoring: q.scoring } : {}),
      ...(q.singleHintDismissed ? { singleHintDismissed: true } : {}),
      options: q.options.map((o) => ({
        id: crypto.randomUUID(), text: o.text, isCorrect: o.isCorrect, mediaId: optionMedia(o.mediaId), pinned: o.pinned ?? false,
        ...(o.mascot?.length ? { mascot: cleanScripts(o.mascot, ownImages) } : {}),
      })),
    };
  });
  return {
    ok: true,
    quiz: {
      title: input.title,
      description: input.description,
      isPublic: input.isPublic,
      mode: input.mode,
      theme: { ...DEFAULT_THEME, ...cleanThemeMedia(input.theme, ownImages, ownFonts, ownModels) },
      transition: input.transition,
      music: cleanMusic(input.music, QUIZ_MUSIC_KEYS, ownMedia),
      shuffleQuestions: input.shuffleQuestions ?? false,
      shuffleSegments: input.shuffleSegments ?? false,
      royaleAuto: input.royaleAuto ?? null,
      segments,
      questions,
      ...(looks.length ? { looks } : {}),
    },
  };
}

/** Replace the quiz content. Someone with the shared edit link can't change whether it's public. */
quizzesRouter.put(
  "/:id",
  limit(quizSaveLimiter, "saves"),
  wrap(async (req, res) => {
    const base = await requireEditable(req, res);
    if (!base) return;
    const parsed = quizInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ ...msg("invalidQuiz"), issues: parsed.error.issues });
    }
    // Media may only reference this quiz's own uploads, of the right kind.
    const kinds: MediaKinds = new Map(
      (await prisma.mediaFile.findMany({ where: { quizId: base.id }, select: { id: true, mimeType: true } })).map((m) => [m.id, mediaKindOf(m.mimeType)]),
    );
    const cleaned = cleanQuiz(parsed.data, kinds);
    if (!cleaned.ok) return res.status(400).json(cleaned.error);
    const input = cleaned.quiz;
    const isPublic = base.role === "editor" ? base.isPublic : input.isPublic;

    await prisma.$transaction(async (tx) => {
      await tx.question.deleteMany({ where: { quizId: base.id } });
      await tx.segment.deleteMany({ where: { quizId: base.id } });
      await tx.quiz.update({
        where: { id: base.id },
        data: {
          title: input.title,
          description: input.description,
          isPublic,
          mode: input.mode,
          theme: input.theme as any,
          transition: input.transition,
          music: input.music as any,
          shuffleQuestions: input.shuffleQuestions,
          shuffleSegments: input.shuffleSegments,
          royaleAuto: (input.royaleAuto ?? Prisma.DbNull) as any,
          looks: (input.looks ?? Prisma.DbNull) as any,
        },
      });
      for (const [i, seg] of input.segments.entries()) {
        await tx.segment.create({
          data: {
            quizId: base.id,
            order: i,
            start: seg.start,
            count: seg.count,
            name: seg.name,
            description: seg.description,
            mediaId: seg.mediaId,
            showIntro: seg.showIntro,
            lookId: seg.lookId ?? null,
            theme: (seg.theme ?? undefined) as any,
            music: (seg.music ?? undefined) as any,
            transition: seg.transition,
            defaultTimeLimitSec: seg.defaultTimeLimitSec,
            pointsMultiplier: seg.pointsMultiplier,
            streaks: seg.streaks,
            speedBonus: seg.speedBonus,
            leaderboard: seg.leaderboard,
            eliminationType: seg.eliminationAfter?.type ?? null,
            eliminationValue: seg.eliminationAfter?.value ?? null,
          },
        });
      }
      for (const [i, q] of input.questions.entries()) {
        await tx.question.create({
          data: {
            quizId: base.id,
            order: i,
            text: q.text,
            timeLimitSec: q.timeLimitSec,
            transition: q.transition,
            theme: (q.theme ?? undefined) as any,
            music: (q.music ?? undefined) as any,
            mediaId: q.mediaId,
            timerStart: q.timerStart,
            shuffleAnswers: q.shuffleAnswers,
            selectAll: q.selectAll ?? false,
            multiScoring: q.scoring ?? "exact",
            singleHintDismissed: q.singleHintDismissed ?? false,
            options: {
              create: q.options.map((o, j) => ({ order: j, text: o.text, isCorrect: o.isCorrect, mediaId: o.mediaId, pinned: o.pinned, mascot: o.mascot as any })),
            },
          },
        });
      }
    }, { timeout: SAVE_TIMEOUT_MS });

    const quiz = await afterSave(base.id);
    const after = await prisma.quiz.findUniqueOrThrow({ where: { id: base.id }, select: { reviewStatus: true, reviewNote: true } });
    res.json({ quiz, review: reviewOf(after) });
  }),
);

quizzesRouter.delete(
  "/:id",
  wrap(async (req, res) => {
    const base = await requireEditable(req, res, ["owner", "legacy"]);
    if (!base) return;
    const media = await prisma.mediaFile.findMany({ where: { quizId: base.id } });
    await prisma.quiz.delete({ where: { id: base.id } });
    await Promise.all(media.map((m) => fs.rm(path.join(config.uploadDir, m.storedName), { force: true })));
    res.status(204).end();
  }),
);

// ---------- media (music, question and answer media) ----------

/** A .glb file starts with "glTF". */
async function isGlb(file: string): Promise<boolean> {
  const f = await fs.open(file);
  try {
    const { buffer, bytesRead } = await f.read(Buffer.alloc(4), 0, 4, 0);
    return bytesRead === 4 && buffer.toString("latin1") === "glTF";
  } finally {
    await f.close();
  }
}

const upload = uploader(1);

/**
 * Room left for media: the owner's account limit across all its quizzes, or for a quiz from before
 * accounts, the free limit for that quiz alone. null = no cap.
 */
async function storageRoom(quiz: Pick<Quiz, "id" | "ownerId">): Promise<{ left: number; limitMb: number } | null> {
  const owner = quiz.ownerId ? await prisma.user.findUnique({ where: { id: quiz.ownerId } }) : null;
  const limitBytes = owner ? storageLimitOf(owner) : config.freeStorageMb * 1024 * 1024;
  if (limitBytes === null) return null;
  const used = owner
    ? await storageUsedBy(owner.id)
    : (await prisma.mediaFile.aggregate({ where: { quizId: quiz.id }, _sum: { size: true } }))._sum.size ?? 0;
  return { left: limitBytes - used, limitMb: Math.round(limitBytes / 1024 / 1024) };
}


quizzesRouter.post(
  "/:id/media",
  limit(uploadLimiter, "uploads"),
  wrap(async (req, res, next) => {
    const base = await requireEditable(req, res);
    if (!base) return;
    const room = await storageRoom(base);
    if (room && room.left <= 0) return res.status(409).json(msg("storageFull", { limitMb: room.limitMb, editor: base.role === "editor" }));
    upload.single("file")(req, res, async (err: unknown) => {
      try {
        if (err) {
          const failed = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE"
            ? msg("fileTooBig", { maxMb: Math.round(config.maxUploadBytes / 1024 / 1024) })
            : msg("uploadFailed");
          return res.status(400).json(failed);
        }
        const file = req.file;
        if (!file) return res.status(400).json(msg("badFileType"));
        // Music, videos and 3D models: the uploader confirms (once per account) that they may use them.
        const mime = uploadMime(file);
        const kind = mediaKindOf(mime);
        if (kind === "model" && !(await isGlb(file.path))) {
          await fs.rm(file.path, { force: true });
          return res.status(400).json(msg("badFileType"));
        }
        if (needsRights(kind)) {
          const user = await currentUser(req);
          const confirmedNow = req.header("x-rights-confirmed") === "1";
          if (!user?.rightsConfirmedAt && !confirmedNow) {
            await fs.rm(file.path, { force: true });
            return res.status(409).json({ ...msg("confirmRights"), needsRights: true });
          }
          if (user && !user.rightsConfirmedAt) await prisma.user.update({ where: { id: user.id }, data: { rightsConfirmedAt: new Date() } });
        }
        // Checked again now that the size is known (another upload may also have finished meanwhile).
        const now = await storageRoom(base);
        if (now && now.left < file.size) {
          await fs.rm(file.path, { force: true });
          return res.status(409).json(msg("storageFull", { limitMb: now.limitMb, editor: base.role === "editor" }));
        }
        const media = await prisma.mediaFile.create({
          data: {
            quizId: base.id,
            originalName: file.originalname.slice(0, 200),
            storedName: file.filename,
            mimeType: mime,
            size: file.size,
          },
        });
        res.status(201).json(toMediaInfo(media));
      } catch (e) {
        next(e);
      }
    });
  }),
);

quizzesRouter.delete(
  "/:id/media/:mediaId",
  wrap(async (req, res) => {
    const base = await requireEditable(req, res);
    if (!base) return;
    const media = await prisma.mediaFile.findFirst({ where: { id: String(req.params.mediaId), quizId: base.id } });
    if (!media) return res.status(404).json(msg("mediaNotFound"));
    await deleteMedia(base, media);
    res.status(204).end();
  }),
);

/**
 * Deletes one of a quiz's files: takes it out of every music slot and theme that used it, then removes it
 * (questions and answers using it lose their media through the database's ON DELETE SET NULL).
 * Also used by the admin page.
 */
export async function deleteMedia(base: Pick<Quiz, "id" | "music" | "theme" | "looks">, media: MediaFile) {
  const rest = await prisma.mediaFile.findMany({ where: { quizId: base.id, NOT: { id: media.id } }, select: { id: true, mimeType: true } });
  const remaining = new Set(rest.map((m) => m.id));
  const images = new Set(rest.filter((m) => mediaKindOf(m.mimeType) === "image").map((m) => m.id));
  const fonts = new Set(rest.filter((m) => mediaKindOf(m.mimeType) === "font").map((m) => m.id));
  const models = new Set(rest.filter((m) => mediaKindOf(m.mimeType) === "model").map((m) => m.id));
  const questions = await prisma.question.findMany({ where: { quizId: base.id }, select: { id: true, music: true, theme: true, eliminationType: true } });
  const segments = await prisma.segment.findMany({ where: { quizId: base.id }, select: { id: true, music: true, theme: true, eliminationType: true } });
  const options = await prisma.option.findMany({ where: { question: { quizId: base.id }, mascot: { not: Prisma.DbNull } }, select: { id: true, mascot: true } });
  await prisma.$transaction([
    prisma.quiz.update({
      where: { id: base.id },
      data: { music: cleanMusic(base.music, QUIZ_MUSIC_KEYS, remaining) as any, theme: cleanThemeMedia(base.theme as any, images, fonts, models) as any,
        looks: (base.looks ? (base.looks as unknown as SegmentLook[]).map((l) => ({ ...l, theme: questionTheme(l.theme, images, fonts, models) ?? {} })) : Prisma.DbNull) as any },
    }),
    ...questions
      .filter((q) => q.music || q.theme)
      .map((q) =>
        prisma.question.update({
          where: { id: q.id },
          data: {
            music: (questionMusic(q.music, remaining, !!q.eliminationType) ?? Prisma.DbNull) as any,
            theme: (questionTheme(q.theme as any, images, fonts, models) ?? Prisma.DbNull) as any,
          },
        }),
      ),
    ...segments
      .filter((sg) => sg.music || sg.theme)
      .map((sg) =>
        prisma.segment.update({
          where: { id: sg.id },
          data: {
            music: (segmentMusic(sg.music, remaining, !!sg.eliminationType) ?? Prisma.DbNull) as any,
            theme: (questionTheme(sg.theme as any, images, fonts, models) ?? Prisma.DbNull) as any,
          },
        }),
      ),
    ...options.map((o) =>
      prisma.option.update({ where: { id: o.id }, data: { mascot: cleanScripts(o.mascot as unknown as MascotScript[], images) as any } }),
    ),
    prisma.mediaFile.delete({ where: { id: media.id } }),
  ]);
  await fs.rm(path.join(config.uploadDir, media.storedName), { force: true });
}
