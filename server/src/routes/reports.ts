// Saved game results ("reports"): anonymous stats of finished games hosted while signed in.
// Seen by the host and by the quiz's owner; deleted REPORT_RETENTION_DAYS after the game.
import { Router, type Request, type Response, type NextFunction } from "express";
import type { GameReport as Row, User } from "@prisma/client";
import { prisma } from "../db";
import { currentUser } from "../auth";
import { msg } from "../../../shared/messages";
import type { Room } from "../rooms";
import { log } from "../log";
import {
  REPORT_RETENTION_DAYS,
  type GameReport,
  type GameReportData,
  type QuizMode,
  type QuizReports,
  type ReportSummary,
} from "../../../shared/types";

const DAY = 86_400_000;

/** Share of right answers across the questions that weren't voided; null when nobody answered. */
export function correctRateOf(data: GameReportData): number | null {
  const qs = data.questions.filter((q) => !q.voided);
  const players = qs.reduce((n, q) => n + q.players, 0);
  return players ? qs.reduce((n, q) => n + q.correct, 0) / players : null;
}

/** Saves a finished game's report in the host's account; returns its id. */
export async function saveReport(room: Room, hostId: string, quizId: string): Promise<string> {
  const data = room.report();
  const row = await prisma.gameReport.create({
    data: {
      quizId: (await prisma.quiz.findUnique({ where: { id: quizId }, select: { id: true } })) ? quizId : null,
      hostId,
      quizTitle: room.quiz.title,
      mode: room.quiz.mode,
      playedAt: new Date(room.startedAt ?? Date.now()),
      playerCount: data.scores.players,
      questionCount: data.questions.length,
      correctRate: correctRateOf(data),
      data: data as any,
    },
  });
  return row.id;
}

/** Deletes reports older than the retention period. */
export async function deleteOldReports() {
  const gone = await prisma.gameReport.deleteMany({ where: { playedAt: { lt: new Date(Date.now() - REPORT_RETENTION_DAYS * DAY) } } });
  if (gone.count) log.info("reports.deleted_old", { count: gone.count, olderThanDays: REPORT_RETENTION_DAYS });
}

/** Reports this account may see: games it hosted, and games played with its quizzes. */
const visibleTo = (user: User) => ({ OR: [{ hostId: user.id }, { quiz: { ownerId: user.id } }] });

function summaryOf(r: Pick<Row, "id" | "quizId" | "quizTitle" | "mode" | "playedAt" | "playerCount" | "questionCount" | "hostId" | "correctRate">, user: User): ReportSummary {
  return {
    id: r.id,
    quizId: r.quizId,
    quizTitle: r.quizTitle,
    mode: r.mode as QuizMode,
    playedAt: r.playedAt.toISOString(),
    playerCount: r.playerCount,
    questionCount: r.questionCount,
    hostedByYou: r.hostId === user.id,
    correctRate: r.correctRate,
  };
}

export const reportsRouter = Router();

type Handler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => fn(req, res, next).catch(next);

async function requireUser(req: Request, res: Response) {
  const user = await currentUser(req);
  if (!user) res.status(401).json(msg("signInForReports"));
  return user;
}

/** Every report this account may see, newest first. */
reportsRouter.get(
  "/",
  wrap(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const rows = await prisma.gameReport.findMany({ where: visibleTo(user), orderBy: { playedAt: "desc" }, take: 500, omit: { data: true } });
    res.json(rows.map((r) => summaryOf(r, user)));
  }),
);

/** One quiz's reports (those this account may see), and its hardest questions across them. */
reportsRouter.get(
  "/quiz/:quizId",
  wrap(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const rows = await prisma.gameReport.findMany({
      where: { AND: [visibleTo(user), { quizId: String(req.params.quizId) }] },
      orderBy: { playedAt: "desc" },
      take: 500,
    });
    // Questions are matched by their text (they get new ids whenever the quiz is saved).
    const byText = new Map<string, { text: string; games: number; correct: number; players: number }>();
    for (const r of rows) {
      for (const q of (r.data as unknown as GameReportData).questions) {
        if (q.voided) continue;
        const e = byText.get(q.text) ?? { text: q.text, games: 0, correct: 0, players: 0 };
        e.games++;
        e.correct += q.correct;
        e.players += q.players;
        byText.set(q.text, e);
      }
    }
    const hardest = [...byText.values()]
      .filter((e) => e.players > 0)
      .sort((a, b) => a.correct / a.players - b.correct / b.players)
      .slice(0, 5)
      .map(({ text, games, correct, players }) => ({ text, games, players, correct }));
    const body: QuizReports = { reports: rows.map((r) => summaryOf(r, user)), hardest };
    res.json(body);
  }),
);

reportsRouter.get(
  "/:id",
  wrap(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const r = await prisma.gameReport.findFirst({ where: { AND: [visibleTo(user), { id: String(req.params.id) }] } });
    if (!r) return res.status(404).json(msg("reportNotFound", { days: REPORT_RETENTION_DAYS }));
    const body: GameReport = {
      ...summaryOf(r, user),
      data: r.data as unknown as GameReportData,
      expiresAt: new Date(r.playedAt.getTime() + REPORT_RETENTION_DAYS * DAY).toISOString(),
    };
    res.json(body);
  }),
);

/** The host, or the quiz's owner, may delete a report. */
reportsRouter.delete(
  "/:id",
  wrap(async (req, res) => {
    const user = await requireUser(req, res);
    if (!user) return;
    const gone = await prisma.gameReport.deleteMany({ where: { AND: [visibleTo(user), { id: String(req.params.id) }] } });
    if (!gone.count) return res.status(404).json(msg("reportNotFound", { days: REPORT_RETENTION_DAYS }));
    res.status(204).end();
  }),
);
