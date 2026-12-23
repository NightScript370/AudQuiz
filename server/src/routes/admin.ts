// The admin page's API: reviewing public quizzes and setting each account's limits.
import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { prisma, quizInclude, toQuizFull, mediaUrl } from "../db";
import { config } from "../config";
import { currentUser } from "../auth";
import { contentHash, quizFlags, reviewOf, asStatus } from "../review";
import { liveGamesByUser } from "../socket";
import { deleteMedia } from "./quizzes";
import { adminStatus } from "../status";
import { log } from "../log";
import type { AdminQuizRow, AdminUserRow, AdminUsersResponse } from "../../../shared/types";

export const adminRouter = Router();

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res, next).catch(next);

// Every admin route: signed in with an admin account.
adminRouter.use(
  wrap(async (req, res, next) => {
    const user = await currentUser(req);
    if (!user?.isAdmin) return res.status(403).json({ error: "Only admins can open this page." });
    next();
  }),
);

/** The Status panel: live games and the server's health. */
adminRouter.get(
  "/status",
  wrap(async (_req, res) => {
    res.json(await adminStatus());
  }),
);

/** Public quizzes by review status (default: waiting for review). */
adminRouter.get(
  "/quizzes",
  wrap(async (req, res) => {
    const status = asStatus(String(req.query.status ?? "pending"));
    const rows = await prisma.quiz.findMany({
      where: { isPublic: true, reviewStatus: status },
      orderBy: { updatedAt: status === "pending" ? "asc" : "desc" },
      take: 200,
      include: { ...quizInclude, owner: { select: { login: true } } },
    });
    const out: AdminQuizRow[] = rows.map((q) => {
      const full = toQuizFull(q);
      return {
        id: q.id,
        title: q.title,
        description: q.description,
        status: asStatus(q.reviewStatus),
        note: q.reviewNote,
        owner: q.owner?.login ?? null,
        questionCount: q.questions.length,
        updatedAt: q.updatedAt.toISOString(),
        flags: quizFlags(full),
      };
    });
    res.json(out);
  }),
);

/** One quiz in full, to read before deciding. */
adminRouter.get(
  "/quizzes/:id",
  wrap(async (req, res) => {
    const q = await prisma.quiz.findUnique({ where: { id: String(req.params.id) }, include: { ...quizInclude, owner: { select: { login: true } } } });
    if (!q) return res.status(404).json({ error: "Quiz not found" });
    const media = await prisma.mediaFile.findMany({ where: { quizId: q.id }, orderBy: { createdAt: "asc" } });
    const full = toQuizFull(q);
    res.json({
      quiz: full,
      media: media.map((m) => ({ id: m.id, originalName: m.originalName, mimeType: m.mimeType, size: m.size, url: mediaUrl(m.id)! })),
      review: reviewOf(q),
      owner: q.owner?.login ?? null,
      flags: quizFlags(full),
    });
  }),
);

/** Approve (listed for everyone) or reject (with an optional note for the owner). */
const reviewSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() });
adminRouter.post(
  "/quizzes/:id/review",
  wrap(async (req, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid review" });
    const q = await prisma.quiz.findUnique({ where: { id: String(req.params.id) }, include: quizInclude });
    if (!q) return res.status(404).json({ error: "Quiz not found" });
    // What was reviewed is the content as it is now; a later change sends it back for review.
    const hash = contentHash(toQuizFull(q));
    const { approve, note } = parsed.data;
    await prisma.quiz.update({
      where: { id: q.id },
      data: { reviewStatus: approve ? "approved" : "rejected", reviewNote: approve ? "" : note ?? "", contentHash: hash, reviewedHash: hash, reviewedAt: new Date() },
    });
    res.json({ ok: true });
  }),
);

/** Every account, with its use and limits. */
adminRouter.get(
  "/users",
  wrap(async (_req, res) => {
    const users = await prisma.user.findMany({ orderBy: { lastLoginAt: "desc" }, include: { _count: { select: { quizzes: true } } } });
    const storage = await prisma.mediaFile.groupBy({ by: ["quizId"], _sum: { size: true } });
    const owners = new Map((await prisma.quiz.findMany({ where: { ownerId: { not: null } }, select: { id: true, ownerId: true } })).map((q) => [q.id, q.ownerId!]));
    const usedBy = new Map<string, number>();
    for (const s of storage) {
      const owner = owners.get(s.quizId);
      if (owner) usedBy.set(owner, (usedBy.get(owner) ?? 0) + (s._sum.size ?? 0));
    }
    for (const p of await prisma.preset.findMany({ select: { userId: true, files: { select: { size: true } } } })) {
      for (const f of p.files) usedBy.set(p.userId, (usedBy.get(p.userId) ?? 0) + f.size);
    }
    const live = liveGamesByUser();
    const rows: AdminUserRow[] = users.map((u) => ({
      id: u.id,
      login: u.login,
      name: u.name,
      avatarUrl: u.avatarUrl,
      isAdmin: u.isAdmin,
      unlimited: u.unlimited,
      quizLimit: u.quizLimit,
      storageLimitMb: u.storageLimitMb,
      liveGameLimit: u.liveGameLimit,
      quizCount: u._count.quizzes,
      storageUsed: usedBy.get(u.id) ?? 0,
      liveGames: live.get(u.id) ?? 0,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt.toISOString(),
    }));
    const body: AdminUsersResponse = {
      users: rows,
      defaults: { quizLimit: config.freeQuizLimit, storageLimitMb: config.freeStorageMb, liveGameLimit: config.freeLiveGames },
    };
    res.json(body);
  }),
);

/** Change an account's limits or admin flag (null limit = the free default). */
const limitValue = z.number().int().min(0).max(1_000_000).nullable().optional();
const userSchema = z.object({
  isAdmin: z.boolean().optional(),
  unlimited: z.boolean().optional(),
  quizLimit: limitValue,
  storageLimitMb: limitValue,
  liveGameLimit: limitValue,
});
adminRouter.patch(
  "/users/:id",
  wrap(async (req, res) => {
    const parsed = userSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid limits" });
    const me = (await currentUser(req))!;
    if (req.params.id === me.id && parsed.data.isAdmin === false) {
      return res.status(400).json({ error: "You can't remove your own admin access. Ask another admin." });
    }
    const target = await prisma.user.findUnique({ where: { id: String(req.params.id) } });
    if (!target) return res.status(404).json({ error: "Account not found" });
    await prisma.user.update({ where: { id: target.id }, data: parsed.data });
    res.json({ ok: true });
  }),
);

/** Looks up an uploaded file by its id (the end of a /media/… address), e.g. from a copyright notice. */
adminRouter.get(
  "/media/:id",
  wrap(async (req, res) => {
    const m = await prisma.mediaFile.findUnique({
      where: { id: String(req.params.id) },
      include: { quiz: { select: { id: true, title: true, isPublic: true, owner: { select: { login: true } } } } },
    });
    if (!m) return res.status(404).json({ error: "No file with that address" });
    res.json({
      media: { id: m.id, originalName: m.originalName, mimeType: m.mimeType, size: m.size, url: mediaUrl(m.id)!, createdAt: m.createdAt.toISOString() },
      quiz: { id: m.quiz.id, title: m.quiz.title, isPublic: m.quiz.isPublic, owner: m.quiz.owner?.login ?? null },
    });
  }),
);

/** Removes a file from its quiz; the owner sees the reason in the editor. */
const removeSchema = z.object({ reason: z.string().trim().min(1, "Please give a reason for the owner").max(500) });
adminRouter.delete(
  "/media/:id",
  wrap(async (req, res) => {
    const parsed = removeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid reason" });
    const m = await prisma.mediaFile.findUnique({ where: { id: String(req.params.id) }, include: { quiz: true } });
    if (!m) return res.status(404).json({ error: "No file with that address" });
    await deleteMedia(m.quiz, m);
    await prisma.mediaRemoval.create({ data: { quizId: m.quizId, originalName: m.originalName, reason: parsed.data.reason } });
    log.info("admin.file_removed", { mediaId: m.id, quizId: m.quizId, reason: parsed.data.reason });
    res.status(204).end();
  }),
);
