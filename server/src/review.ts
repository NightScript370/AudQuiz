// Reviewing public quizzes: a quiz marked public is listed only once an admin approves it, and
// a save that changes an approved (or rejected) quiz's content sends it back for review.
import crypto from "node:crypto";
import { prisma, quizInclude, toQuizFull } from "./db";
import { badWords } from "./wordFilter";
import { mascotLines, scriptLines, type QuizFull, type QuizReview, type ReviewStatus, type ThemeOverride } from "../../shared/types";
import { log } from "./log";

/** Keys left out of the content hash: ids are new on every save, timestamps change anyway, and players never see editor notes. */
const VOLATILE = new Set(["id", "createdAt", "updatedAt", "isPublic", "singleHintDismissed"]);

/** SHA-256 of what players and hosts would see (the same content always gives the same hash). */
export function contentHash(quiz: QuizFull): string {
  const json = JSON.stringify(quiz, (key, value) => (VOLATILE.has(key) ? undefined : value));
  return crypto.createHash("sha256").update(json).digest("hex");
}

/** Bad words in the quiz's text, with where they are (for the admin's review list). */
export function quizFlags(quiz: QuizFull): { where: string; words: string[] }[] {
  const out: { where: string; words: string[] }[] = [];
  const check = (where: string, text: string | null | undefined) => {
    const words = text ? badWords(text) : [];
    if (words.length) out.push({ where, words });
  };
  check("Title", quiz.title);
  check("Description", quiz.description);
  check("Lobby message", quiz.theme.lobby?.message);
  const mascot = (where: string, theme: ThemeOverride | null) =>
    check(`${where} mascot`, mascotLines(theme?.mascot).flatMap((v) => v.lines).join("\n"));
  const characters = (where: string, theme: ThemeOverride | null) => check(`${where} background characters`, theme?.backdrop?.pattern?.chars);
  mascot("Quiz", quiz.theme);
  characters("Quiz", quiz.theme);
  quiz.looks?.forEach((l, i) => {
    check(`Segment look ${i + 1} name`, l.name);
    characters(`Segment look ${i + 1}`, l.theme);
  });
  quiz.segments.forEach((s, i) => {
    check(`Segment ${i + 1} name`, s.name);
    check(`Segment ${i + 1} description`, s.description);
    mascot(`Segment ${i + 1}`, s.theme);
    characters(`Segment ${i + 1}`, s.theme);
  });
  quiz.questions.forEach((q, i) => {
    check(`Question ${i + 1}`, q.text);
    mascot(`Question ${i + 1}`, q.theme);
    characters(`Question ${i + 1}`, q.theme);
    q.options.forEach((o, j) => {
      check(`Question ${i + 1}, answer ${j + 1}`, o.text);
      check(`Question ${i + 1}, answer ${j + 1} mascot`, scriptLines(o.mascot).flat().join("\n"));
    });
  });
  return out;
}

export const asStatus = (s: string): ReviewStatus => (s === "approved" || s === "rejected" ? s : "pending");

export const reviewOf = (q: { reviewStatus: string; reviewNote: string }): QuizReview => ({ status: asStatus(q.reviewStatus), note: q.reviewNote });

/**
 * After a save: stores the new content hash, and sends the quiz back for review when its content
 * differs from what the admin last reviewed.
 */
export async function afterSave(quizId: string): Promise<QuizFull> {
  const row = await prisma.quiz.findUniqueOrThrow({ where: { id: quizId }, include: quizInclude });
  const full = toQuizFull(row);
  const hash = contentHash(full);
  const changed = hash !== row.reviewedHash;
  await prisma.quiz.update({
    where: { id: quizId },
    data: { contentHash: hash, ...(changed && row.reviewStatus !== "pending" ? { reviewStatus: "pending", reviewNote: "" } : {}) },
  });
  return full;
}

/** At startup: fills in content hashes missing since the migration (public quizzes from before reviews count as approved as they are). */
export async function backfillContentHashes() {
  const ids = await prisma.quiz.findMany({ where: { contentHash: null }, select: { id: true } });
  for (const { id } of ids) {
    const row = await prisma.quiz.findUnique({ where: { id }, include: quizInclude });
    if (!row) continue;
    const hash = contentHash(toQuizFull(row));
    await prisma.quiz.update({
      where: { id },
      data: { contentHash: hash, ...(row.reviewStatus !== "pending" && !row.reviewedHash ? { reviewedHash: hash } : {}) },
    });
  }
  if (ids.length) log.info("review.hashes_stored", { quizzes: ids.length });
}
