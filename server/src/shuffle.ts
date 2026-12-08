import crypto from "node:crypto";
import type { QuizFull, SavedOption, SavedQuestion } from "../../shared/types";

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
 * Shuffles questions within one group. In Battle Royale the elimination belongs to the group's last slot,
 * not to a particular question, so the rule (and the elimination music that goes with it) moves to
 * whichever question ends up last.
 */
function shuffleGroup(group: SavedQuestion[], rand: RandomInt): SavedQuestion[] {
  const last = group[group.length - 1];
  const rule = last.eliminationAfter;
  const eliminationMusic = last.music?.elimination;
  const stripped = group.map((q) => {
    if (q !== last) return q;
    const music = q.music ? { ...q.music } : null;
    if (music) delete music.elimination;
    return { ...q, eliminationAfter: null, music };
  });
  const out = shuffled(stripped, rand);
  const end = out[out.length - 1];
  out[out.length - 1] = {
    ...end,
    eliminationAfter: rule,
    music: eliminationMusic ? { ...(end.music ?? {}), elimination: eliminationMusic } : end.music,
  };
  return out;
}

/**
 * The order one game is played in: answers shuffled per question (when the question allows it),
 * and questions shuffled when the quiz asks for it. Done once per room, so the projector and every
 * phone see the same order; a new game gets a new order.
 */
export function shuffleForGame(quiz: QuizFull, rand: RandomInt = cryptoInt): QuizFull {
  let questions = quiz.questions.map((q) => (q.shuffleAnswers ? { ...q, options: shuffleOptions(q.options, rand) } : q));

  if (quiz.shuffleQuestions) {
    if (quiz.mode === "battle_royale") {
      // Groups end at each question with an elimination; the questions after the last one form a final group.
      const groups: SavedQuestion[][] = [[]];
      for (const q of questions) {
        groups[groups.length - 1].push(q);
        if (q.eliminationAfter) groups.push([]);
      }
      questions = groups.filter((g) => g.length > 0).flatMap((g) => shuffleGroup(g, rand));
    } else {
      questions = shuffled(questions, rand);
    }
  }
  return { ...quiz, questions };
}
