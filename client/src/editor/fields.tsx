import { useRef, useState } from "react";
import { useUploadedFont } from "../components/ThemeExtras";
import { OPTION_LETTERS } from "../lib";
import {
  DEFAULT_THEME,
  MAX_OPTIONS,
  ELIMINATION_LIMITS,
  describeRule,
  uploadedFontFamily,
  mediaKindOf,
  PATTERN_KINDS,
  PATTERN_DIRECTIONS,
  BACKDROP_LIMITS,
  DEFAULT_PATTERN,
  DEFAULT_FALLING,
  type Backdrop as BackdropConfig,
  type PatternKind,
  type PatternDirection,
  type PatternLayer,
  type FallingLayer,
  PROGRESS_KINDS,
  REVEAL_KINDS,
  CELEBRATION_LIMITS,
  DEFAULT_PROGRESS,
  DEFAULT_REVEAL,
  type ProgressKind,
  type ProgressStyle,
  type RevealKind,
  type RevealStyle,
  MEDIA_MIME,
  type MediaKind,
  type EliminationRule,
  type MusicScreen,
  type MusicSlot,
  type EliminationType,
  type MediaInfo,
  type Theme,
  type ThemeOverride,
  type Transition,
} from "../../../shared/types";

/** Form controls shared by the editor's panels. */

export const TRANSITION_LABELS: Record<Transition, string> = {
  none: "None",
  fade: "Fade",
  "slide-left": "Slide from right",
  "slide-up": "Slide up",
  zoom: "Zoom",
  flip: "Flip",
};

export function CopyLink({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <label className="field">
      {label}
      <div className="linkbox">
        <input readOnly value={value} onFocus={(e) => e.target.select()} />
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </label>
  );
}

export function MediaManager({ media, onMedia, upload: send, deleteMedia }: {
  media: MediaInfo[];
  onMedia: (m: MediaInfo[]) => void;
  upload: (file: File) => Promise<MediaInfo>;
  deleteMedia: (mediaId: string) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const m = await send(file);
      onMedia([...media, m]);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <div className="card stack">
      <h3>Media library</h3>
      <p className="muted" style={{ margin: 0 }}>
        Upload music, pictures, videos, sound clips and fonts here. Music is picked for the screens below; pictures and clips are
        picked on each question and answer; fonts appear in the theme's font menu.
      </p>
      {media.map((m) => (
        <div key={m.id} className="row">
          <span style={{ flex: 1 }}>{KIND_ICON[mediaKindOf(m.mimeType) ?? "audio"]} {m.originalName} <span className="muted">({(m.size / 1024 / 1024).toFixed(1)} MB)</span></span>
          <MediaThumb m={m} />
          <button
            className="danger"
            onClick={async () => {
              if (!confirm(`Delete "${m.originalName}"? Music screens using it fall back to the default track; questions and answers using it lose it.`)) return;
              await deleteMedia(m.id);
              onMedia(media.filter((x) => x.id !== m.id));
            }}
          >
            Delete
          </button>
        </div>
      ))}
      <div className="row">
        <input ref={input} type="file" accept={ACCEPT.all} disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        {busy && <span className="muted">Uploading…</span>}
      </div>
      {error && <div className="error">{error}</div>}
    </div>
  );
}

export const KIND_ICON: Record<MediaKind, string> = { image: "🖼️", video: "🎬", audio: "🎵", font: "🔤" };
export const FONT_ACCEPT = ".woff2,.woff,.ttf,.otf";

export const ACCEPT = {
  all: [...MEDIA_MIME.image, ...MEDIA_MIME.video, "audio/*", FONT_ACCEPT].join(","),
  question: [...MEDIA_MIME.image, ...MEDIA_MIME.video, "audio/*"].join(","),
  image: MEDIA_MIME.image.join(","),
};

export function MediaThumb({ m }: { m: MediaInfo }) {
  const kind = mediaKindOf(m.mimeType);
  if (kind === "image") return <img src={m.url} alt="" className="media-thumb" />;
  if (kind === "video") return <video src={m.url} controls preload="metadata" className="media-thumb" />;
  if (kind === "font") return <FontSample m={m} />;
  return <audio src={m.url} controls preload="none" style={{ height: 32 }} />;
}

export function FontSample({ m }: { m: MediaInfo }) {
  useUploadedFont(m.id);
  return <span className="font-sample" style={{ fontFamily: `"${uploadedFontFamily(m.id)}", sans-serif` }}>Aa אב 123</span>;
}

/** Pick from the library (filtered to `kinds`) or upload a new file straight away. */
export function MediaPicker({
  value, media, kinds, accept, emptyLabel, onChange, onUpload, compact = false,
}: {
  value: string | null;
  media: MediaInfo[];
  kinds: MediaKind[];
  accept: string;
  emptyLabel: string;
  onChange: (id: string | null) => void;
  onUpload: (file: File) => Promise<MediaInfo>;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = media.filter((m) => kinds.includes(mediaKindOf(m.mimeType)!));

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const m = await onUpload(file);
      if (!kinds.includes(mediaKindOf(m.mimeType)!)) setError("That file type can't be used here; it was added to the library.");
      else onChange(m.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <span className="media-picker">
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} style={compact ? { maxWidth: 150 } : undefined}>
        <option value="">{emptyLabel}</option>
        {choices.map((m) => <option key={m.id} value={m.id}>{KIND_ICON[mediaKindOf(m.mimeType)!]} {m.originalName}</option>)}
      </select>
      <button type="button" disabled={busy} onClick={() => input.current?.click()} title="Upload a file">
        {busy ? "Uploading…" : "⬆ Upload"}
      </button>
      <input ref={input} type="file" accept={accept} hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {error && <span className="error">{error}</span>}
    </span>
  );
}

export const SCREEN_LABELS: Record<"default" | MusicScreen, string> = {
  default: "Default track",
  lobby: "Lobby",
  intro: "Segment title screen",
  question: "Question",
  reveal: "Answer reveal",
  leaderboard: "Leaderboard",
  elimination: "Elimination",
  final: "Final results",
};

/** One row per screen: a track picker plus a loop / play-once toggle. */
export function MusicSlots<K extends "default" | MusicScreen>(props: {
  screens: K[];
  value: Partial<Record<K, MusicSlot>>;
  media: MediaInfo[];
  emptyLabel: (k: K) => string;
  onChange: (v: Partial<Record<K, MusicSlot>>) => void;
}) {
  const { value } = props;
  const media = props.media.filter((m) => mediaKindOf(m.mimeType) === "audio");
  const set = (k: K, slot: MusicSlot | null) => {
    const next = { ...value };
    if (slot) next[k] = slot;
    else delete next[k];
    props.onChange(next);
  };
  return (
    <div className="music-slots">
      {props.screens.map((k) => {
        const slot = value[k];
        return (
          <div key={k} className="music-slot">
            <span>{SCREEN_LABELS[k]}</span>
            <select value={slot?.mediaId ?? ""} onChange={(e) => set(k, e.target.value ? { mediaId: e.target.value, loop: slot?.loop ?? true } : null)}>
              <option value="">{props.emptyLabel(k)}</option>
              {media.map((m) => <option key={m.id} value={m.id}>{m.originalName}</option>)}
            </select>
            <select value={slot ? (slot.loop ? "loop" : "once") : ""} disabled={!slot} onChange={(e) => slot && set(k, { ...slot, loop: e.target.value === "loop" })}>
              {!slot && <option value="" />}
              <option value="loop">Loop</option>
              <option value="once">Play once</option>
            </select>
          </div>
        );
      })}
      {media.length === 0 && <span className="muted">Upload tracks in the Media library (Settings tab) to pick them here.</span>}
    </div>
  );
}

/** Drops slots that point at a track no longer in the library. */
export function scrubMusic<T extends Partial<Record<string, MusicSlot>>>(music: T, ids: Set<string>): T {
  return Object.fromEntries(Object.entries(music).filter(([, s]) => s && ids.has(s.mediaId))) as T;
}

// ======================= theme fields =======================

export const THEME_COLOR_FIELDS: { key: keyof Theme; label: string }[] = [
  { key: "background", label: "Background" },
  { key: "surface", label: "Panels" },
  { key: "text", label: "Text" },
  { key: "accent", label: "Accent (timer, code)" },
];

/**
 * Edits a full theme, or (with `base`) a partial override where each field can
 * be switched between "use quiz default" and a custom value.
 */
export function ThemeFields({ theme, base, media, onUpload, onChange }: {
  theme: ThemeOverride;
  base?: Theme;
  media: MediaInfo[];
  onUpload: (file: File) => Promise<MediaInfo>;
  onChange: (t: ThemeOverride) => void;
}) {
  const isOverride = !!base;
  const value = (k: keyof Theme) => (theme[k] ?? base?.[k]) as any;
  const set = (k: keyof Theme, v: any) => onChange({ ...theme, [k]: v });
  const unset = (k: keyof Theme) => {
    const { [k]: _, ...rest } = theme as ThemeOverride;
    if (k === "fontFamily") delete (rest as ThemeOverride).fontMediaId; // the font is one choice
    onChange(rest);
  };
  const OverrideToggle = ({ k }: { k: keyof Theme }) =>
    isOverride ? (
      <input
        type="checkbox"
        title="Override the quiz default"
        checked={theme[k] !== undefined}
        onChange={(e) => {
          if (!e.target.checked) return unset(k);
          // The font is one choice: start the override from the quiz's family and uploaded font together.
          if (k === "fontFamily") return onChange({ ...theme, fontFamily: value("fontFamily"), fontMediaId: value("fontMediaId") ?? null });
          set(k, value(k));
        }}
      />
    ) : null;

  const optionColors: string[] = value("optionColors");
  const fonts = media.filter((m) => mediaKindOf(m.mimeType) === "font");
  useUploadedFont(value("fontMediaId"));

  return (
    <div className="stack">
      <div className="theme-grid">
        {THEME_COLOR_FIELDS.map(({ key, label }) => (
          <div key={key} className="row">
            <span className="row" style={{ gap: 6 }}>
              <OverrideToggle k={key} /> {label}
            </span>
            <input type="color" value={value(key)} disabled={isOverride && theme[key] === undefined} onChange={(e) => set(key, e.target.value)} />
          </div>
        ))}
        <div className="row">
          <span className="row" style={{ gap: 6 }}>
            <OverrideToggle k="fontFamily" /> Font
          </span>
          <select
            value={value("fontMediaId") ? `media:${value("fontMediaId")}` : value("fontFamily")}
            disabled={isOverride && theme.fontFamily === undefined}
            onChange={(e) => {
              const v = e.target.value;
              // An uploaded font keeps the current built-in family as its fallback.
              if (v.startsWith("media:")) onChange({ ...theme, fontMediaId: v.slice(6), fontFamily: value("fontFamily") });
              else onChange({ ...theme, fontMediaId: null, fontFamily: v });
            }}
          >
            {fonts.map((m) => <option key={m.id} value={`media:${m.id}`}>🔤 {m.originalName.replace(/\.[^.]+$/, "")}</option>)}
            <option value="system-ui, sans-serif">System</option>
            <option value="Georgia, serif">Serif</option>
            <option value="'Trebuchet MS', sans-serif">Rounded</option>
            <option value="'Courier New', monospace">Typewriter</option>
            <option value="Impact, 'Arial Black', sans-serif">Impact</option>
          </select>
        </div>
      </div>
      <div className="row">
        <span className="row" style={{ gap: 6 }}>
          <OverrideToggle k="optionColors" /> Answer colors
        </span>
        {Array.from({ length: MAX_OPTIONS }, (_, i) => (
          <input
            key={i}
            type="color"
            title={`Option ${OPTION_LETTERS[i]}`}
            value={optionColors[i] ?? DEFAULT_THEME.optionColors[i]}
            disabled={isOverride && theme.optionColors === undefined}
            onChange={(e) => {
              const next = Array.from({ length: MAX_OPTIONS }, (_, k) => optionColors[k] ?? DEFAULT_THEME.optionColors[k]);
              next[i] = e.target.value;
              set("optionColors", next);
            }}
          />
        ))}
      </div>
      <div className="stack backdrop-fields">
        <span className="row" style={{ gap: 6 }}>
          <OverrideToggle k="progress" /> <strong>Question counter</strong>
        </span>
        {isOverride && theme.progress === undefined ? (
          <span className="muted">Uses the quiz's question counter.</span>
        ) : (
          <ProgressFields value={value("progress") ?? DEFAULT_PROGRESS} onChange={(p) => set("progress", p)} />
        )}
      </div>
      <div className="stack backdrop-fields">
        <span className="row" style={{ gap: 6 }}>
          <OverrideToggle k="reveal" /> <strong>Correct answer highlight</strong>
        </span>
        {isOverride && theme.reveal === undefined ? (
          <span className="muted">Uses the quiz's highlight.</span>
        ) : (
          <RevealFields value={value("reveal") ?? DEFAULT_REVEAL} onChange={(r) => set("reveal", r)} />
        )}
      </div>
      <div className="stack backdrop-fields">
        <span className="row" style={{ gap: 6 }}>
          <OverrideToggle k="backdrop" /> <strong>Background effects</strong>
          <span className="muted">— shown on the projector only</span>
        </span>
        {isOverride && theme.backdrop === undefined ? (
          <span className="muted">Uses the quiz's background effects.</span>
        ) : (
          <BackdropFields
            value={(value("backdrop") as BackdropConfig | null | undefined) ?? { pattern: null, falling: null }}
            accent={value("accent")}
            media={media}
            onUpload={onUpload}
            onChange={(b) => set("backdrop", b)}
          />
        )}
      </div>
    </div>
  );
}

// ======================= background effects =======================

export const PATTERN_LABELS: Record<PatternKind, string> = {
  stripes: "Diagonal stripes",
  squares: "Checkered squares",
  diamonds: "Diamonds",
  dots: "Dots",
  stars: "Six-pointed stars",
  flames: "Flickering flames",
  matrix: "Falling binary (matrix rain)",
  image: "My picture, repeated",
};

export const DIRECTION_LABELS: Record<PatternDirection, string> = {
  up: "↑ Up", down: "↓ Down", left: "← Left", right: "→ Right",
  "up-left": "↖ Up-left", "up-right": "↗ Up-right", "down-left": "↙ Down-left", "down-right": "↘ Down-right",
};

export function Slider({ label, value, min, max, step = 1, unit, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void;
}) {
  return (
    <label className="field slider">
      <span>{label}: <strong>{value}{unit}</strong></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** Tick up to BACKDROP_LIMITS.maxFallingImages pictures from the library, or upload one (ticked straight away). */
export function PicturePicks({ ids, media, onUpload, onChange }: {
  ids: string[];
  media: MediaInfo[];
  onUpload: (file: File) => Promise<MediaInfo>;
  onChange: (ids: string[]) => void;
}) {
  const max = BACKDROP_LIMITS.maxFallingImages;
  const images = media.filter((m) => mediaKindOf(m.mimeType) === "image");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <div className="row falling-pics">
        {images.map((m) => {
          const on = ids.includes(m.id);
          return (
            <label key={m.id} className={`falling-pic ${on ? "on" : ""}`} title={m.originalName}>
              <input
                type="checkbox"
                checked={on}
                disabled={!on && ids.length >= max}
                onChange={() => onChange(on ? ids.filter((x) => x !== m.id) : [...ids, m.id])}
              />
              <img src={m.url} alt={m.originalName} />
            </label>
          );
        })}
        <button type="button" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : "⬆ Upload picture"}</button>
        <input
          ref={input}
          type="file"
          accept={ACCEPT.image}
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setBusy(true);
            setError("");
            try {
              const m = await onUpload(file);
              if (mediaKindOf(m.mimeType) !== "image") setError("Only pictures can be used here; the file was added to the library.");
              else if (ids.length < max) onChange([...ids, m.id]);
            } catch (err: any) {
              setError(err.message);
            } finally {
              setBusy(false);
              e.target.value = "";
            }
          }}
        />
      </div>
      {error && <div className="error">{error}</div>}
      {ids.length === 0 && <span className="muted">Tick at least one picture (PNGs with a transparent background look best).</span>}
    </>
  );
}

export function BackdropFields({ value, accent, media, onUpload, onChange }: {
  value: BackdropConfig;
  accent: string;
  media: MediaInfo[];
  onUpload: (file: File) => Promise<MediaInfo>;
  onChange: (b: BackdropConfig) => void;
}) {
  const L = BACKDROP_LIMITS;
  const p = value.pattern;
  const f = value.falling;
  const setP = (patch: Partial<PatternLayer>) => p && onChange({ ...value, pattern: { ...p, ...patch } });
  const setF = (patch: Partial<FallingLayer>) => f && onChange({ ...value, falling: { ...f, ...patch } });
  return (
    <div className="stack">
      {/* ---- pattern layer ---- */}
      <div className="row">
        <label className="field">
          Pattern
          <select
            value={p?.kind ?? ""}
            onChange={(e) => {
              const kind = e.target.value as PatternKind | "";
              onChange({ ...value, pattern: kind ? { ...(p ?? { ...DEFAULT_PATTERN, color: accent }), kind } : null });
            }}
          >
            <option value="">None</option>
            {PATTERN_KINDS.map((k) => <option key={k} value={k}>{PATTERN_LABELS[k]}</option>)}
          </select>
        </label>
        {p?.kind === "image" && (
          <label className="field">
            Picture
            <MediaPicker value={p.mediaId} media={media} kinds={["image"]} accept={ACCEPT.image} emptyLabel="Choose a picture" onChange={(mediaId) => setP({ mediaId })} onUpload={onUpload} />
          </label>
        )}
      </div>
      {p && (
        <div className="backdrop-grid">
          <Slider label="Size" value={p.size} min={L.patternSize.min} max={L.patternSize.max} unit=" px" onChange={(size) => setP({ size })} />
          <Slider label="Speed" value={p.speed} min={L.patternSpeed.min} max={L.patternSpeed.max} unit=" px/s" onChange={(speed) => setP({ speed })} />
          <Slider label="Opacity" value={Math.round(p.opacity * 100)} min={0} max={100} unit="%" onChange={(o) => setP({ opacity: o / 100 })} />
          <label className="field">
            Direction
            <select value={p.direction} disabled={p.speed === 0} onChange={(e) => setP({ direction: e.target.value as PatternDirection })}>
              {PATTERN_DIRECTIONS.map((d) => <option key={d} value={d}>{DIRECTION_LABELS[d]}</option>)}
            </select>
          </label>
          {p.kind !== "image" && (
            <label className="field">
              Color
              <input type="color" value={p.color} onChange={(e) => setP({ color: e.target.value })} />
            </label>
          )}
        </div>
      )}

      {/* ---- falling layer ---- */}
      <label className="row" style={{ gap: 6 }}>
        <input type="checkbox" checked={!!f} onChange={(e) => onChange({ ...value, falling: e.target.checked ? { ...DEFAULT_FALLING } : null })} />
        Falling pictures <span className="muted">— like snow; pick one or more pictures to mix</span>
      </label>
      {f && (
        <>
          <PicturePicks ids={f.mediaIds} media={media} onUpload={onUpload} onChange={(mediaIds) => setF({ mediaIds })} />
          <div className="backdrop-grid">
            <Slider label="Size" value={f.size} min={L.fallSize.min} max={L.fallSize.max} unit=" px" onChange={(size) => setF({ size })} />
            <Slider label="Speed" value={f.speed} min={L.fallSpeed.min} max={L.fallSpeed.max} unit=" px/s" onChange={(speed) => setF({ speed })} />
            <Slider label="Amount" value={f.density} min={L.density.min} max={L.density.max} unit="" onChange={(density) => setF({ density })} />
            <Slider label="Opacity" value={Math.round(f.opacity * 100)} min={5} max={100} unit="%" onChange={(o) => setF({ opacity: o / 100 })} />
            <Slider label="3D tumbling" value={f.tumble ?? 0} min={0} max={100} unit="%" onChange={(tumble) => setF({ tumble })} />
            <label className="field">
              Direction
              <select value={f.direction} onChange={(e) => setF({ direction: e.target.value as FallingLayer["direction"] })}>
                <option value="down">↓ Fall down</option>
                <option value="up">↑ Rise up</option>
              </select>
            </label>
          </div>
        </>
      )}
    </div>
  );
}

// ======================= counter, highlight, lobby & final =======================

export const PROGRESS_LABELS: Record<ProgressKind, string> = { text: "Text (Question 3 / 20)", bar: "Progress bar", candles: "Candles lighting up" };
export const REVEAL_LABELS: Record<RevealKind, string> = { outline: "Outline", glow: "Soft glow", pulse: "Pulsing glow", flicker: "Candle-like flicker" };

export function ProgressFields({ value, onChange }: { value: ProgressStyle; onChange: (p: ProgressStyle) => void }) {
  const L = CELEBRATION_LIMITS.candles;
  return (
    <div className="backdrop-grid">
      <label className="field">
        Style
        <select value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as ProgressKind })}>
          {PROGRESS_KINDS.map((k) => <option key={k} value={k}>{PROGRESS_LABELS[k]}</option>)}
        </select>
      </label>
      {value.kind === "candles" && (
        <>
          <Slider label="Candles" value={value.count} min={L.min} max={L.max} unit="" onChange={(count) => onChange({ ...value, count })} />
          <label className="row" style={{ gap: 6, alignSelf: "center" }}>
            <input type="checkbox" checked={value.helper} onChange={(e) => onChange({ ...value, helper: e.target.checked })} />
            Raised helper candle, always lit
          </label>
        </>
      )}
      {value.kind !== "text" && (
        <>
          <label className="field">
            {value.kind === "candles" ? "Flame color" : "Fill color"}
            <input type="color" value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} />
          </label>
          <label className="field">
            {value.kind === "candles" ? "Candle color" : "Track color"}
            <input type="color" value={value.baseColor} onChange={(e) => onChange({ ...value, baseColor: e.target.value })} />
          </label>
        </>
      )}
      {value.kind === "candles" && (
        <span className="muted" style={{ gridColumn: "1 / -1" }}>Candles light from the right, spread evenly over the questions; the last question lights them all.</span>
      )}
    </div>
  );
}

export function RevealFields({ value, onChange }: { value: RevealStyle; onChange: (r: RevealStyle) => void }) {
  return (
    <div className="backdrop-grid">
      <label className="field">
        Style
        <select value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as RevealKind })}>
          {REVEAL_KINDS.map((k) => <option key={k} value={k}>{REVEAL_LABELS[k]}</option>)}
        </select>
      </label>
      <label className="field">
        Color
        <input type="color" value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} />
      </label>
    </div>
  );
}

// ======================= battle royale =======================

export const RULE_LABELS: Record<EliminationType, { label: string; unit: string; default: number }> = {
  percent: { label: "A percentage of remaining players", unit: "%", default: 25 },
  min_points: { label: "Players below a total score", unit: "points", default: 1000 },
  bottom_n: { label: "A number of lowest-ranked players", unit: "players", default: 1 },
};

export function EliminationField({ rule, onChange, label = "Elimination", noneLabel = "No elimination" }: {
  rule: EliminationRule | null;
  onChange: (r: EliminationRule | null) => void;
  label?: string;
  noneLabel?: string | null;
}) {
  return (
    <div className="stack">
      <div className="row">
        <label className="field">
          {label}
          <select
            value={rule?.type ?? ""}
            onChange={(e) => {
              const type = e.target.value as EliminationType | "";
              onChange(type ? { type, value: rule?.type === type ? rule.value : RULE_LABELS[type].default } : null);
            }}
          >
            {noneLabel !== null && <option value="">{noneLabel}</option>}
            {(Object.keys(RULE_LABELS) as EliminationType[]).map((t) => (
              <option key={t} value={t}>{RULE_LABELS[t].label}</option>
            ))}
          </select>
        </label>
        {rule && (
          <label className="field" style={{ maxWidth: 160 }}>
            {RULE_LABELS[rule.type].unit}
            <input
              type="number"
              min={ELIMINATION_LIMITS[rule.type].min}
              max={ELIMINATION_LIMITS[rule.type].max}
              value={rule.value}
              onChange={(e) => {
                const { min, max } = ELIMINATION_LIMITS[rule.type];
                onChange({ ...rule, value: Math.max(min, Math.min(max, Math.round(Number(e.target.value)) || min)) });
              }}
            />
          </label>
        )}
      </div>
      {rule && (
        <span className="muted">
          {describeRule(rule)}. Ties go to the faster player; players still tied all survive. At least the top player always survives.
        </span>
      )}
    </div>
  );
}
