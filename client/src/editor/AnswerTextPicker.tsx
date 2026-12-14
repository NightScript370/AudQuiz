// Picks an answer's text color from a grid that holds only colors readable on that answer
// (4.5:1 or better), so an author can't choose text that's hard to read.
import { useRef, useState, type KeyboardEvent } from "react";
import Modal from "../components/Modal";
import { OPTION_LETTERS, OPTION_SHAPES } from "../lib";
import { useT } from "../i18n";
import { ANSWER_TEXT_CONTRAST, contrastRatio } from "../../../shared/types";

/** Grid columns: hues (degrees), then a gray column for white/black-like text. */
const HUES = [0, 25, 40, 55, 85, 130, 165, 185, 205, 230, 270, 320] as const;
export const HUE_KEYS = ["red", "orange", "amber", "yellow", "lime", "green", "teal", "cyan", "sky", "blue", "purple", "pink", "gray"] as const;
const ROWS = 4;
const SATURATION = 80;

function hsl(h: number, s: number, l: number): string {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return "#" + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("");
}

/**
 * The grid for an answer color: one column per hue (plus gray), rows from the boldest readable
 * shade (nearest the answer color) toward the safest (nearest white or black).
 */
export function readableGrid(bg: string): string[][] {
  // Light answers take dark text, dark answers light text — the side with more room.
  const darkText = contrastRatio("#000000", bg) > contrastRatio("#ffffff", bg);
  const columns = [...HUES.map((h) => [h, SATURATION]), [0, 0]] as const;
  return columns.map(([h, s]) => {
    const passing: number[] = [];
    for (let l = 0; l <= 100; l++) if (contrastRatio(hsl(h, s, l), bg) >= ANSWER_TEXT_CONTRAST) passing.push(l);
    const ok = passing.filter((l) => (darkText ? l < 50 : l > 50));
    // The edge: the readable shade closest to the answer color.
    const edge = ok.length ? (darkText ? Math.max(...ok) : Math.min(...ok)) : darkText ? 0 : 100;
    const end = darkText ? 0 : 100;
    // Stop short of pure black/white so the rows stay distinct; the gray column reaches the end.
    const reach = s === 0 ? 1 : 0.7;
    return Array.from({ length: ROWS }, (_, r) => hsl(h, s, Math.round(edge + (end - edge) * reach * (r / (ROWS - 1)))));
  });
}

export default function AnswerTextPicker({ index, background, current, shown, onPick, onClose }: {
  index: number;
  background: string;
  /** The author's pick, or null for automatic. */
  current: string | null;
  /** The text color now shown (automatic or the pick, made readable). */
  shown: string;
  onPick: (color: string | null) => void;
  onClose: () => void;
}) {
  const tr = useT();
  const f = tr.editor.fields;
  const grid = readableGrid(background);
  const letter = OPTION_LETTERS[index];
  const picked = current?.toLowerCase() ?? null;
  // The cell that holds the arrow keys' place: the picked one, else the top-left.
  const at = (() => {
    for (let c = 0; c < grid.length; c++) for (let r = 0; r < ROWS; r++) if (grid[c][r] === picked) return [c, r];
    return [0, 0];
  })();
  const [focus, setFocus] = useState<[number, number]>(at as [number, number]);
  const box = useRef<HTMLDivElement>(null);

  const move = (e: KeyboardEvent) => {
    const step: Record<string, [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };
    let d = step[e.key];
    if (!d) return;
    e.preventDefault();
    if (document.documentElement.dir === "rtl" && d[1] === 0) d = [-d[0], 0];
    const next: [number, number] = [(focus[0] + d[0] + grid.length) % grid.length, Math.max(0, Math.min(ROWS - 1, focus[1] + d[1]))];
    setFocus(next);
    onPick(grid[next[0]][next[1]]);
    box.current?.querySelector<HTMLElement>(`[data-cell="${next[0]}-${next[1]}"]`)?.focus();
  };

  return (
    <Modal onClose={onClose} labelledBy="answer-text-title" className="answer-text-dialog">
      <h2 id="answer-text-title" style={{ margin: 0 }}>{f.answerTextTitle(letter)}</h2>
      <p className="muted hint" style={{ margin: 0 }}>{f.answerTextHelp}</p>
      <div className="answer-text-preview" style={{ background, color: shown }} aria-hidden="true">
        <span>{OPTION_SHAPES[index]}</span> <span>{letter}.</span> <span>{f.answerTextSample}</span>
      </div>
      <div ref={box} className="answer-text-grid" role="radiogroup" aria-label={f.answerTextTitle(letter)} onKeyDown={move}>
        {Array.from({ length: ROWS }, (_, r) =>
          grid.map((col, c) => {
            const color = col[r];
            const checked = picked === color;
            const tabbable = focus[0] === c && focus[1] === r;
            return (
              <button
                key={`${c}-${r}`}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={f.answerTextCell(f.hues[HUE_KEYS[c]], r + 1, ROWS)}
                data-cell={`${c}-${r}`}
                tabIndex={tabbable ? 0 : -1}
                className={checked ? "checked" : ""}
                style={{ background: color, gridColumn: c + 1, gridRow: r + 1 }}
                onClick={() => {
                  setFocus([c, r]);
                  onPick(color);
                }}
              />
            );
          }),
        )}
      </div>
      <div className="row">
        <button type="button" aria-pressed={picked === null} className={picked === null ? "primary" : ""} onClick={() => onPick(null)}>
          {f.answerTextAuto}
        </button>
        <div className="spacer" />
        <button type="button" onClick={onClose}>{tr.common.done}</button>
      </div>
    </Modal>
  );
}
