import { useEffect, useMemo, useRef, useState } from "react";
import type { Backdrop as BackdropConfig, FallingLayer, PatternDirection, PatternLayer } from "../../../shared/types";

/** Uploaded media is served at /media/<id> (same origin as the app). */
const mediaSrc = (id: string) => `/media/${id}`;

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

/** One seamless tile of the pattern, as an SVG data URL. */
function patternTile(kind: Exclude<PatternLayer["kind"], "image">, s: number, color: string): string {
  const c = safeColor(color);
  const h = s / 2;
  const shapes: Record<typeof kind, string> = {
    // Diagonal bands: colored where (x + y) mod s < s/2.
    stripes: `<polygon points="0,0 ${h},0 0,${h}"/><polygon points="${s},0 ${s},${h} ${h},${s} 0,${s}"/>`,
    squares: `<rect width="${h}" height="${h}"/><rect x="${h}" y="${h}" width="${h}" height="${h}"/>`,
    diamonds: `<polygon points="${h},${s * 0.12} ${s * 0.88},${h} ${h},${s * 0.88} ${s * 0.12},${h}"/>`,
    dots: `<circle cx="${h}" cy="${h}" r="${s * 0.18}"/>`,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}"><g fill="${c}">${shapes[kind]}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

const DIR: Record<PatternDirection, [number, number]> = {
  up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0],
  "up-left": [-1, -1], "up-right": [1, -1], "down-left": [-1, 1], "down-right": [1, 1],
};

function PatternLayerView({ layer }: { layer: PatternLayer }) {
  const ref = useRef<HTMLDivElement>(null);
  const w = layer.size;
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
  const image = layer.kind === "image" ? `url("${mediaSrc(layer.mediaId!)}")` : patternTile(layer.kind, w, layer.color);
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
}

function FallingLayerView({ layer }: { layer: FallingLayer }) {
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
      };
    };
    const flakes = Array.from({ length: layer.density }, () => spawn(true));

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
          if (down ? f.y - f.size > height : f.y + f.size < 0) flakes[i] = spawn(false);
        }
        const img = images[f.img];
        if (!img.complete || !img.naturalWidth) continue;
        const h = (f.size * img.naturalHeight) / img.naturalWidth;
        const x = f.x + Math.sin(t * f.swayFreq + f.phase) * f.swayAmp;
        ctx.save();
        ctx.translate(x, f.y);
        ctx.rotate(Math.sin(f.rot) * 0.5); // gentle rocking rather than full spins
        ctx.drawImage(img, -f.size / 2, -h / 2, f.size, h);
        ctx.restore();
      }
      if (!still) raf = requestAnimationFrame(frame);
    };
    if (still) images.forEach((img) => img.addEventListener("load", () => frame(performance.now()), { once: true }));
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [images, layer.size, layer.speed, layer.direction, layer.density, layer.opacity]);

  return <canvas ref={canvasRef} className="aq-falling" />;
}
