import { useEffect, useMemo, useRef, useState } from "react";
import { mediaSrc as localSrc } from "../lib";
import { patternTokens, type Backdrop as BackdropConfig, FallingLayer, PatternDirection, PatternLayer } from "../../../shared/types";

/** Uploaded media is served at /media/<id> (same origin as the app). */
const mediaSrc = (id: string) => localSrc(`/media/${id}`);

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Animated background for the projector: a scrolling pattern layer and a falling-objects layer. */
export default function Backdrop({ backdrop }: { backdrop: BackdropConfig | null | undefined }) {
  if (!backdrop || (!backdrop.pattern && !backdrop.falling)) return null;
  return (
    <div className="aq-backdrop" aria-hidden="true">
      {backdrop.pattern && <PatternLayerView key={JSON.stringify(backdrop.pattern)} layer={backdrop.pattern} />}
      {backdrop.falling && backdrop.falling.mediaIds.length > 0 && <FallingLayerView layer={backdrop.falling} />}
    </div>
  );
}

// ---------------- pattern ----------------

const safeColor = (c: string) => (/^#[0-9a-f]{3,8}$/i.test(c) ? c : "#ffffff");

const ROWS = 3;
/** Falling characters of your own: how many rows and columns a tile needs to hold each at least once. */
const charGrid = (chars: string | undefined) => (chars?.trim() ? Math.max(ROWS, Math.ceil(Math.sqrt(patternTokens(chars).length))) : ROWS);

/** The author's characters scattered over a tile, in an order that is the same each time so the tile repeats seamlessly. */
function charCells(chars: string, s: number): string {
  const tokens = patternTokens(chars);
  const n = charGrid(chars), cell = s / n;
  const cells = Array.from({ length: n * n }, (_, i) => tokens[i % tokens.length]);
  let seed = 7;
  for (let i = cells.length - 1; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }
  const escape = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return cells.map((t, i) => {
    // A word is made smaller to stay inside its cell (a monospace letter is about 0.6 of its size wide).
    const size = Math.min(0.62, 1.5 / Math.max(1, Array.from(t).length)) * cell;
    return `<text x="${((i % n) + 0.5) * cell}" y="${(Math.floor(i / n) + 0.5) * cell}" font-family="ui-monospace,Consolas,monospace" font-size="${size.toFixed(1)}" stroke="none" text-anchor="middle" dominant-baseline="central">${escape(t)}</text>`;
  }).join("");
}

/** One seamless tile of the pattern, as an SVG data URL. */
function patternTile(kind: Exclude<PatternLayer["kind"], "image">, s: number, color: string, chars?: string): string {
  const flame = (cx: number, base: number, hgt: number, delay: number) => {
    // Outer flame (translucent) with a curled tip, and a solid inner core: reads as fire, not a drop.
    const w = hgt * 0.34;
    const outer = `M${cx},${base} C${cx - w},${base} ${cx - w * 1.1},${base - hgt * 0.5} ${cx - w * 0.15},${base - hgt * 0.78} C${cx + w * 0.05},${base - hgt * 0.88} ${cx - w * 0.1},${base - hgt * 0.95} ${cx + w * 0.12},${base - hgt} C${cx + w * 1.05},${base - hgt * 0.6} ${cx + w},${base} ${cx},${base}Z`;
    const cw = w * 0.5, ch = hgt * 0.55;
    const core = `M${cx},${base - hgt * 0.04} C${cx - cw},${base - hgt * 0.04} ${cx - cw},${base - ch * 0.6} ${cx},${base - ch} C${cx + cw},${base - ch * 0.6} ${cx + cw},${base - hgt * 0.04} ${cx},${base - hgt * 0.04}Z`;
    // SMIL keeps animating inside a background image, so each flame sways and flickers on its own.
    const sway = `<animateTransform attributeName="transform" type="rotate" values="-5 ${cx} ${base};5 ${cx} ${base};-5 ${cx} ${base}" dur="${1.6 + delay}s" begin="-${delay}s" repeatCount="indefinite"/>`;
    return `<g>${sway}<path d="${outer}" fill-opacity="0.55"><animate attributeName="fill-opacity" values="0.55;0.35;0.6;0.45;0.55" dur="${0.9 + delay}s" repeatCount="indefinite"/></path><path d="${core}"/></g>`;
  };
  const star = (cx: number, cy: number, r: number) => {
    const tri = (rot: number) => [0, 1, 2].map((i) => {
      const a = rot + (i * 2 * Math.PI) / 3;
      return `${(cx + r * Math.sin(a)).toFixed(2)},${(cy - r * Math.cos(a)).toFixed(2)}`;
    }).join(" ");
    return `<polygon points="${tri(0)}" fill="none" stroke-width="${r * 0.14}" stroke-linejoin="round"/><polygon points="${tri(Math.PI)}" fill="none" stroke-width="${r * 0.14}" stroke-linejoin="round"/>`;
  };
  const fivePoint = (cx: number, cy: number, r: number) => {
    const points = Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 5, d = i % 2 ? r * 0.45 : r;
      return `${(cx + d * Math.sin(a)).toFixed(2)},${(cy - d * Math.cos(a)).toFixed(2)}`;
    }).join(" ");
    return `<polygon points="${points}" stroke="none"/>`;
  };
  // A scattered grid of 0s and 1s; fixed per tile (not random each render) so the tile still repeats seamlessly.
  const binary = (() => {
    if (chars?.trim()) return charCells(chars, s);
    const bits = [1, 0, 1, 1, 0, 0, 1, 0, 0, 1, 1, 0];
    const cols = 3, rows = 3;
    let out = "";
    for (let col = 0; col < cols; col++) {
      for (let row = 0; row < rows; row++) {
        const x = (col + 0.5) * (s / cols);
        const y = (row + 0.5) * (s / rows);
        out += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-family="ui-monospace,'JetBrains Mono',monospace" font-size="${(s / rows * 0.62).toFixed(1)}" text-anchor="middle" dominant-baseline="central">${bits[(col * rows + row) % bits.length]}</text>`;
      }
    }
    return out;
  })();
  const c = safeColor(color);
  const h = s / 2;
  const shapes: Record<typeof kind, string> = {
    // Diagonal bands: colored where (x + y) mod s < s/2.
    stripes: `<polygon points="0,0 ${h},0 0,${h}"/><polygon points="${s},0 ${s},${h} ${h},${s} 0,${s}"/>`,
    squares: `<rect width="${h}" height="${h}"/><rect x="${h}" y="${h}" width="${h}" height="${h}"/>`,
    diamonds: `<polygon points="${h},${s * 0.12} ${s * 0.88},${h} ${h},${s * 0.88} ${s * 0.12},${h}"/>`,
    dots: `<circle cx="${h}" cy="${h}" r="${s * 0.18}"/>`,
    stars: star(s * 0.25, s * 0.27, s * 0.16) + star(s * 0.75, s * 0.77, s * 0.16),
    fivePointStars: fivePoint(s * 0.25, s * 0.27, s * 0.18) + fivePoint(s * 0.75, s * 0.77, s * 0.12),
    flames: flame(s * 0.25, s * 0.45, s * 0.34, 0) + flame(s * 0.75, s * 0.95, s * 0.34, 0.5),
    matrix: binary,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><g fill="${c}" stroke="${c}">${shapes[kind]}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const DIR: Record<PatternDirection, [number, number]> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
  "up-left": [-1, -1], "up-right": [1, -1], "down-left": [-1, 1], "down-right": [1, 1],
};

function PatternLayerView({ layer }: { layer: PatternLayer }) {
  const ref = useRef<HTMLDivElement>(null);
  // More characters make a bigger tile, not smaller characters.
  const w = layer.kind === "matrix" ? (layer.size * charGrid(layer.chars)) / ROWS : layer.size;
  // Picture tiles keep the picture's aspect ratio; the height is known once it loads.
  const [tileH, setTileH] = useState<number | null>(layer.kind === "image" ? null : w);
  useEffect(() => {
    if (layer.kind !== "image" || !layer.mediaId) return;
    const img = new Image();
    img.onload = () => setTileH(img.naturalWidth ? (w * img.naturalHeight) / img.naturalWidth : w);
    img.src = mediaSrc(layer.mediaId);
  }, [layer.kind, layer.mediaId, w]);

  // Scroll by exactly one tile, forever: seamless because the pattern repeats every tile.
  useEffect(() => {
    const el = ref.current;
    if (!el || tileH == null || layer.speed <= 0 || prefersReducedMotion()) return;
    const [dx, dy] = DIR[layer.direction];
    const x = dx * w, y = dy * tileH;
    const duration = (Math.hypot(x, y) / layer.speed) * 1000;
    const anim = el.animate([{ transform: "translate(0, 0)" }, { transform: `translate(${x}px, ${y}px)` }], { duration, iterations: Infinity });
    return () => anim.cancel();
  }, [layer.direction, layer.speed, w, tileH]);

  if (tileH == null) return null;
  if (layer.kind === "image" && !layer.mediaId) return null;
  const image = layer.kind === "image" ? `url("${mediaSrc(layer.mediaId!)}")` : patternTile(layer.kind, w, layer.color, layer.chars);
  const pad = Math.max(w, tileH);
  return (
    <div
      ref={ref}
      className="aq-pattern"
      style={{
        inset: -pad,
        backgroundImage: image,
        backgroundSize: `${w}px ${tileH}px`,
        backgroundPosition: `${pad}px ${pad}px`,
        opacity: layer.opacity,
      }}
    />
  );
}

// ---------------- falling objects ----------------

interface Flake {
  img: number;
  x: number;
  y: number;
  size: number;
  speed: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  rot: number;
  spin: number;
  /** Tumbling in 3D (coin/leaf flip): angle, speed and the tilt of the axis it turns around. */
  tumble: { angle: number; speed: number; axis: number } | null;
}

/**
 * Pictures drifting across the canvas. Normally they keep coming (each one re-enters when it leaves);
 * with `burst`, `burst.count` of them are released over `burst.durationSec` and fall through once.
 */
export function FallingLayerView({ layer, burst }: { layer: FallingLayer; burst?: { count: number; durationSec: number } }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const idsKey = layer.mediaIds.join(",");
  const images = useMemo(
    () => layer.mediaIds.map((id) => Object.assign(new Image(), { src: mediaSrc(id) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [idsKey],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = prefersReducedMotion();
    let width = 0, height = 0;
    const resize = () => {
      // offsetWidth/Height ignore CSS zoom, so the editor's half-size preview draws at half size too.
      width = canvas.offsetWidth;
      height = canvas.offsetHeight;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const down = layer.direction === "down";
    const tumbleShare = layer.tumble ?? 0;
    const spawn = (anywhere: boolean): Flake => {
      const size = layer.size * (0.7 + Math.random() * 0.6);
      return {
        img: Math.floor(Math.random() * images.length),
        x: Math.random() * width,
        y: anywhere ? Math.random() * height : down ? -size : height + size,
        size,
        speed: layer.speed * (0.7 + Math.random() * 0.6),
        swayAmp: size * (0.3 + Math.random() * 0.7),
        swayFreq: 0.4 + Math.random() * 0.8,
        phase: Math.random() * Math.PI * 2,
        rot: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 1.2,
        tumble: Math.random() * 100 < tumbleShare
          ? {
              angle: Math.random() * Math.PI * 2,
              speed: (1.5 + Math.random() * 2.5) * (Math.random() < 0.5 ? -1 : 1),
              axis: (Math.random() - 0.5) * Math.PI, // anywhere from horizontal to vertical
            }
          : null,
      };
    };
    const flakes = burst
      ? Array.from({ length: burst.count }, () => {
          const f = spawn(false);
          f.y -= Math.random() * f.speed * burst.durationSec; // staggered above the top: released over the duration
          return f;
        })
      : Array.from({ length: layer.density }, () => spawn(true));

    let last = performance.now();
    let t = 0;
    let raf = 0;
    const frame = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1); // a hidden tab must not teleport everything
      last = now;
      t += dt;
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = layer.opacity;
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        if (!still) {
          f.y += (down ? 1 : -1) * f.speed * dt;
          f.rot += f.spin * dt;
          if (f.tumble) f.tumble.angle += f.tumble.speed * dt;
          if (!burst && (down ? f.y - f.size > height : f.y + f.size < 0)) flakes[i] = spawn(false);
        }
        const img = images[f.img];
        if (!img.complete || !img.naturalWidth) continue;
        const h = (f.size * img.naturalHeight) / img.naturalWidth;
        const x = f.x + Math.sin(t * f.swayFreq + f.phase) * f.swayAmp;
        ctx.save();
        ctx.translate(x, f.y);
        if (f.tumble) {
          // A 3D flip drawn in 2D: squash the picture along one axis by cos(angle). It narrows to an edge,
          // then shows its (mirrored, slightly darker) back, like a turning coin or leaf.
          const c = Math.cos(f.tumble.angle);
          // Squash along the tilted axis, then turn back so the picture itself keeps its upright orientation.
          ctx.rotate(f.tumble.axis);
          ctx.scale(Math.abs(c) < 0.04 ? 0.04 * Math.sign(c || 1) : c, 1);
          ctx.rotate(-f.tumble.axis + Math.sin(f.rot) * 0.3);
          if (c < 0) ctx.globalAlpha = layer.opacity * 0.75;
        } else {
          ctx.rotate(Math.sin(f.rot) * 0.5); // gentle rocking rather than full spins
        }
        ctx.drawImage(img, -f.size / 2, -h / 2, f.size, h);
        ctx.restore();
        ctx.globalAlpha = layer.opacity;
      }
      const done = burst && flakes.every((f) => (down ? f.y - f.size > height : f.y + f.size < 0));
      if (done) ctx.clearRect(0, 0, width, height);
      else if (!still) raf = requestAnimationFrame(frame);
    };
    if (still) images.forEach((img) => img.addEventListener("load", () => frame(performance.now()), { once: true }));
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [images, layer.size, layer.speed, layer.direction, layer.density, layer.opacity, layer.tumble, burst?.count, burst?.durationSec]);

  return <canvas ref={canvasRef} className="aq-falling" />;
}
