import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import multer from "multer";
import { Prisma } from "@prisma/client";
import { prisma, quizInclude, toQuizFull, toSummary, newSecret, keyMatches, mediaUrl, cleanMusic, cleanThemeMedia, QUIZ_MUSIC_KEYS } from "../db";
import { config } from "../config";
import {
  DEFAULT_THEME,
  MAX_OPTIONS,
  MIN_OPTIONS,
  MAX_TIME_LIMIT_SEC,
  MIN_TIME_LIMIT_SEC,
  TRANSITIONS,
  QUIZ_MODES,
  ELIMINATION_TYPES,
  ELIMINATION_LIMITS,
  QUESTION_MUSIC_SCREENS,
  TIMER_STARTS,
  PATTERN_KINDS,
  PATTERN_DIRECTIONS,
  FALL_DIRECTIONS,
  BACKDROP_LIMITS as BL,
  CELEBRATION_LIMITS as CL,
  PROGRESS_KINDS,
  REVEAL_KINDS,
  FONT_EXTENSIONS,
  mediaKindOf,
  QUIZ_ONLY_THEME_KEYS,
  type MediaInfo,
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
const themeSchema = z.object({
  background: color,
  surface: color,
  text: color,
  accent: color,
  fontFamily: z.string().max(200),
  optionColors: z.array(color).max(MAX_OPTIONS),
  fontMediaId: z.string().max(64).nullable().optional(),
  backdrop: backdropSchema.nullable().optional(),
  progress: progressSchema.nullable().optional(),
  reveal: revealSchema.nullable().optional(),
  lobby: lobbySchema.nullable().optional(),
  celebration: celebrationSchema.nullable().optional(),
});
const transition = z.enum(TRANSITIONS);

const eliminationRule = z
  .object({ type: z.enum(ELIMINATION_TYPES), value: z.number().int() })
  .refine((r) => r.value >= ELIMINATION_LIMITS[r.type].min && r.value <= ELIMINATION_LIMITS[r.type].max, "Elimination value is out of range");

const quizInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().max(2000),
  isPublic: z.boolean(),
  mode: z.enum(QUIZ_MODES),
  theme: themeSchema,
  music: z.record(z.string(), z.unknown()),
  transition,
  shuffleQuestions: z.boolean().optional(),
  questions: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(500),
        timeLimitSec: z.number().int().min(MIN_TIME_LIMIT_SEC).max(MAX_TIME_LIMIT_SEC),
        music: z.record(z.string(), z.unknown()).nullable(),
        transition: transition.nullable(),
        theme: themeSchema.partial().nullable(),
        eliminationAfter: eliminationRule.nullable().optional(),
        mediaId: z.string().max(64).nullable().optional(),
        timerStart: z.enum(TIMER_STARTS).optional(),
        shuffleAnswers: z.boolean().optional(),
        options: z
          .array(
            z.object({
              text: z.string().trim().max(200),
              isCorrect: z.boolean(),
              mediaId: z.string().max(64).nullable().optional(),
              pinned: z.boolean().optional(),
            }),
          )
          .min(MIN_OPTIONS)
          .max(MAX_OPTIONS)
          .refine((opts) => opts.every((o) => o.text || o.mediaId), "Each answer needs text or a picture")
          .refine((opts) => opts.some((o) => o.isCorrect), "Each question needs at least one correct option"),
      }),
    )
    .max(200),
});

// ---------- helpers ----------

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res, next).catch(next);

function editKeyOf(req: Request) {
  return req.header("x-edit-key");
}

/** Loads a quiz and checks the edit key. Sends 404/403 and returns null on failure. */
async function requireEditable(req: Request, res: Response) {
  const quiz = await prisma.quiz.findUnique({ where: { id: String(req.params.id) } });
  if (!quiz) {
    res.status(404).json({ error: "Quiz not found" });
    return null;
  }
  if (!keyMatches(editKeyOf(req), quiz.editKey)) {
    res.status(403).json({ error: "Invalid edit key" });
    return null;
  }
  return quiz;
}

/** Cleans a question's music overrides; the elimination slot only exists on a question that ends a group. */
function questionMusic(raw: unknown, ownMedia: Set<string>, endsGroup: boolean) {
  const keys = QUESTION_MUSIC_SCREENS.filter((k) => k !== "elimination" || endsGroup);
  const m = cleanMusic(raw, keys, ownMedia);
  return Object.keys(m).length ? m : undefined; // undefined = column stays NULL
}

/** A question's theme override: quiz-only fields dropped, media checked; null when nothing is left. */
function questionTheme(theme: Record<string, unknown> | null | undefined, images: Set<string>, fonts: Set<string>) {
  if (!theme) return null;
  const rest = Object.fromEntries(Object.entries(theme).filter(([k]) => !(QUIZ_ONLY_THEME_KEYS as readonly string[]).includes(k)));
  const cleaned = cleanThemeMedia(rest as any, images, fonts);
  return cleaned && Object.keys(cleaned).length ? cleaned : null;
}

function toMediaInfo(m: { id: string; originalName: string; mimeType: string; size: number }): MediaInfo {
  return { id: m.id, originalName: m.originalName, mimeType: m.mimeType, size: m.size, url: mediaUrl(m.id)! };
}

// ---------- routes ----------

/** Public quizzes anyone can host. */
quizzesRouter.get(
  "/public",
  wrap(async (_req, res) => {
    const quizzes = await prisma.quiz.findMany({
      where: { isPublic: true },
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: { id: true, title: true, description: true, isPublic: true, updatedAt: true, _count: { select: { questions: true } } },
    });
    res.json(quizzes.map(toSummary));
  }),
);

/** Create a new, empty quiz. Returns the secret keys once; the client stores them. */
quizzesRouter.post(
  "/",
  wrap(async (req, res) => {
    const title = typeof req.body?.title === "string" && req.body.title.trim() ? req.body.title.trim().slice(0, 200) : "Untitled quiz";
    const quiz = await prisma.quiz.create({
      data: { title, editKey: newSecret(), hostKey: newSecret(), theme: DEFAULT_THEME as any, transition: "fade" },
    });
    res.status(201).json({ id: quiz.id, title: quiz.title, editKey: quiz.editKey, hostKey: quiz.hostKey });
  }),
);

/** Summary for hosting: public quizzes, or private ones with a host/edit key. */
quizzesRouter.get(
  "/:id/summary",
  wrap(async (req, res) => {
    const quiz = await prisma.quiz.findUnique({
      where: { id: String(req.params.id) },
      select: {
        id: true, title: true, description: true, isPublic: true, updatedAt: true, hostKey: true, editKey: true,
        _count: { select: { questions: true } },
      },
    });
    const key = req.header("x-host-key");
    if (!quiz || (!quiz.isPublic && !keyMatches(key, quiz.hostKey) && !keyMatches(key, quiz.editKey))) {
      return res.status(404).json({ error: "Quiz not found or key is wrong" });
    }
    res.json(toSummary(quiz));
  }),
);

/** Full quiz for the editor (requires the edit key). */
quizzesRouter.get(
  "/:id/edit",
  wrap(async (req, res) => {
    const base = await requireEditable(req, res);
    if (!base) return;
    const quiz = await prisma.quiz.findUniqueOrThrow({ where: { id: base.id }, include: quizInclude });
    const media = await prisma.mediaFile.findMany({ where: { quizId: base.id }, orderBy: { createdAt: "asc" } });
    res.json({ quiz: toQuizFull(quiz), hostKey: base.hostKey, media: media.map(toMediaInfo) });
  }),
);

/** Replace the quiz content (requires the edit key). */
quizzesRouter.put(
  "/:id",
  wrap(async (req, res) => {
    const base = await requireEditable(req, res);
    if (!base) return;
    const parsed = quizInputSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid quiz", issues: parsed.error.issues });
    }
    const input = parsed.data;

    // Media may only reference this quiz's own uploads, of the right kind.
    const kinds = new Map(
      (await prisma.mediaFile.findMany({ where: { quizId: base.id }, select: { id: true, mimeType: true } })).map((m) => [m.id, mediaKindOf(m.mimeType)]),
    );
    const ownMedia = new Set([...kinds].filter(([, k]) => k === "audio").map(([id]) => id)); // music = audio only
    const quizMusic = cleanMusic(input.music, QUIZ_MUSIC_KEYS, ownMedia);
    const questionMedia = (id: string | null | undefined) => {
      const k = id ? kinds.get(id) : undefined;
      return k === "image" || k === "video" || k === "audio" ? id! : null;
    };
    const optionMedia = (id: string | null | undefined) => (id && kinds.get(id) === "image" ? id : null);
    const ownImages = new Set([...kinds].filter(([, k]) => k === "image").map(([id]) => id));
    const ownFonts = new Set([...kinds].filter(([, k]) => k === "font").map(([id]) => id));
    for (const [i, q] of input.questions.entries()) {
      if (q.options.some((o) => !o.text && !optionMedia(o.mediaId))) {
        return res.status(400).json({ error: `Question ${i + 1}: each answer needs text or a picture` });
      }
    }

    await prisma.$transaction(async (tx) => {
      await tx.question.deleteMany({ where: { quizId: base.id } });
      await tx.quiz.update({
        where: { id: base.id },
        data: {
          title: input.title,
          description: input.description,
          isPublic: input.isPublic,
          mode: input.mode,
          theme: cleanThemeMedia(input.theme, ownImages, ownFonts) as any,
          transition: input.transition,
          music: quizMusic as any,
          shuffleQuestions: input.shuffleQuestions ?? false,
        },
      });
      for (const [i, q] of input.questions.entries()) {
        // Rules only matter in Battle Royale, and never after the last question (the game ends there).
        const rule = input.mode === "battle_royale" && i < input.questions.length - 1 ? q.eliminationAfter ?? null : null;
        await tx.question.create({
          data: {
            quizId: base.id,
            order: i,
            text: q.text,
            timeLimitSec: q.timeLimitSec,
            transition: q.transition,
            theme: (questionTheme(q.theme, ownImages, ownFonts) ?? undefined) as any,
            music: questionMusic(q.music, ownMedia, !!rule) as any,
            eliminationType: rule?.type ?? null,
            eliminationValue: rule?.value ?? null,
            mediaId: questionMedia(q.mediaId),
            timerStart: q.timerStart ?? "with_question",
            shuffleAnswers: q.shuffleAnswers ?? true,
            options: {
              create: q.options.map((o, j) => ({
                order: j,
                text: o.text,
                isCorrect: o.isCorrect,
                mediaId: optionMedia(o.mediaId),
                pinned: o.pinned ?? false,
              })),
            },
          },
        });
      }
    });

    const quiz = await prisma.quiz.findUniqueOrThrow({ where: { id: base.id }, include: quizInclude });
    res.json({ quiz: toQuizFull(quiz) });
  }),
);

quizzesRouter.delete(
  "/:id",
  wrap(async (req, res) => {
    const base = await requireEditable(req, res);
    if (!base) return;
    const media = await prisma.mediaFile.findMany({ where: { quizId: base.id } });
    await prisma.quiz.delete({ where: { id: base.id } });
    await Promise.all(media.map((m) => fs.rm(path.join(config.uploadDir, m.storedName), { force: true })));
    res.status(204).end();
  }),
);

// ---------- media (music, question and answer media) ----------

/** The file's type; font files are recognized by extension, since browsers often send none for them. */
function uploadMime(file: { mimetype: string; originalname: string }) {
  const font = FONT_EXTENSIONS[path.extname(file.originalname).toLowerCase()];
  return font ?? file.mimetype;
}

const upload = multer({
  storage: multer.diskStorage({
    destination: config.uploadDir,
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, "").slice(0, 10);
      cb(null, crypto.randomBytes(16).toString("hex") + ext);
    },
  }),
  limits: { fileSize: config.maxUploadBytes, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, mediaKindOf(uploadMime(file)) !== null),
});

quizzesRouter.post(
  "/:id/media",
  wrap(async (req, res, next) => {
    const base = await requireEditable(req, res);
    if (!base) return;
    upload.single("file")(req, res, async (err: unknown) => {
      try {
        if (err) {
          const msg = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE"
            ? `File is larger than ${Math.round(config.maxUploadBytes / 1024 / 1024)} MB`
            : "Upload failed";
          return res.status(400).json({ error: msg });
        }
        const file = req.file;
        if (!file) return res.status(400).json({ error: "Please choose a picture (PNG, JPEG, GIF, WebP, AVIF), a video (MP4, WebM, Ogg), an audio file or a font (WOFF2, WOFF, TTF, OTF)" });
        const media = await prisma.mediaFile.create({
          data: {
            quizId: base.id,
            originalName: file.originalname.slice(0, 200),
            storedName: file.filename,
            mimeType: uploadMime(file),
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
    if (!media) return res.status(404).json({ error: "Media not found" });
    // Remove the track from every music slot that used it, then delete it
    // (questions and answers using it lose their media through the database's ON DELETE SET NULL).
    const rest = await prisma.mediaFile.findMany({ where: { quizId: base.id, NOT: { id: media.id } }, select: { id: true, mimeType: true } });
    const remaining = new Set(rest.map((m) => m.id));
    const images = new Set(rest.filter((m) => mediaKindOf(m.mimeType) === "image").map((m) => m.id));
    const fonts = new Set(rest.filter((m) => mediaKindOf(m.mimeType) === "font").map((m) => m.id));
    const questions = await prisma.question.findMany({ where: { quizId: base.id }, select: { id: true, music: true, theme: true, eliminationType: true } });
    await prisma.$transaction([
      prisma.quiz.update({
        where: { id: base.id },
        data: { music: cleanMusic(base.music, QUIZ_MUSIC_KEYS, remaining) as any, theme: cleanThemeMedia(base.theme as any, images, fonts) as any },
      }),
      ...questions
        .filter((q) => q.music || q.theme)
        .map((q) =>
          prisma.question.update({
            where: { id: q.id },
            data: {
              music: (questionMusic(q.music, remaining, !!q.eliminationType) ?? Prisma.DbNull) as any,
              theme: (questionTheme(q.theme as any, images, fonts) ?? Prisma.DbNull) as any,
            },
          }),
        ),
      prisma.mediaFile.delete({ where: { id: media.id } }),
    ]);
    await fs.rm(path.join(config.uploadDir, media.storedName), { force: true });
    res.status(204).end();
  }),
);
