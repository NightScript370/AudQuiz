import { useEffect } from "react";
import { litCandles, uploadedFontFamily, type Celebration as CelebrationConfig, type ProgressStyle, type SoloResult } from "../../../shared/types";
import { FallingLayerView } from "./Backdrop";
import { useT } from "../i18n";
import { mediaSrc as localSrc } from "../lib";

const loadedFonts = new Map<string, Promise<void>>();

/** Registers an uploaded font (a media file) under its CSS family name, once per page. */
export function useUploadedFont(mediaId: string | null | undefined) {
  useEffect(() => {
    if (!mediaId || loadedFonts.has(mediaId) || typeof FontFace === "undefined") return;
    const face = new FontFace(uploadedFontFamily(mediaId), `url(${localSrc(`/media/${encodeURIComponent(mediaId)}`)})`, { display: "swap" });
    const p = face.load().then(
      (f) => void document.fonts.add(f),
      () => void loadedFonts.delete(mediaId), // try again next time (e.g. a broken file was replaced)
    );
    loadedFonts.set(mediaId, p);
  }, [mediaId]);
}

/** Solo play's wrong answers on the question bar: red, and clearly darker than most bar colors (it reads without color too). */
const WRONG_COLOR = "#991b1b";

/**
 * The filled part of the question bar as hard color stops: in solo play each question gets its
 * own slice, red where it was answered wrong, the bar color otherwise (and for questions not
 * played yet, or voided).
 */
function fillBackground(color: string, filled: number, results: SoloResult[] | undefined): string {
  if (!results?.some((r, i) => i < filled && r === "wrong")) return color;
  const stops: string[] = [];
  let start = 0;
  for (let i = 1; i <= filled; i++) {
    const c = (k: number) => (results[k] === "wrong" ? WRONG_COLOR : color);
    if (i === filled || c(i) !== c(start)) {
      stops.push(`${c(start)} ${(start / filled) * 100}% ${(i / filled) * 100}%`);
      start = i;
    }
  }
  return `linear-gradient(to right, ${stops.join(", ")})`;
}

/** The "Question n / total" counter in the top bar, in the theme's style. `results`: solo play's answers so far. */
export function ProgressCounter({ style, index, total, results }: { style: ProgressStyle | null | undefined; index: number; total: number; results?: SoloResult[] }) {
  const t = useT();
  const right = results?.filter((r) => r === "right").length ?? 0;
  const wrong = results?.filter((r) => r === "wrong").length ?? 0;
  const label = t.play.questionOf(index + 1, total) + (results && right + wrong > 0 ? `, ${t.host.soloTally(right, wrong)}` : "");
  if (!style || style.kind === "text") return <span className="pill">{label}</span>;
  if (style.kind === "bar") {
    return (
      <span className="pill progress-bar-pill" role="img" aria-label={label}>
        <span className="progress-track" style={{ background: style.baseColor }}>
          <span className="progress-fill" style={{ width: `${((index + 1) / total) * 100}%`, background: fillBackground(style.color, index + 1, results) }} />
        </span>
        <span aria-hidden="true">{index + 1} / {total}</span>
      </span>
    );
  }
  return (
    <span className="pill progress-candles-pill" role="img" aria-label={label}>
      <Candles count={style.count} lit={litCandles(style.count, index, total)} helper={style.helper} color={style.color} baseColor={style.baseColor} />
      <span aria-hidden="true">{index + 1} / {total}</span>
    </span>
  );
}

/**
 * A row of candles on a holder, like a menorah. Candles light from the right, as on
 * Chanukah; the optional helper candle sits raised in the middle and is always lit.
 */
export function Candles({ count, lit, helper, color, baseColor }: { count: number; lit: number; helper: boolean; color: string; baseColor: string }) {
  const gap = 14;
  const slots = count + (helper ? 1 : 0);
  const width = slots * gap + 6;
  const mid = Math.floor(count / 2); // the helper goes after this many candles
  const items: { x: number; raised: boolean; on: boolean; key: string }[] = [];
  for (let i = 0; i < count; i++) {
    const slot = helper && i >= mid ? i + 1 : i;
    // Light from the right: candle i (left to right) is lit when it is among the last `lit`.
    items.push({ x: 3 + slot * gap + gap / 2, raised: false, on: i >= count - lit, key: `c${i}` });
  }
  if (helper) items.push({ x: 3 + mid * gap + gap / 2, raised: true, on: true, key: "helper" });
  return (
    <svg className="candles" viewBox={`0 0 ${width} 44`} height="2.1em" aria-hidden="true">
      <rect x={2} y={39} width={width - 4} height={3} rx={1.5} fill={baseColor} />
      <rect x={width / 2 - 1.5} y={39} width={3} height={5} fill={baseColor} />
      {items.map(({ x, raised, on, key }) => {
        const top = raised ? 12 : 18;
        return (
          <g key={key}>
            <rect x={x - 2.5} y={top} width={5} height={39 - top} rx={1} fill={baseColor} opacity={on ? 1 : 0.55} />
            {on && (
              <path
                className="candle-flame"
                style={{ transformOrigin: `${x}px ${top}px`, animationDelay: `${(x * 37) % 900}ms` }}
                d={`M${x},${top - 1} C${x - 3.4},${top - 1} ${x - 3},${top - 6} ${x},${top - 11} C${x + 3},${top - 6} ${x + 3.4},${top - 1} ${x},${top - 1}Z`}
                fill={color}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Pictures pouring down once over the final results. */
export function Celebration({ config }: { config: CelebrationConfig | null | undefined }) {
  if (!config || config.mediaIds.length === 0) return null;
  return (
    <div className="aq-backdrop aq-celebration" aria-hidden="true">
      <FallingLayerView
        layer={{ mediaIds: config.mediaIds, size: config.size, speed: config.speed, direction: "down", density: config.count, opacity: 1, tumble: config.tumble }}
        burst={{ count: config.count, durationSec: config.durationSec }}
      />
    </div>
  );
}
