import { Fragment, useState } from "react";
import { describeRule, mergeTheme, type QuestionInput, type Theme } from "../../../shared/types";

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

/**
 * The question list: a small look-alike of each question in its own colors. Click to
 * open, drag (or Alt+↑/↓) to reorder.
 */
export function Rail({ questions, quizTheme, royale, selected, onSelect, onMove, onAdd }: {
  questions: QuestionInput[];
  quizTheme: Theme;
  royale: boolean;
  selected: number;
  onSelect: (i: number) => void;
  /** Moves question `from` so it ends up at index `to`. */
  onMove: (from: number, to: number) => void;
  onAdd: () => void;
}) {
  const [dragging, setDragging] = useState<number | null>(null);
  const [drop, setDrop] = useState<{ index: number; after: boolean } | null>(null);

  const finishDrop = () => {
    if (dragging !== null && drop) {
      let to = drop.index + (drop.after ? 1 : 0);
      if (to > dragging) to -= 1;
      if (to !== dragging) onMove(dragging, to);
    }
    setDragging(null);
    setDrop(null);
  };

  return (
    <nav className="rail" aria-label="Questions">
      <ol className="rail-list">
        {questions.map((q, i) => {
          const t = mergeTheme(quizTheme, q.theme);
          const problem = questionProblem(q);
          const dropCls = drop?.index === i && dragging !== null ? (drop.after ? "drop-after" : "drop-before") : "";
          return (
            <Fragment key={i}>
              <li
                className={`rail-item ${dropCls} ${dragging === i ? "dragging" : ""}`}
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
                  setDrop({ index: i, after: e.clientY > r.top + r.height / 2 });
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  finishDrop();
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setDrop(null);
                }}
              >
                <button
                  type="button"
                  className={`rail-thumb ${selected === i ? "active" : ""}`}
                  aria-current={selected === i ? "true" : undefined}
                  aria-label={`Question ${i + 1}: ${q.text || "untitled"}${problem ? ` (${problem})` : ""}`}
                  title={problem || "Drag to reorder (or Alt+↑/↓)"}
                  onClick={() => onSelect(i)}
                  onKeyDown={(e) => {
                    if (!e.altKey) return;
                    const to = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : null;
                    if (to === null || to < 0 || to >= questions.length) return;
                    e.preventDefault();
                    onMove(i, to);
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
              </li>
              {royale && q.eliminationAfter && i < questions.length - 1 && (
                <li className="elim-divider" title="End of group">⚔ {describeRule(q.eliminationAfter)}</li>
              )}
            </Fragment>
          );
        })}
      </ol>
      <button type="button" className="rail-add" onClick={onAdd}>＋ Add question</button>
    </nav>
  );
}
