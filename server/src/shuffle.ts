import crypto from "node:crypto";
import type { QuizFull, SavedOption, SavedQuestion, SavedSegment } from "../../shared/types";

/** Random integer in [0, n). Replaceable in tests. */
export type RandomInt = (n: number) => number;
const cryptoInt: RandomInt = (n) => crypto.randomInt(n);

/** Fisher–Yates shuffle into a new array. */
function shuffled<T>(items: readonly T[], rand: RandomInt): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Shuffles a question's answers; pinned answers stay where the creator put them. */
function shuffleOptions(options: SavedOption[], rand: RandomInt): SavedOption[] {
  const free = shuffled(options.filter((o) => !o.pinned), rand);
  return options.map((o) => (o.pinned ? o : free.shift()!));
}

/**
 * The order one game is played in: answers shuffled per question (when the question allows it),
 * questions shuffled within their segment, and segments shuffled among themselves, as the quiz asks.
 * Questions outside segments keep their place. A quiz without segments shuffles all its questions.
 * Done once per room, so the projector and every phone see the same order; a new game gets a new order.
 */
export function shuffleForGame(quiz: QuizFull, rand: RandomInt = cryptoInt): QuizFull {
  const questions = quiz.questions.map((q) => (q.shuffleAnswers ? { ...q, options: shuffleOptions(q.options, rand) } : q));
  if (quiz.segments.length === 0) {
    return { ...quiz, questions: quiz.shuffleQuestions ? shuffled(questions, rand) : questions };
  }

  // The quiz as blocks: a segment with its questions, or a single question outside segments.
  type Block = { seg: SavedSegment | null; questions: SavedQuestion[] };
  const blocks: Block[] = [];
  let at = 0;
  for (const seg of quiz.segments) {
    for (; at < seg.start; at++) blocks.push({ seg: null, questions: [questions[at]] });
    const own = questions.slice(seg.start, seg.start + seg.count);
    blocks.push({ seg, questions: quiz.shuffleQuestions ? shuffled(own, rand) : own });
    at = seg.start + seg.count;
  }
  for (; at < questions.length; at++) blocks.push({ seg: null, questions: [questions[at]] });

  // Segments trade places; loose questions stay in their slots.
  if (quiz.shuffleSegments) {
    const segBlocks = shuffled(blocks.filter((b) => b.seg), rand);
    for (let i = 0; i < blocks.length; i++) if (blocks[i].seg) blocks[i] = segBlocks.shift()!;
  }

  const outQuestions: SavedQuestion[] = [];
  const outSegments: SavedSegment[] = [];
  for (const b of blocks) {
    if (b.seg) outSegments.push({ ...b.seg, start: outQuestions.length, count: b.questions.length });
    outQuestions.push(...b.questions);
  }
  return { ...quiz, questions: outQuestions, segments: outSegments };
}
