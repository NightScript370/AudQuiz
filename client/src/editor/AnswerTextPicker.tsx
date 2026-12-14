// Picks an answer's text color from a gradient that holds only colors readable on that answer
// (4.5:1 or better), so an author can't choose text that's hard to read.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import Modal from "../components/Modal";
import { OPTION_LETTERS, OPTION_SHAPES } from "../lib";
import { useT } from "../i18n";
import { ANSWER_TEXT_CONTRAST, contrastRatio } from "../../../shared/types";

/** Named hues, for screen readers: the nearest one names the point. */
const HUES = [0, 25, 40, 55, 85, 130, 165, 185, 205, 230, 270, 320] as const;
export const HUE_KEYS = ["red", "orange", "amber", "yellow", "lime", "green", "teal", "cyan", "sky", "blue", "purple", "pink", "gray"] as const;
const SATURATION = 80;
/** Across: the hue circle up to here, then the last stretch fades to gray. */
const HUE_END = 0.86;
/** Down: from the readable edge toward white or black, this far for colors (gray goes all the way). */
const REACH = 0.7;
/** Canvas size; the browser stretches it smoothly. */
const W = 360;
const H = 160;
/** Arrow key steps, as fractions of the field. */
const STEP_X = 1 / 72;
const STEP_Y = 1 / 20;

function hslRgb(h: number, s: number, l: number): [number, number, number] {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as [number, number, number];
}
const hex = (c: number[]) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");

/** Hue and saturation at a point across the field (0–1). */
function column(x: number): [number, number] {
  if (x <= HUE_END) return [(x / HUE_END) * 360, SATURATION];
  return [0, SATURATION * (1 - (x - HUE_END) / (1 - HUE_END))];
}

/**
 * The field for one answer color. Across: hues, then gray. Down: from the readable shade
 * nearest the answer color (top) toward white or black (bottom). Every point passes 4.5:1.
 */
export function readableField(bg: string, side: "light" | "dark") {
  // All answers share one side (light or dark text), chosen for the whole set.
  const darkText = side === "dark";
  const end = darkText ? 0 : 100;
  const edges = new Map<number, number>();
  // The edge: the readable lightness closest to the answer color, for one column.
  const edge = (h: number, s: number) => {
    let ok = end;
    let bad = 100 - end;
    for (let i = 0; i < 18; i++) {
      const m = (ok + bad) / 2;
      if (contrastRatio(hex(hslRgb(h, s, m)), bg) >= ANSWER_TEXT_CONTRAST) ok = m;
      else bad = m;
    }
    return ok;
  };
  const rgbAt = (x: number, y: number) => {
    const col = Math.round(Math.min(1, Math.max(0, x)) * (W - 1));
    const [h, s] = column(col / (W - 1));
    let e = edges.get(col);
    if (e === undefined) edges.set(col, (e = edge(h, s)));
    const reach = REACH + (1 - REACH) * (1 - s / SATURATION);
    return hslRgb(h, s, e + (end - e) * reach * Math.min(1, Math.max(0, y)));
  };
  return { rgbAt, colorAt: (x: number, y: number) => hex(rgbAt(x, y)) };
}

/** The point whose color is nearest a stored pick, so the marker shows where it is. */
function nearest(field: ReturnType<typeof readableField>, color: string): [number, number] {
  const want = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  let best: [number, number] = [0, 0];
  let bestD = Infinity;
  for (let i = 0; i <= 120; i++)
    for (let j = 0; j <= 40; j++) {
      const c = field.rgbAt(i / 120, j / 40);
      const d = (c[0] - want[0]) ** 2 + (c[1] - want[1]) ** 2 + (c[2] - want[2]) ** 2;
      if (d < bestD) [bestD, best] = [d, [i / 120, j / 40]];
    }
  return best;
}

export default function AnswerTextPicker({ index, background, side, current, shown, onPick, onClose }: {
  index: number;
  background: string;
  /** Light or dark text, shared by every answer. */
  side: "light" | "dark";
  /** The author's pick, or null for automatic. */
  current: string | null;
  /** The text color now shown (automatic or the pick, made readable). */
  shown: string;
  onPick: (color: string | null) => void;
  onClose: () => void;
}) {
  const tr = useT();
  const f = tr.editor.fields;
  const letter = OPTION_LETTERS[index];
  const field = useMemo(() => readableField(background, side), [background, side]);
  // Even white (or black) falls short on this answer color.
  const noneReadable = contrastRatio(side === "light" ? "#ffffff" : "#000000", background) < ANSWER_TEXT_CONTRAST;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [point, setPoint] = useState<[number, number] | null>(() => (current ? nearest(field, current) : null));
  const rtl = document.documentElement.dir === "rtl";

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(W, H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const c = field.rgbAt(x / (W - 1), y / (H - 1));
        img.data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
      }
    ctx.putImageData(img, 0, 0);
  }, [field]);

  // A new answer color moves the pick to the same spot in the new field.
  // Not on opening, so just looking doesn't change a saved color.
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current) return void (opened.current = true);
    if (point) onPick(field.colorAt(point[0], point[1]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field]);

  // A ref as well as state, so quick key repeats each start from the latest point.
  const latest = useRef(point);
  const pick = (p: [number, number]) => {
    const next: [number, number] = [Math.min(1, Math.max(0, p[0])), Math.min(1, Math.max(0, p[1]))];
    latest.current = next;
    setPoint(next);
    onPick(field.colorAt(next[0], next[1]));
  };
  const fromPointer = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    pick([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
  };
  const keys = (e: KeyboardEvent) => {
    const step: Record<string, [number, number]> = { ArrowRight: [STEP_X, 0], ArrowLeft: [-STEP_X, 0], ArrowDown: [0, STEP_Y], ArrowUp: [0, -STEP_Y] };
    const d = step[e.key];
    if (!d) return;
    e.preventDefault();
    // The field is drawn left to right in every language; arrows follow the reading direction.
    const dx = rtl ? -d[0] : d[0];
    const [x, y] = latest.current ?? [0, 0];
    pick([x + dx, y + d[1]]);
  };

  const hueName = (x: number) => {
    const [h, s] = column(x);
    if (s < SATURATION / 2) return f.hues.gray;
    let best = 0;
    HUES.forEach((v, i) => {
      const dist = (a: number) => Math.min(Math.abs(a - h), 360 - Math.abs(a - h));
      if (dist(v) < dist(HUES[best])) best = i;
    });
    return f.hues[HUE_KEYS[best]];
  };
  const ratio = (Math.floor(contrastRatio(shown, background) * 10) / 10).toFixed(1);
  const valueText = point ? `${f.answerTextCell(hueName(point[0]), Math.round(point[1] * 100), 100)}, ${ratio}:1` : `${f.answerTextAuto}, ${ratio}:1`;

  return (
    <Modal onClose={onClose} labelledBy="answer-text-title" className="answer-text-dialog">
      <h2 id="answer-text-title" style={{ margin: 0 }}>{f.answerTextTitle(letter)}</h2>
      <p className="muted hint" style={{ margin: 0 }}>{f.answerTextHelp}</p>
      {noneReadable && <p className="inspector-warn" role="status" style={{ margin: 0 }}>⚠ {f.answerTextNone(side === "light")}</p>}
      <div className="answer-text-preview" style={{ background, color: shown }} aria-hidden="true">
        <span>{OPTION_SHAPES[index]}</span> <span>{letter}.</span> <span>{f.answerTextSample}</span>
      </div>
      <div className="answer-text-field">
        <canvas
          ref={canvas}
          width={W}
          height={H}
          tabIndex={0}
          role="slider"
          aria-label={f.answerTextTitle(letter)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={point ? Math.round(point[1] * 100) : 0}
          aria-valuetext={valueText}
          onKeyDown={keys}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            fromPointer(e);
          }}
          onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && fromPointer(e)}
        />
        {point && <span className="answer-text-marker" style={{ left: `${point[0] * 100}%`, top: `${point[1] * 100}%`, background: shown }} aria-hidden="true" />}
      </div>
      <div className="row">
        <button type="button" aria-pressed={!current} className={!current ? "primary" : ""} onClick={() => { latest.current = null; setPoint(null); onPick(null); }}>
          {f.answerTextAuto}
        </button>
        <span className="muted" aria-hidden="true">{ratio}:1</span>
        <div className="spacer" />
        <button type="button" onClick={onClose}>{tr.common.done}</button>
      </div>
    </Modal>
  );
}
