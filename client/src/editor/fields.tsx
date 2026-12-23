import Field from "../components/Field";
import MascotModel from "../components/MascotModel";
import { useRef, useState } from "react";
import { useUploadedFont } from "../components/ThemeExtras";
import AnswerTextPicker from "./AnswerTextPicker";
import { OPTION_LETTERS } from "../lib";
import { CODE_FONT } from "./presets";
import {
  DEFAULT_THEME,
  answerTextColor,
  answerTextSide,
  MAX_OPTIONS,
  ELIMINATION_LIMITS,
  uploadedFontFamily,
  mediaKindOf,
  PATTERN_KINDS,
  PATTERN_DIRECTIONS,
  BACKDROP_LIMITS,
  DEFAULT_PATTERN,
  MAX_PATTERN_CHARS,
  FRAME_KINDS,
  FLOOR_KINDS,
  BOX_STYLES,
  WRONG_MARKS,
  DEFAULT_FRAME,
  DEFAULT_FLOOR,
  type BoxStyle,
  SURFACE_STYLES,
  type SurfaceStyle,
  type WrongMarks,
  DEFAULT_FALLING,
  type Backdrop as BackdropConfig,
  type PatternKind,
  type PatternDirection,
  type PatternLayer,
  type FallingLayer,
  PROGRESS_KINDS,
  REVEAL_KINDS,
  VIGNETTE_KINDS,
  type VignetteKind,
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
} from "../../../shared/types";
import { langNow, ruleText, useT } from "../i18n";

/** Form controls shared by the editor's panels. Their labels come from editor.fields in the translations. */

export function CopyLink({ label, value }: { label: string; value: string }) {
  const f = useT().editor.fields;
  const [copied, setCopied] = useState(false);
  return (
    <Field label={label}>
      <div className="linkbox">
        <input readOnly value={value} dir="ltr" onFocus={(e) => e.target.select()} />
        <button
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? f.copied : f.copy}
        </button>
        <span className="sr-only" role="status">{copied ? f.copied : ""}</span>
      </div>
    </Field>
  );
}

export function MediaManager({ media, onMedia, upload: send, deleteMedia }: {
  media: MediaInfo[];
  onMedia: (m: MediaInfo[]) => void;
  upload: (file: File) => Promise<MediaInfo>;
  deleteMedia: (mediaId: string) => Promise<void>;
}) {
  const t = useT();
  const f = t.editor.fields;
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
      <h3>{f.library}</h3>
      <p className="muted" style={{ margin: 0 }}>{f.libraryHint}</p>
      {media.map((m) => (
        <div key={m.id} className="row">
          <span style={{ flex: 1 }}><span aria-hidden="true">{KIND_ICON[mediaKindOf(m.mimeType) ?? "audio"]} </span><bdi>{m.originalName}</bdi> <span className="muted">({f.mb((m.size / 1024 / 1024).toFixed(1))})</span></span>
          <MediaThumb m={m} />
          <button
            className="danger"
            aria-label={t.create.actionOn(t.common.delete, m.originalName)}
            onClick={async () => {
              if (!confirm(f.deleteFileConfirm(m.originalName))) return;
              await deleteMedia(m.id);
              onMedia(media.filter((x) => x.id !== m.id));
            }}
          >
            {t.common.delete}
          </button>
        </div>
      ))}
      <div className="row">
        <input ref={input} type="file" aria-label={f.uploadFile} accept={ACCEPT.all} disabled={busy} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        {busy && <span className="muted" role="status">{f.uploading}</span>}
      </div>
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}

export const KIND_ICON: Record<MediaKind, string> = { image: "🖼️", video: "🎬", audio: "🎵", font: "🔤", model: "🧍" };
export const FONT_ACCEPT = ".woff2,.woff,.ttf,.otf";

export const ACCEPT = {
  all: [...MEDIA_MIME.image, ...MEDIA_MIME.video, "audio/*", FONT_ACCEPT, ".glb"].join(","),
  question: [...MEDIA_MIME.image, ...MEDIA_MIME.video, "audio/*"].join(","),
  image: MEDIA_MIME.image.join(","),
  model: ".glb",
};

export function MediaThumb({ m }: { m: MediaInfo }) {
  const kind = mediaKindOf(m.mimeType);
  if (kind === "image") return <img src={m.url} alt="" className="media-thumb" />;
  if (kind === "video") return <video src={m.url} controls preload="metadata" className="media-thumb" />;
  if (kind === "font") return <FontSample m={m} />;
  if (kind === "model") return <span className="media-thumb model-thumb"><MascotModel url={m.url} /></span>;
  return <audio src={m.url} controls preload="none" style={{ height: 32 }} />;
}

export function FontSample({ m }: { m: MediaInfo }) {
  useUploadedFont(m.id);
  return <span className="font-sample" aria-hidden="true" style={{ fontFamily: `"${uploadedFontFamily(m.id)}", sans-serif` }}>Aa אב Éé 123</span>;
}

/** Pick from the library (filtered to `kinds`) or upload a new file straight away. */
export function MediaPicker({
  value, media, kinds, accept, emptyLabel, onChange, onUpload, compact = false, label, floatLabel,
}: {
  value: string | null;
  media: MediaInfo[];
  kinds: MediaKind[];
  accept: string;
  emptyLabel: string;
  onChange: (id: string | null) => void;
  onUpload: (file: File) => Promise<MediaInfo>;
  compact?: boolean;
  /** Accessible name of the menu (defaults to emptyLabel). */
  label?: string;
  /** Shows the name on the menu's border (a floating label). */
  floatLabel?: string;
}) {
  const f = useT().editor.fields;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const choices = media.filter((m) => kinds.includes(mediaKindOf(m.mimeType)!));
  const menu = (
    <select value={value ?? ""} aria-label={floatLabel ? undefined : label ?? emptyLabel} onChange={(e) => onChange(e.target.value || null)} style={compact ? { maxWidth: 150 } : undefined}>
      <option value="">{emptyLabel}</option>
      {choices.map((m) => <option key={m.id} value={m.id}>{KIND_ICON[mediaKindOf(m.mimeType)!]} {m.originalName}</option>)}
    </select>
  );

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const m = await onUpload(file);
      if (!kinds.includes(mediaKindOf(m.mimeType)!)) setError(f.wrongType);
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
      {floatLabel ? <Field label={floatLabel}>{menu}</Field> : menu}
      <button type="button" disabled={busy} onClick={() => input.current?.click()} title={f.uploadFile}>
        {busy ? f.uploading : f.upload}
      </button>
      <input ref={input} type="file" accept={accept} hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
      {error && <span className="error" role="alert">{error}</span>}
    </span>
  );
}

/** One row per screen: a track picker plus a loop / play-once toggle. */
export function MusicSlots<K extends "default" | MusicScreen>(props: {
  screens: K[];
  value: Partial<Record<K, MusicSlot>>;
  media: MediaInfo[];
  emptyLabel: (k: K) => string;
  /** The track menu's name (defaults to the screen's name). */
  label?: (k: K) => string;
  onChange: (v: Partial<Record<K, MusicSlot>>) => void;
}) {
  const f = useT().editor.fields;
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
            <Field label={props.label?.(k) ?? f.screens[k]}>
            <select value={slot?.mediaId ?? ""} onChange={(e) => set(k, e.target.value ? { mediaId: e.target.value, loop: slot?.loop ?? true } : null)}>
              <option value="">{props.emptyLabel(k)}</option>
              {media.map((m) => <option key={m.id} value={m.id}>{m.originalName}</option>)}
            </select>
            </Field>
            <Field label={f.repeat}>
            <select aria-label={f.repeatOf(props.label?.(k) ?? f.screens[k])} value={slot ? (slot.loop ? "loop" : "once") : ""} disabled={!slot} onChange={(e) => slot && set(k, { ...slot, loop: e.target.value === "loop" })}>
              {!slot && <option value="" />}
              <option value="loop">{f.loop}</option>
              <option value="once">{f.playOnce}</option>
            </select>
            </Field>
          </div>
        );
      })}
      {media.length === 0 && <span className="muted">{f.noTracks}</span>}
    </div>
  );
}

/** Drops slots that point at a track no longer in the library. */
export function scrubMusic<T extends Partial<Record<string, MusicSlot>>>(music: T, ids: Set<string>): T {
  return Object.fromEntries(Object.entries(music).filter(([, s]) => s && ids.has(s.mediaId))) as T;
}

// ======================= theme fields =======================

export const THEME_COLOR_FIELDS = ["background", "surface", "text", "accent"] as const;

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
  const f = useT().editor.fields;
  const isOverride = !!base;
  const value = (k: keyof Theme) => (theme[k] ?? base?.[k]) as any;
  const set = (k: keyof Theme, v: any) => onChange({ ...theme, [k]: v });
  const unset = (k: keyof Theme) => {
    const { [k]: _, ...rest } = theme as ThemeOverride;
    if (k === "fontFamily") delete (rest as ThemeOverride).fontMediaId; // the font is one choice
    if (k === "optionColors") delete (rest as ThemeOverride).optionTextColors; // answer colors and their text go together
    onChange(rest);
  };
  const OverrideToggle = ({ k }: { k: keyof Theme }) =>
    isOverride ? (
      <input
        type="checkbox"
        title={f.override}
        aria-label={f.overrideOf(f.themeKeys[k as keyof typeof f.themeKeys] ?? String(k))}
        checked={theme[k] !== undefined}
        onChange={(e) => {
          if (!e.target.checked) return unset(k);
          // The font is one choice: start the override from the quiz's family and uploaded font together.
          if (k === "fontFamily") return onChange({ ...theme, fontFamily: value("fontFamily"), fontMediaId: value("fontMediaId") ?? null });
          if (k === "optionColors") return onChange({ ...theme, optionColors: value("optionColors"), optionTextColors: value("optionTextColors") ?? null });
          if (k === "vignette") return set(k, value(k) ?? "off");
          // Unset on the quiz means "off": the override starts from that.
          if (k === "frame") return set(k, value(k) ?? DEFAULT_FRAME);
          if (k === "floor") return set(k, value(k) ?? DEFAULT_FLOOR);
          if (k === "surfaces") return set(k, value(k) ?? "flat");
          if (k === "boxes") return set(k, value(k) ?? "rounded");
          if (k === "wrongMarks") return set(k, value(k) ?? "dim");
          set(k, value(k));
        }}
      />
    ) : null;

  const optionColors: string[] = value("optionColors");
  const optionTextColors: (string | null)[] = value("optionTextColors") ?? [];
  const answerColorsOff = isOverride && theme.optionColors === undefined;
  const [textFor, setTextFor] = useState<number | null>(null);
  const colorAt = (i: number) => optionColors[i] ?? DEFAULT_THEME.optionColors[i];
  const fonts = media.filter((m) => mediaKindOf(m.mimeType) === "font");
  useUploadedFont(value("fontMediaId"));

  return (
    <div className="stack">
      <details className="theme-group" open>
        <summary>{f.groups.colors}</summary>
        <div className="stack">
      <div className="theme-grid">
        {THEME_COLOR_FIELDS.map((key) => (
          <div key={key} className="row">
            <span className="row" style={{ gap: 6 }}>
              <OverrideToggle k={key} /> {f.themeKeys[key]}
            </span>
            <input type="color" aria-label={f.themeKeys[key]} value={value(key)} disabled={isOverride && theme[key] === undefined} onChange={(e) => set(key, e.target.value)} />
          </div>
        ))}
        <div className="row theme-font">
          <OverrideToggle k="fontFamily" />
          <Field label={f.themeKeys.fontFamily}>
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
            <option value="system-ui, sans-serif">{f.fonts.system}</option>
            <option value="Georgia, serif">{f.fonts.serif}</option>
            <option value="'Trebuchet MS', sans-serif">{f.fonts.rounded}</option>
            <option value="'Courier New', monospace">{f.fonts.typewriter}</option>
            <option value="Impact, 'Arial Black', sans-serif">{f.fonts.impact}</option>
            <option value="'Atkinson Hyperlegible', system-ui, sans-serif">{f.fonts.readable}</option>
            <option value="'Pixelify Sans', system-ui, sans-serif">{f.fonts.pixel}</option>
            <option value={CODE_FONT}>{f.fonts.code}</option>
          </select>
          </Field>
        </div>
      </div>
      <div className="row">
        <span className="row" style={{ gap: 6 }}>
          <OverrideToggle k="optionColors" /> {f.themeKeys.optionColors}
        </span>
        {Array.from({ length: MAX_OPTIONS }, (_, i) => (
          <span key={i} className="answer-color-pair">
            <input
              type="color"
              title={f.answerColor(OPTION_LETTERS[i])}
              aria-label={f.answerColor(OPTION_LETTERS[i])}
              value={colorAt(i)}
              disabled={answerColorsOff}
              onChange={(e) => {
                const next = Array.from({ length: MAX_OPTIONS }, (_, k) => colorAt(k));
                next[i] = e.target.value;
                set("optionColors", next);
              }}
            />
            <button
              type="button"
              className="answer-text-chip"
              title={f.answerTextButton(OPTION_LETTERS[i])}
              aria-label={f.answerTextButton(OPTION_LETTERS[i])}
              disabled={answerColorsOff}
              style={{ background: colorAt(i), color: answerTextColor({ optionColors, optionTextColors }, i) }}
              onClick={() => setTextFor(i)}
            >
              Aa
            </button>
          </span>
        ))}
      </div>
      {textFor !== null && (
        <AnswerTextPicker
          index={textFor}
          background={colorAt(textFor)}
          side={answerTextSide(Array.from({ length: MAX_OPTIONS }, (_, k) => colorAt(k)))}
          current={optionTextColors[textFor] ?? null}
          shown={answerTextColor({ optionColors, optionTextColors }, textFor)}
          onPick={(c) => {
            const next = Array.from({ length: MAX_OPTIONS }, (_, k) => optionTextColors[k] ?? null);
            next[textFor] = c;
            // Answer colors and their text go together (one override switch).
            onChange({ ...theme, optionColors: Array.from({ length: MAX_OPTIONS }, (_, k) => colorAt(k)), optionTextColors: next.some((x) => x) ? next : null });
          }}
          onClose={() => setTextFor(null)}
        />
      )}
        </div>
      </details>
      <details className="theme-group">
        <summary>{f.groups.boxes}</summary>
        <div className="stack">
      <div className="row theme-font backdrop-fields">
        <OverrideToggle k="surfaces" />
        <Field label={f.themeKeys.surfaces}>
          <select value={value("surfaces") ?? "flat"} disabled={isOverride && theme.surfaces === undefined} onChange={(e) => set("surfaces", e.target.value as SurfaceStyle)}>
            {SURFACE_STYLES.map((k) => <option key={k} value={k}>{f.surfaceKinds[k]}</option>)}
          </select>
        </Field>
      </div>
      <div className="row theme-font backdrop-fields">
        <OverrideToggle k="boxes" />
        <Field label={f.themeKeys.boxes}>
          <select value={value("boxes") ?? "rounded"} disabled={isOverride && theme.boxes === undefined} onChange={(e) => set("boxes", e.target.value as BoxStyle)}>
            {BOX_STYLES.map((k) => <option key={k} value={k}>{f.boxStyles[k]}</option>)}
          </select>
        </Field>
      </div>
      <div className="row theme-font backdrop-fields">
        <OverrideToggle k="wrongMarks" />
        <Field label={f.themeKeys.wrongMarks}>
          <select value={value("wrongMarks") ?? "dim"} disabled={isOverride && theme.wrongMarks === undefined} onChange={(e) => set("wrongMarks", e.target.value as WrongMarks)}>
            {WRONG_MARKS.map((k) => <option key={k} value={k}>{f.wrongKinds[k]}</option>)}
          </select>
        </Field>
      </div>
        </div>
      </details>
      <details className="theme-group">
        <summary>{f.groups.stage}</summary>
        <div className="stack">
      {(["frame", "floor"] as const).map((k) => {
        const kinds = k === "frame" ? FRAME_KINDS : FLOOR_KINDS;
        const set_: { kind: string; color: string } = value(k) ?? (k === "frame" ? DEFAULT_FRAME : DEFAULT_FLOOR);
        const off = isOverride && theme[k] === undefined;
        return (
          <div key={k} className="row theme-font backdrop-fields">
            <OverrideToggle k={k} />
            <Field label={f.themeKeys[k]}>
              <select value={set_.kind} disabled={off} onChange={(e) => set(k, { ...set_, kind: e.target.value })}>
                {kinds.map((kind) => <option key={kind} value={kind}>{f.setKinds[kind]}</option>)}
              </select>
            </Field>
            {set_.kind !== "none" && (
              <input type="color" aria-label={f.setColor(f.themeKeys[k])} title={f.setColor(f.themeKeys[k])} value={set_.color} disabled={off} onChange={(e) => set(k, { ...set_, color: e.target.value })} />
            )}
          </div>
        );
      })}
      <div className="row theme-font backdrop-fields">
        <OverrideToggle k="vignette" />
        <Field label={f.themeKeys.vignette}>
          <select value={value("vignette") ?? "off"} disabled={isOverride && theme.vignette === undefined} onChange={(e) => set("vignette", e.target.value as VignetteKind)}>
            {VIGNETTE_KINDS.map((k) => <option key={k} value={k}>{f.vignetteKinds[k]}</option>)}
          </select>
        </Field>
      </div>
        </div>
      </details>
      <details className="theme-group">
        <summary>{f.groups.effects}</summary>
        <div className="stack">
      <div className="stack backdrop-fields">
        <span className="row" style={{ gap: 6 }}>
          <OverrideToggle k="backdrop" /> <strong>{f.themeKeys.backdrop}</strong>
          <span className="muted">— {f.projectorOnly}</span>
        </span>
        {isOverride && theme.backdrop === undefined ? (
          <span className="muted">{f.usesQuizBackdrop}</span>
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
      <div className="stack backdrop-fields">
        <span className="row" style={{ gap: 6 }}>
          <OverrideToggle k="progress" /> <strong>{f.themeKeys.progress}</strong>
        </span>
        {isOverride && theme.progress === undefined ? (
          <span className="muted">{f.usesQuizCounter}</span>
        ) : (
          <ProgressFields value={value("progress") ?? DEFAULT_PROGRESS} onChange={(p) => set("progress", p)} />
        )}
      </div>
      <div className="stack backdrop-fields">
        <span className="row" style={{ gap: 6 }}>
          <OverrideToggle k="reveal" /> <strong>{f.themeKeys.reveal}</strong>
        </span>
        {isOverride && theme.reveal === undefined ? (
          <span className="muted">{f.usesQuizHighlight}</span>
        ) : (
          <RevealFields value={value("reveal") ?? DEFAULT_REVEAL} onChange={(r) => set("reveal", r)} />
        )}
      </div>
        </div>
      </details>
    </div>
  );
}

// ======================= background effects =======================

const DIRECTION_ARROWS: Record<PatternDirection, string> = {
  up: "↑", down: "↓", left: "←", right: "→", "up-left": "↖", "up-right": "↗", "down-left": "↙", "down-right": "↘",
};

export function Slider({ label, value, min, max, step = 1, unit, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; unit: string; onChange: (v: number) => void;
}) {
  return (
    <label className="field slider">
      <span>{label}: <strong><bdi>{value.toLocaleString(langNow())}{unit}</bdi></strong></span>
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
  const f = useT().editor.fields;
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
        <button type="button" disabled={busy} onClick={() => input.current?.click()}>{busy ? f.uploading : f.uploadPicture}</button>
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
              if (mediaKindOf(m.mimeType) !== "image") setError(f.picturesOnly);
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
      {error && <div className="error" role="alert">{error}</div>}
      {ids.length === 0 && <span className="muted">{f.tickPicture}</span>}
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
  const tf = useT().editor.fields;
  const L = BACKDROP_LIMITS;
  const p = value.pattern;
  const f = value.falling;
  const setP = (patch: Partial<PatternLayer>) => p && onChange({ ...value, pattern: { ...p, ...patch } });
  const setF = (patch: Partial<FallingLayer>) => f && onChange({ ...value, falling: { ...f, ...patch } });
  return (
    <div className="stack">
      {/* ---- pattern layer ---- */}
      <div className="row">
        <Field label={tf.pattern}>
          <select
            value={p?.kind ?? ""}
            onChange={(e) => {
              const kind = e.target.value as PatternKind | "";
              onChange({ ...value, pattern: kind ? { ...(p ?? { ...DEFAULT_PATTERN, color: accent }), kind } : null });
            }}
          >
            <option value="">{tf.none}</option>
            {PATTERN_KINDS.map((k) => <option key={k} value={k}>{tf.patterns[k]}</option>)}
          </select>
        </Field>
        {p?.kind === "image" && (
          <MediaPicker floatLabel={tf.picture} value={p.mediaId} media={media} kinds={["image"]} accept={ACCEPT.image} emptyLabel={tf.choosePicture} onChange={(mediaId) => setP({ mediaId })} onUpload={onUpload} />
        )}
      </div>
      {p?.kind === "matrix" && (
        <>
          <Field label={tf.characters}>
            <input value={p.chars ?? ""} maxLength={MAX_PATTERN_CHARS} placeholder="0 1" dir="ltr" onChange={(e) => setP({ chars: e.target.value })} />
          </Field>
          <span className="muted hint">{tf.charactersHint}</span>
        </>
      )}
      {p && (
        <div className="backdrop-grid">
          <Slider label={tf.size} value={p.size} min={L.patternSize.min} max={L.patternSize.max} unit=" px" onChange={(size) => setP({ size })} />
          <Slider label={tf.speed} value={p.speed} min={L.patternSpeed.min} max={L.patternSpeed.max} unit={tf.pxPerSec} onChange={(speed) => setP({ speed })} />
          <Slider label={tf.opacity} value={Math.round(p.opacity * 100)} min={0} max={100} unit="%" onChange={(o) => setP({ opacity: o / 100 })} />
          <Field label={tf.direction}>
            <select value={p.direction} disabled={p.speed === 0} onChange={(e) => setP({ direction: e.target.value as PatternDirection })}>
              {PATTERN_DIRECTIONS.map((d) => <option key={d} value={d}>{DIRECTION_ARROWS[d]} {tf.directions[d]}</option>)}
            </select>
          </Field>
          {p.kind !== "image" && (
            <label className="field">
              {tf.color}
              <input type="color" value={p.color} onChange={(e) => setP({ color: e.target.value })} />
            </label>
          )}
        </div>
      )}

      {/* ---- falling layer ---- */}
      <label className="row" style={{ gap: 6 }}>
        <input type="checkbox" checked={!!f} onChange={(e) => onChange({ ...value, falling: e.target.checked ? { ...DEFAULT_FALLING } : null })} />
        {tf.falling} <span className="muted">— {tf.fallingHint}</span>
      </label>
      {f && (
        <>
          <PicturePicks ids={f.mediaIds} media={media} onUpload={onUpload} onChange={(mediaIds) => setF({ mediaIds })} />
          <div className="backdrop-grid">
            <Slider label={tf.size} value={f.size} min={L.fallSize.min} max={L.fallSize.max} unit=" px" onChange={(size) => setF({ size })} />
            <Slider label={tf.speed} value={f.speed} min={L.fallSpeed.min} max={L.fallSpeed.max} unit={tf.pxPerSec} onChange={(speed) => setF({ speed })} />
            <Slider label={tf.amount} value={f.density} min={L.density.min} max={L.density.max} unit="" onChange={(density) => setF({ density })} />
            <Slider label={tf.opacity} value={Math.round(f.opacity * 100)} min={5} max={100} unit="%" onChange={(o) => setF({ opacity: o / 100 })} />
            <Slider label={tf.tumbling} value={f.tumble ?? 0} min={0} max={100} unit="%" onChange={(tumble) => setF({ tumble })} />
            <Field label={tf.direction}>
              <select value={f.direction} onChange={(e) => setF({ direction: e.target.value as FallingLayer["direction"] })}>
                <option value="down">↓ {tf.fallDown}</option>
                <option value="up">↑ {tf.riseUp}</option>
              </select>
            </Field>
          </div>
        </>
      )}
    </div>
  );
}

// ======================= counter, highlight, lobby & final =======================

export function ProgressFields({ value, onChange }: { value: ProgressStyle; onChange: (p: ProgressStyle) => void }) {
  const f = useT().editor.fields;
  const L = CELEBRATION_LIMITS.candles;
  return (
    <div className="backdrop-grid">
      <Field label={f.style}>
        <select value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as ProgressKind })}>
          {PROGRESS_KINDS.map((k) => <option key={k} value={k}>{f.progressKinds[k]}</option>)}
        </select>
      </Field>
      {value.kind === "candles" && (
        <>
          <Slider label={f.candles} value={value.count} min={L.min} max={L.max} unit="" onChange={(count) => onChange({ ...value, count })} />
          <label className="row" style={{ gap: 6, alignSelf: "center" }}>
            <input type="checkbox" checked={value.helper} onChange={(e) => onChange({ ...value, helper: e.target.checked })} />
            {f.helperCandle}
          </label>
        </>
      )}
      {value.kind !== "text" && (
        <>
          <label className="field">
            {value.kind === "candles" ? f.flameColor : f.fillColor}
            <input type="color" value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} />
          </label>
          <label className="field">
            {value.kind === "candles" ? f.candleColor : f.trackColor}
            <input type="color" value={value.baseColor} onChange={(e) => onChange({ ...value, baseColor: e.target.value })} />
          </label>
        </>
      )}
      {value.kind === "candles" && (
        <span className="muted" style={{ gridColumn: "1 / -1" }}>{f.candlesHint}</span>
      )}
    </div>
  );
}

export function RevealFields({ value, onChange }: { value: RevealStyle; onChange: (r: RevealStyle) => void }) {
  const f = useT().editor.fields;
  return (
    <div className="backdrop-grid">
      <Field label={f.style}>
        <select value={value.kind} onChange={(e) => onChange({ ...value, kind: e.target.value as RevealKind })}>
          {REVEAL_KINDS.map((k) => <option key={k} value={k}>{f.revealKinds[k]}</option>)}
        </select>
      </Field>
      <label className="field">
        {f.color}
        <input type="color" value={value.color} onChange={(e) => onChange({ ...value, color: e.target.value })} />
      </label>
    </div>
  );
}

// ======================= battle royale =======================

const RULE_DEFAULTS: Record<EliminationType, number> = { percent: 25, min_points: 1000, bottom_n: 1 };

export function EliminationField({ rule, onChange, label, noneLabel }: {
  rule: EliminationRule | null;
  onChange: (r: EliminationRule | null) => void;
  label?: string;
  /** null: no "none" choice. */
  noneLabel?: string | null;
}) {
  const t = useT();
  const f = t.editor.fields;
  label ??= f.elimination;
  if (noneLabel === undefined) noneLabel = f.noElimination;
  return (
    <div className="stack">
      <div className="row">
        <Field label={label}>
          <select
            value={rule?.type ?? ""}
            onChange={(e) => {
              const type = e.target.value as EliminationType | "";
              onChange(type ? { type, value: rule?.type === type ? rule.value : RULE_DEFAULTS[type] } : null);
            }}
          >
            {noneLabel !== null && <option value="">{noneLabel}</option>}
            {(Object.keys(RULE_DEFAULTS) as EliminationType[]).map((k) => (
              <option key={k} value={k}>{f.rules[k].label}</option>
            ))}
          </select>
        </Field>
        {rule && (
          <Field label={f.rules[rule.type].unit} style={{ maxWidth: 160 }}>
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
          </Field>
        )}
      </div>
      {rule && (
        <span className="muted">
          {ruleText(t, rule)}. {f.tiesHint}
        </span>
      )}
    </div>
  );
}
