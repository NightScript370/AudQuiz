import { useState } from "react";
import { describeRule, mergeTheme, segmentIndexAt, type QuestionInput, type SegmentInput, type Theme } from "../../../shared/types";
import { segmentProblem } from "./segments";

/** A question nobody has started on: left out when saving. */
export function isBlankQuestion(q: QuestionInput): boolean {
  return !q.text.trim() && !q.mediaId && q.options.every((o) => !o.text.trim() && !o.mediaId);
}

/** What still stops a question from saving, or "" when it's fine (or blank, so it's skipped). */
export function questionProblem(q: QuestionInput): string {
  if (isBlankQuestion(q)) return "";
  if (!q.text.trim()) return "The question has no text";
  if (q.options.some((o) => !o.text.trim() && !o.mediaId)) return "An answer has no text or picture";
  if (!q.options.some((o) => o.isCorrect)) return "No answer is marked correct";
  return "";
}

/** Where a dragged question would land: index (before removal) and segment (null = outside segments). */
type Drop = { key: string; at: number; into: number | null; line: "before" | "after" };

/**
 * The question list: a small look-alike of each question in its own colors, grouped under
 * segment headers. Click to open, drag (or Alt+↑/↓) to reorder; drop on a header's lower half
 * to put a question at the start of that segment, on its upper half to put it just before.
 */
export function Rail({ questions, segments, quizTheme, royale, autoPoints, selected, selectedSeg, onSelect, onSelectSegment, onStep, onDrop, onAdd, onAddSegment, onAddToSegment }: {
  questions: QuestionInput[];
  segments: SegmentInput[];
  quizTheme: Theme;
  royale: boolean;
  /** Battle Royale automatic eliminations (when no segment has its own): question indexes they follow. */
  autoPoints: number[];
  selected: number;
  selectedSeg: number | null;
  onSelect: (i: number) => void;
  onSelectSegment: (i: number) => void;
  onStep: (i: number, dir: -1 | 1) => void;
  /** Moves question `from` to `to` (an index before removing it) inside segment `into`. */
  onDrop: (from: number, to: number, into: number | null) => void;
  onAdd: () => void;
  onAddSegment: () => void;
  onAddToSegment: (i: number) => void;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);

  const finish = () => {
    if (dragging !== null && drop) onDrop(dragging, drop.at, drop.into);
    setDragging(null);
    setDrop(null);
  };
  const target = (key: string, at: number, into: number | null, line: "before" | "after") => ({
    onDragOver: (e: React.DragEvent) => {
      if (dragging === null) return;
      e.preventDefault();
      setDrop({ key, at, into, line });
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      finish();
    },
  });
  const lineCls = (key: string) => (drop?.key === key && dragging !== null ? `drop-${drop.line}` : "");

  const header = (k: number) => {
    const seg = segments[k];
    const problem = segmentProblem(seg);
    const half = (e: React.DragEvent) => {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      return e.clientY > r.top + r.height / 2;
    };
    return (
      <li
        key={`seg-${k}`}
        className={`rail-seg ${lineCls(`seg-${k}`)}`}
        onDragOver={(e) => {
          if (dragging === null) return;
          e.preventDefault();
          const inside = half(e);
          setDrop({ key: `seg-${k}`, at: seg.start, into: inside ? k : null, line: inside ? "after" : "before" });
        }}
        onDrop={(e) => {
          e.preventDefault();
          finish();
        }}
      >
        <button
          type="button"
          className={`rail-seg-head ${selectedSeg === k ? "active" : ""}`}
          aria-current={selectedSeg === k ? "true" : undefined}
          title={problem || "Segment settings"}
          onClick={() => onSelectSegment(k)}
        >
          <span className="rail-seg-name">{seg.name || <em>Unnamed segment</em>}</span>
          <span className="rail-meta">
            <span>{seg.count} Q</span>
            {seg.showIntro && <span title="Shows a title screen">🎬</span>}
            {seg.pointsMultiplier > 1 && <span title="Points multiplier">×{seg.pointsMultiplier}</span>}
            {seg.leaderboard === "end" && <span title="Leaderboard only at the end of the segment">🏁</span>}
            {seg.theme && <span title="Has its own look">🎨</span>}
            {problem && <span className="rail-warn">⚠</span>}
          </span>
        </button>
        <button type="button" className="rail-seg-add" title={`Add a question to ${seg.name || "this segment"}`} aria-label={`Add a question to ${seg.name || "this segment"}`} onClick={() => onAddToSegment(k)}>＋</button>
        {seg.count === 0 && <div className="rail-seg-empty">Empty: drag questions here or press ＋</div>}
      </li>
    );
  };

  const segEliminates = segments.some((s) => s.eliminationAfter && s.count > 0);
  const rows: React.ReactNode[] = [];
  const headersAt = (p: number) => segments.forEach((sg, k) => sg.start === p && (sg.count > 0 || true) && rows.push(header(k)));
  questions.forEach((q, i) => {
    headersAt(i);
    const si = segmentIndexAt(segments, i);
    const seg = segments[si];
    const t = mergeTheme(mergeTheme(quizTheme, seg?.theme), q.theme);
    const problem = questionProblem(q);
    const key = `q-${i}`;
    rows.push(
      <li
        key={key}
        className={`rail-item ${seg ? "in-seg" : ""} ${lineCls(key)} ${dragging === i ? "dragging" : ""}`}
        draggable
        onDragStart={(e) => {
          setDragging(i);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(i));
        }}
        onDragOver={(e) => {
          if (dragging === null) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const after = e.clientY > r.top + r.height / 2;
          setDrop({ key, at: i + (after ? 1 : 0), into: si >= 0 ? si : null, line: after ? "after" : "before" });
        }}
        onDrop={(e) => {
          e.preventDefault();
          finish();
        }}
        onDragEnd={() => {
          setDragging(null);
          setDrop(null);
        }}
      >
        <button
          type="button"
          className={`rail-thumb ${selectedSeg === null && selected === i ? "active" : ""}`}
          aria-current={selectedSeg === null && selected === i ? "true" : undefined}
          aria-label={`Question ${i + 1}${seg ? ` (${seg.name})` : ""}: ${q.text || "untitled"}${problem ? ` (${problem})` : ""}`}
          title={problem || "Drag to reorder (or Alt+↑/↓)"}
          onClick={() => onSelect(i)}
          onKeyDown={(e) => {
            if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
            e.preventDefault();
            onStep(i, e.key === "ArrowUp" ? -1 : 1);
          }}
        >
          <span className="rail-num">{i + 1}</span>
          <span className="rail-mini" style={{ background: t.background, color: t.text, fontFamily: t.fontFamily }}>
            <span className="rail-q" style={{ background: t.surface }}>{q.text || <em>Untitled</em>}</span>
            <span className="rail-opts">
              {q.options.map((o, k) => (
                <span key={k} className={o.isCorrect ? "ok" : ""} style={{ background: t.optionColors[k] }} />
              ))}
            </span>
          </span>
          <span className="rail-meta">
            <span>⏱ {q.timeLimitSec}s</span>
            {q.mediaId && <span title="Has a picture or clip">🖼</span>}
            {q.theme && <span title="Has its own look">🎨</span>}
            {problem && <span className="rail-warn" title={problem}>⚠</span>}
          </span>
        </button>
      </li>,
    );
    // Battle Royale: where players get eliminated.
    if (royale && i < questions.length - 1) {
      const rule = segEliminates ? (seg && i === seg.start + seg.count - 1 ? seg.eliminationAfter : null) : null;
      if (rule) rows.push(<li key={`elim-${i}`} className="elim-divider" title={`End of ${seg!.name}`}>⚔ {describeRule(rule)}</li>);
      else if (!segEliminates && autoPoints.includes(i)) rows.push(<li key={`elim-${i}`} className="elim-divider" title="Automatic elimination">⚔ Elimination {autoPoints.indexOf(i) + 1}</li>);
    }
  });
  headersAt(questions.length);

  // Dropping below the last item puts the question at the end, outside segments.
  return (
    <nav className="rail" aria-label="Questions">
      <ol className="rail-list">
        {rows}
        <li className={`rail-end ${lineCls("end")}`} {...target("end", questions.length, null, "before")} />
      </ol>
      <div className="rail-adds">
        <button type="button" className="rail-add" onClick={onAdd}>＋ Question</button>
        <button type="button" className="rail-add" onClick={onAddSegment}>＋ Segment</button>
      </div>
    </nav>
  );
}
