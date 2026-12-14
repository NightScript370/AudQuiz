import { segmentIndexAt, type SegmentInput } from "../../../shared/types";
import { tNow, type Messages } from "../i18n";

/**
 * Segments are ranges of the question list (start, count). These helpers keep the ranges
 * right while questions are added, removed and moved, so the rest of the editor can keep
 * working with a flat question list.
 */

export function newSegment(start: number, name: string): SegmentInput {
  return {
    name, description: "", mediaId: null, showIntro: true, start, count: 0,
    theme: null, music: null, transition: null, defaultTimeLimitSec: null,
    pointsMultiplier: 1, streaks: true, speedBonus: true, leaderboard: "every", eliminationAfter: null,
  };
}

/** A name not used by another segment yet ("Round 3"). */
export function nextSegmentName(segments: SegmentInput[]): string {
  for (let n = segments.length + 1; ; n++) {
    const name = tNow().editor.roundN(n);
    if (!segments.some((s) => s.name === name)) return name;
  }
}

export function segmentOf(segments: SegmentInput[], index: number): number {
  return segmentIndexAt(segments, index);
}

/** A question was inserted at `at`, inside segment `into` (or outside segments: null). */
export function afterInsert(segments: SegmentInput[], at: number, into: number | null): SegmentInput[] {
  return segments.map((s, i) => {
    if (i === into) return { ...s, count: s.count + 1 };
    // An empty segment listed before `into` at the same spot stays in front of it.
    const shift = into !== null && i < into ? s.start > at : s.start >= at;
    return shift ? { ...s, start: s.start + 1 } : s;
  });
}

/** The question at `at` was removed. */
export function afterRemove(segments: SegmentInput[], at: number): SegmentInput[] {
  return segments.map((s) => {
    if (s.count > 0 && at >= s.start && at < s.start + s.count) return { ...s, count: s.count - 1 };
    return s.start > at ? { ...s, start: s.start - 1 } : s;
  });
}

/** Where a question inserted into segment `into` at its end goes. */
export function segmentEnd(segments: SegmentInput[], into: number): number {
  return segments[into].start + segments[into].count;
}

/**
 * Moves question `from` to index `to` (an index in the list after removing it) and makes it
 * part of segment `into` (null = outside segments). `to` must lie inside or at an edge of `into`.
 */
export function moveQuestion<Q>(questions: Q[], segments: SegmentInput[], from: number, to: number, into: number | null) {
  const qs = questions.slice();
  const [q] = qs.splice(from, 1);
  qs.splice(to, 0, q);
  return { questions: qs, segments: afterInsert(afterRemove(segments, from), to, into) };
}

/**
 * Alt+↑/↓ and the ↑/↓ buttons: one step at a time. At a segment's edge the question first steps
 * out of the segment (or into the neighbouring one) without changing places; otherwise it swaps
 * with its neighbour. Returns null when it can't move.
 */
export function stepQuestion<Q>(questions: Q[], segments: SegmentInput[], i: number, dir: -1 | 1): { questions: Q[]; segments: SegmentInput[]; index: number } | null {
  const si = segmentOf(segments, i);
  const seg = segments[si];
  const set = (k: number, patch: Partial<SegmentInput>) => segments.map((s, n) => (n === k ? { ...s, ...patch } : s));
  if (dir === -1) {
    if (seg && i === seg.start) return { questions, segments: set(si, { start: seg.start + 1, count: seg.count - 1 }), index: i };
    if (!seg) {
      // Join the segment just above: an empty one sitting here, or the one ending right before.
      const empty = segments.findIndex((s) => s.count === 0 && s.start === i);
      if (empty >= 0) return { questions, segments: set(empty, { count: 1 }), index: i };
      const above = segmentOf(segments, i - 1);
      if (above >= 0) return { questions, segments: set(above, { count: segments[above].count + 1 }), index: i };
    }
    if (i === 0) return null;
  } else {
    if (seg && i === seg.start + seg.count - 1) return { questions, segments: set(si, { count: seg.count - 1 }), index: i };
    if (!seg) {
      const empty = segments.findIndex((s) => s.count === 0 && s.start === i + 1);
      if (empty >= 0) return { questions, segments: set(empty, { start: i, count: 1 }), index: i };
      const below = segmentOf(segments, i + 1);
      if (below >= 0 && segments[below].start === i + 1) return { questions, segments: set(below, { start: i, count: segments[below].count + 1 }), index: i };
    }
    if (i === questions.length - 1) return null;
  }
  return { ...moveQuestion(questions, segments, i, i + dir, si >= 0 ? si : null), index: i + dir };
}

/** Puts question `i` at the end of segment `into`, or (null) just after the segment it is in. */
export function moveIntoSegment<Q>(questions: Q[], segments: SegmentInput[], i: number, into: number | null) {
  const without = afterRemove(segments, i);
  const si = segmentOf(segments, i);
  const to = into !== null ? without[into].start + without[into].count : si >= 0 ? without[si].start + without[si].count : i;
  const qs = questions.slice();
  const [q] = qs.splice(i, 1);
  qs.splice(to, 0, q);
  return { questions: qs, segments: afterInsert(without, to, into), index: to };
}

/** Drops the questions not kept (e.g. blank ones when saving), fixing the ranges. */
export function keepQuestions<Q>(questions: Q[], segments: SegmentInput[], keep: (q: Q) => boolean) {
  let segs = segments;
  const out: Q[] = [];
  questions.forEach((q) => {
    if (keep(q)) out.push(q);
    else segs = afterRemove(segs, out.length); // earlier removals already shifted it to here
  });
  return { questions: out, segments: segs };
}

type Block<Q> = { seg: SegmentInput | null; questions: Q[] };

function toBlocks<Q>(questions: Q[], segments: SegmentInput[]): Block<Q>[] {
  const blocks: Block<Q>[] = [];
  let at = 0;
  for (const seg of segments) {
    for (; at < seg.start; at++) blocks.push({ seg: null, questions: [questions[at]] });
    blocks.push({ seg, questions: questions.slice(seg.start, seg.start + seg.count) });
    at = seg.start + seg.count;
  }
  for (; at < questions.length; at++) blocks.push({ seg: null, questions: [questions[at]] });
  return blocks;
}

function fromBlocks<Q>(blocks: Block<Q>[]) {
  const questions: Q[] = [];
  const segments: SegmentInput[] = [];
  for (const b of blocks) {
    if (b.seg) segments.push({ ...b.seg, start: questions.length, count: b.questions.length });
    questions.push(...b.questions);
  }
  return { questions, segments };
}

/** Moves a whole segment (with its questions) one step earlier or later, past a question or another segment. */
export function moveSegment<Q>(questions: Q[], segments: SegmentInput[], index: number, dir: -1 | 1) {
  const blocks = toBlocks(questions, segments);
  const at = blocks.findIndex((b) => b.seg === segments[index]);
  const to = at + dir;
  if (at < 0 || to < 0 || to >= blocks.length) return null;
  [blocks[at], blocks[to]] = [blocks[to], blocks[at]];
  const moved = blocks[to].seg;
  return { ...fromBlocks(blocks), index: blocks.filter((b) => b.seg).findIndex((b) => b.seg === moved) };
}

/** The segment's position among blocks: can it move earlier / later? */
export function segmentCanMove(questions: unknown[], segments: SegmentInput[], index: number): { up: boolean; down: boolean } {
  const blocks = toBlocks(questions, segments);
  const at = blocks.findIndex((b) => b.seg === segments[index]);
  return { up: at > 0, down: at >= 0 && at < blocks.length - 1 };
}

/** Removes a segment; its questions stay, outside segments. */
export function ungroup(segments: SegmentInput[], index: number): SegmentInput[] {
  return segments.filter((_, i) => i !== index);
}

/** Removes a segment together with its questions. */
export function removeWithQuestions<Q>(questions: Q[], segments: SegmentInput[], index: number) {
  const blocks = toBlocks(questions, segments).filter((b) => b.seg !== segments[index]);
  return fromBlocks(blocks);
}

/** What stops a segment from saving, or "". */
export function segmentProblem(t: Messages, s: SegmentInput): string {
  return s.name.trim() ? "" : t.editor.problems.segmentName;
}

