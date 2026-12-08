import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { TopBar } from "./Home";
import Backdrop from "../components/Backdrop";
import { ProgressCounter, useUploadedFont } from "../components/ThemeExtras";
import QuestionStage from "../components/QuestionStage";
import QuestionMedia from "../components/QuestionMedia";
import { api, editLink, hostLink, keyFromHash, saveMyQuiz, forgetMyQuiz, themeStyle, OPTION_LETTERS } from "../lib";
import {
  DEFAULT_THEME,
  MAX_OPTIONS,
  MIN_OPTIONS,
  MAX_TIME_LIMIT_SEC,
  MIN_TIME_LIMIT_SEC,
  TRANSITIONS,
  ELIMINATION_LIMITS,
  describeRule,
  mergeTheme,
  cleanThemeMedia,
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
  DEFAULT_CELEBRATION,
  type ProgressKind,
  type ProgressStyle,
  type RevealKind,
  type RevealStyle,
  type Celebration,
  type LobbyGreeting,
  MEDIA_MIME,
  type MediaKind,
  type EliminationRule,
  type MusicScreen,
  type MusicSlot,
  type EliminationType,
  type MediaInfo,
  type QuestionInput,
  type QuizInput,
  type Theme,
  type ThemeOverride,
  type Transition,
} from "../../../shared/types";

const TRANSITION_LABELS: Record<Transition, string> = {
  none: "None",
  fade: "Fade",
  "slide-left": "Slide from right",
  "slide-up": "Slide up",
  zoom: "Zoom",
  flip: "Flip",
};

function newQuestion(): QuestionInput {
  return {
    text: "",
    timeLimitSec: 20,
    music: null,
    transition: null,
    theme: null,
    eliminationAfter: null,
    mediaId: null,
    timerStart: "with_question",
    shuffleAnswers: true,
    options: [
      { text: "", isCorrect: true, mediaId: null, pinned: false },
      { text: "", isCorrect: false, mediaId: null, pinned: false },
      { text: "", isCorrect: false, mediaId: null, pinned: false },
      { text: "", isCorrect: false, mediaId: null, pinned: false },
    ],
  };
}

export default function Editor() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const editKey = useMemo(keyFromHash, []);
  const [draft, setDraft] = useState<QuizInput | null>(null);
  const [hostKey, setHostKey] = useState("");
  const [media, setMedia] = useState<MediaInfo[]>([]);
  const [selected, setSelected] = useState<"settings" | number>("settings");
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [previewKey, setPreviewKey] = useState(0);

  useEffect(() => {
    api
      .loadForEdit(id, editKey)
      .then(({ quiz, hostKey, media }) => {
        const { id: _id, createdAt: _c, updatedAt: _u, ...input } = quiz;
        setDraft(input);
        setHostKey(hostKey);
        setMedia(media);
        saveMyQuiz({ id, title: quiz.title, editKey, hostKey });
      })
      .catch((e) => setLoadError(e.message));
  }, [id, editKey]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (loadError) {
    return (
      <div className="page">
        <TopBar />
        <div className="card error">Could not open this quiz: {loadError}</div>
      </div>
    );
  }
  if (!draft) return <div className="page"><TopBar /><p className="muted">Loading…</p></div>;

  const update = (patch: Partial<QuizInput>) => {
    setDraft({ ...draft, ...patch });
    setDirty(true);
    setStatus("");
  };
  const updateQuestion = (i: number, patch: Partial<QuestionInput>) => {
    const questions = draft.questions.slice();
    questions[i] = { ...questions[i], ...patch };
    update({ questions });
  };

  async function save() {
    setError("");
    setStatus("Saving…");
    try {
      const { quiz } = await api.saveQuiz(id, editKey, draft!);
      const { id: _id, createdAt: _c, updatedAt: _u, ...input } = quiz;
      setDraft(input);
      setDirty(false);
      setStatus("Saved ✓");
      saveMyQuiz({ id, title: quiz.title, editKey, hostKey });
    } catch (e: any) {
      setStatus("");
      setError(e.message);
    }
  }

  async function remove() {
    if (!confirm("Delete this quiz permanently? This cannot be undone.")) return;
    await api.deleteQuiz(id, editKey);
    forgetMyQuiz(id);
    navigate("/create");
  }

  const q = typeof selected === "number" ? draft.questions[selected] : null;

  return (
    <div className="page" style={{ maxWidth: 1300 }}>
      <TopBar>
        <span className={`save-state ${error ? "error" : "muted"}`}>{error || status || (dirty ? "Unsaved changes" : "")}</span>
        <button onClick={() => navigate(`/host/${id}#key=${encodeURIComponent(hostKey)}`)} disabled={dirty} title={dirty ? "Save first" : ""}>
          Host this quiz
        </button>
        <button className="primary" onClick={save} disabled={!dirty}>Save</button>
      </TopBar>

      <div className="editor">
        {/* ---------- sidebar ---------- */}
        <div className="stack">
          <div className="qlist">
            <button className={selected === "settings" ? "active" : ""} onClick={() => setSelected("settings")}>
              ⚙️ <span className="qtext">Quiz settings</span>
            </button>
            {draft.questions.map((qu, i) => (
              <Fragment key={i}>
                <button className={selected === i ? "active" : ""} onClick={() => setSelected(i)}>
                  <strong>{i + 1}.</strong> <span className="qtext">{qu.text || <em className="muted">Untitled question</em>}</span>
                </button>
                {draft.mode === "battle_royale" && qu.eliminationAfter && i < draft.questions.length - 1 && (
                  <div className="elim-divider" title="End of group">⚔ {describeRule(qu.eliminationAfter)}</div>
                )}
              </Fragment>
            ))}
          </div>
          <button
            onClick={() => {
              update({ questions: [...draft.questions, newQuestion()] });
              setSelected(draft.questions.length);
            }}
          >
            ＋ Add question
          </button>
        </div>

        {/* ---------- main panel ---------- */}
        <div className="stack">
          {selected === "settings" ? (
            <QuizSettings
              draft={draft}
              update={update}
              media={media}
              quizId={id}
              editKey={editKey}
              hostKey={hostKey}
              onMedia={(m) => {
                setMedia(m);
                // The server already removed a deleted track from saved slots; mirror that in the draft.
                const ids = new Set(m.map((x) => x.id));
                const images = new Set(m.filter((x) => mediaKindOf(x.mimeType) === "image").map((x) => x.id));
                const fonts = new Set(m.filter((x) => mediaKindOf(x.mimeType) === "font").map((x) => x.id));
                setDraft((d) => d && {
                  ...d,
                  theme: cleanThemeMedia(d.theme, images, fonts),
                  music: scrubMusic(d.music, ids),
                  questions: d.questions.map((q) => {
                    const qm = q.music && scrubMusic(q.music, ids);
                    return {
                      ...q,
                      music: qm && Object.keys(qm).length ? qm : null,
                      theme: cleanThemeMedia(q.theme, images, fonts),
                      mediaId: q.mediaId && ids.has(q.mediaId) ? q.mediaId : null,
                      options: q.options.map((o) => ({ ...o, mediaId: o.mediaId && ids.has(o.mediaId) ? o.mediaId : null })),
                    };
                  }),
                });
              }}
              onDelete={remove}
            />
          ) : (
            q && (
              <QuestionEditor
                index={selected as number}
                count={draft.questions.length}
                q={q}
                quizTheme={draft.theme}
                quizTransition={draft.transition}
                royale={draft.mode === "battle_royale"}
                media={media}
                onUpload={async (file) => {
                  const m = await api.uploadMedia(id, editKey, file);
                  setMedia((list) => [...list, m]);
                  return m;
                }}
                onChange={(patch) => updateQuestion(selected as number, patch)}
                onMove={(dir) => {
                  const i = selected as number;
                  const j = i + dir;
                  if (j < 0 || j >= draft.questions.length) return;
                  const questions = draft.questions.slice();
                  [questions[i], questions[j]] = [questions[j], questions[i]];
                  update({ questions });
                  setSelected(j);
                }}
                onDuplicate={() => {
                  const i = selected as number;
                  const questions = draft.questions.slice();
                  questions.splice(i + 1, 0, structuredClone(questions[i]));
                  update({ questions });
                  setSelected(i + 1);
                }}
                onDelete={() => {
                  const i = selected as number;
                  update({ questions: draft.questions.filter((_, k) => k !== i) });
                  setSelected(draft.questions.length > 1 ? Math.max(0, i - 1) : "settings");
                }}
                previewKey={previewKey}
                replayPreview={() => setPreviewKey((k) => k + 1)}
              />
            )
          )}
        </div>
      </div>
    </div>
  );
}

// ======================= quiz settings =======================

function QuizSettings(props: {
  draft: QuizInput;
  update: (p: Partial<QuizInput>) => void;
  media: MediaInfo[];
  quizId: string;
  editKey: string;
  hostKey: string;
  onMedia: (m: MediaInfo[]) => void;
  onDelete: () => void;
}) {
  const { draft, update, media } = props;
  return (
    <>
      <div className="card stack">
        <h2>Quiz settings</h2>
        <label className="field">
          Title
          <input value={draft.title} maxLength={200} onChange={(e) => update({ title: e.target.value })} />
        </label>
        <label className="field">
          Description
          <textarea rows={2} value={draft.description} maxLength={2000} onChange={(e) => update({ description: e.target.value })} />
        </label>
        <label className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
          <input type="checkbox" checked={draft.isPublic} onChange={(e) => update({ isPublic: e.target.checked })} />
          <span>
            <strong>Public</strong> <span className="muted">— listed for every hoster. Private quizzes can only be hosted with the host link below.</span>
          </span>
        </label>
        <label className="field" style={{ maxWidth: 420 }}>
          Game mode
          <select value={draft.mode} onChange={(e) => update({ mode: e.target.value as QuizInput["mode"] })}>
            <option value="classic">Classic — everyone plays every question</option>
            <option value="battle_royale">Battle Royale — eliminations between groups</option>
          </select>
        </label>
        {draft.mode === "battle_royale" && (
          <p className="muted" style={{ margin: 0 }}>
            Open a question and set "Elimination after this question" to end a group there. The game ends early when one player is left.
          </p>
        )}
        <label className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
          <input type="checkbox" checked={draft.shuffleQuestions} onChange={(e) => update({ shuffleQuestions: e.target.checked })} />
          <span>
            <strong>Shuffle questions</strong>{" "}
            <span className="muted">
              — play the questions in a new random order each game
              {draft.mode === "battle_royale" ? ", mixed only within each group so every elimination still comes after the same number of questions" : ""}.
            </span>
          </span>
        </label>
        <div className="row">
          <label className="field">
            Default transition
            <select value={draft.transition} onChange={(e) => update({ transition: e.target.value as Transition })}>
              {TRANSITIONS.map((t) => <option key={t} value={t}>{TRANSITION_LABELS[t]}</option>)}
            </select>
          </label>
        </div>
      </div>

      <div className="card stack">
        <h3>Default theme</h3>
        <ThemeFields
          theme={draft.theme}
          media={media}
          onUpload={async (file) => {
            const m = await api.uploadMedia(props.quizId, props.editKey, file);
            props.onMedia([...media, m]);
            return m;
          }}
          onChange={(theme) => update({ theme: theme as Theme })}
        />
        <ThemePreview theme={draft.theme} />
        <div><button onClick={() => update({ theme: DEFAULT_THEME })}>Reset to default theme</button></div>
      </div>

      <ScreensCard
        theme={draft.theme}
        media={media}
        onUpload={async (file) => {
          const m = await api.uploadMedia(props.quizId, props.editKey, file);
          props.onMedia([...media, m]);
          return m;
        }}
        onChange={(patch) => update({ theme: { ...draft.theme, ...patch } })}
      />

      <MediaManager {...props} />

      <div className="card stack">
        <h3>Music per screen</h3>
        <p className="muted" style={{ margin: 0 }}>
          A screen without its own track plays the default track. Questions can override question, reveal and leaderboard music
          {draft.mode === "battle_royale" ? " (and the elimination music for the group they end)" : ""}.
        </p>
        <MusicSlots
          screens={["default", "lobby", "question", "reveal", "leaderboard", ...(draft.mode === "battle_royale" ? ["elimination" as const] : []), "final"]}
          value={draft.music}
          media={media}
          emptyLabel={(k) => (k === "default" ? "No music" : "Default track")}
          onChange={(music) => update({ music })}
        />
      </div>

      <div className="card stack">
        <h3>Links</h3>
        <p className="muted" style={{ margin: 0 }}>Anyone with the edit link can change or delete this quiz. Anyone with the host link can host it.</p>
        <CopyLink label="Edit link" value={editLink(props.quizId, props.editKey)} />
        <CopyLink label="Host link" value={hostLink(props.quizId, props.hostKey)} />
      </div>

      <div className="card row" style={{ justifyContent: "space-between" }}>
        <span className="muted">Delete this quiz and all of its uploaded music.</span>
        <button className="danger" onClick={props.onDelete}>Delete quiz</button>
      </div>
    </>
  );
}

function CopyLink({ label, value }: { label: string; value: string }) {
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

function MediaManager({ quizId, editKey, media, onMedia }: { quizId: string; editKey: string; media: MediaInfo[]; onMedia: (m: MediaInfo[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const m = await api.uploadMedia(quizId, editKey, file);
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
              await api.deleteMedia(quizId, editKey, m.id);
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

const KIND_ICON: Record<MediaKind, string> = { image: "🖼️", video: "🎬", audio: "🎵", font: "🔤" };
const FONT_ACCEPT = ".woff2,.woff,.ttf,.otf";

const ACCEPT = {
  all: [...MEDIA_MIME.image, ...MEDIA_MIME.video, "audio/*", FONT_ACCEPT].join(","),
  question: [...MEDIA_MIME.image, ...MEDIA_MIME.video, "audio/*"].join(","),
  image: MEDIA_MIME.image.join(","),
};

function MediaThumb({ m }: { m: MediaInfo }) {
  const kind = mediaKindOf(m.mimeType);
  if (kind === "image") return <img src={m.url} alt="" className="media-thumb" />;
  if (kind === "video") return <video src={m.url} controls preload="metadata" className="media-thumb" />;
  if (kind === "font") return <FontSample m={m} />;
  return <audio src={m.url} controls preload="none" style={{ height: 32 }} />;
}

function FontSample({ m }: { m: MediaInfo }) {
  useUploadedFont(m.id);
  return <span className="font-sample" style={{ fontFamily: `"${uploadedFontFamily(m.id)}", sans-serif` }}>Aa אב 123</span>;
}

/** Pick from the library (filtered to `kinds`) or upload a new file straight away. */
function MediaPicker({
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

const SCREEN_LABELS: Record<"default" | MusicScreen, string> = {
  default: "Default track",
  lobby: "Lobby",
  question: "Question",
  reveal: "Answer reveal",
  leaderboard: "Leaderboard",
  elimination: "Elimination",
  final: "Final results",
};

/** One row per screen: a track picker plus a loop / play-once toggle. */
function MusicSlots<K extends "default" | MusicScreen>(props: {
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
      {media.length === 0 && <span className="muted">Upload tracks in the Media library (Quiz settings) to pick them here.</span>}
    </div>
  );
}

/** Drops slots that point at a track no longer in the library. */
function scrubMusic<T extends Partial<Record<string, MusicSlot>>>(music: T, ids: Set<string>): T {
  return Object.fromEntries(Object.entries(music).filter(([, s]) => s && ids.has(s.mediaId))) as T;
}

// ======================= theme fields =======================

const THEME_COLOR_FIELDS: { key: keyof Theme; label: string }[] = [
  { key: "background", label: "Background" },
  { key: "surface", label: "Panels" },
  { key: "text", label: "Text" },
  { key: "accent", label: "Accent (timer, code)" },
];

/**
 * Edits a full theme, or (with `base`) a partial override where each field can
 * be switched between "use quiz default" and a custom value.
 */
function ThemeFields({ theme, base, media, onUpload, onChange }: {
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

const PATTERN_LABELS: Record<PatternKind, string> = {
  stripes: "Diagonal stripes",
  squares: "Checkered squares",
  diamonds: "Diamonds",
  dots: "Dots",
  stars: "Six-pointed stars",
  flames: "Flickering flames",
  image: "My picture, repeated",
};

const DIRECTION_LABELS: Record<PatternDirection, string> = {
  up: "↑ Up", down: "↓ Down", left: "← Left", right: "→ Right",
  "up-left": "↖ Up-left", "up-right": "↗ Up-right", "down-left": "↙ Down-left", "down-right": "↘ Down-right",
};

function Slider({ label, value, min, max, step = 1, unit, onChange }: {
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
function PicturePicks({ ids, media, onUpload, onChange }: {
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

function BackdropFields({ value, accent, media, onUpload, onChange }: {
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

const PROGRESS_LABELS: Record<ProgressKind, string> = { text: "Text (Question 3 / 20)", bar: "Progress bar", candles: "Candles lighting up" };
const REVEAL_LABELS: Record<RevealKind, string> = { outline: "Outline", glow: "Soft glow", pulse: "Pulsing glow", flicker: "Candle-like flicker" };

function ProgressFields({ value, onChange }: { value: ProgressStyle; onChange: (p: ProgressStyle) => void }) {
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

function RevealFields({ value, onChange }: { value: RevealStyle; onChange: (r: RevealStyle) => void }) {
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

/** A half-size projector preview of a theme: top bar counter, background effects and the reveal highlight. */
function ThemePreview({ theme }: { theme: Theme }) {
  const [reveal, setReveal] = useState(true);
  useUploadedFont(theme.fontMediaId);
  return (
    <div className="stack">
      <label className="row" style={{ gap: 6 }}>
        <input type="checkbox" checked={reveal} onChange={(e) => setReveal(e.target.checked)} /> Preview the answer reveal
      </label>
      <div className="preview-frame">
        <div className={`stage reveal-${theme.reveal?.kind ?? "outline"}`} style={{ ...themeStyle(theme), zoom: 0.5, height: "200%" }}>
          <Backdrop backdrop={theme.backdrop} />
          <div className="stage-bar">
            <span className="pill">Theme preview</span>
            <ProgressCounter style={theme.progress} index={4} total={10} />
          </div>
          <div className="stage-body">
            <QuestionStage
              text="Which of these is correct?"
              options={[0, 1, 2, 3].map((i) => ({ text: `Option ${OPTION_LETTERS[i]}`, isCorrect: i === 0, mediaUrl: null }))}
              secondsLeft={reveal ? null : 20}
              totalSeconds={30}
              reveal={reveal ? { counts: [7, 2, 1, 0] } : null}
              media={null}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Quiz-wide extras for the lobby and final screens. */
function ScreensCard({ theme, media, onUpload, onChange }: {
  theme: Theme;
  media: MediaInfo[];
  onUpload: (file: File) => Promise<MediaInfo>;
  onChange: (patch: Partial<Theme>) => void;
}) {
  const lobby: LobbyGreeting = theme.lobby ?? { message: "", mediaId: null };
  const setLobby = (patch: Partial<LobbyGreeting>) => {
    const next = { ...lobby, ...patch };
    onChange({ lobby: next.message || next.mediaId ? next : null });
  };
  const c = theme.celebration;
  const L = CELEBRATION_LIMITS;
  const setC = (patch: Partial<Celebration>) => c && onChange({ celebration: { ...c, ...patch } });
  return (
    <div className="card stack">
      <h3>Lobby and final screen</h3>
      <div className="row">
        <label className="field" style={{ flex: 2 }}>
          Lobby greeting <span className="muted">— shown above the join code</span>
          <input type="text" maxLength={L.messageLength} placeholder="e.g. Welcome!" value={lobby.message} onChange={(e) => setLobby({ message: e.target.value })} />
        </label>
        <label className="field">
          Picture beside it
          <MediaPicker value={lobby.mediaId} media={media} kinds={["image"]} accept={ACCEPT.image} emptyLabel="No picture" onChange={(mediaId) => setLobby({ mediaId })} onUpload={onUpload} />
        </label>
      </div>
      <label className="row" style={{ gap: 6 }}>
        <input type="checkbox" checked={!!c} onChange={(e) => onChange({ celebration: e.target.checked ? { ...DEFAULT_CELEBRATION } : null })} />
        <strong>Final results celebration</strong> <span className="muted">— pictures pour down once when the podium appears</span>
      </label>
      {c && (
        <>
          <PicturePicks ids={c.mediaIds} media={media} onUpload={onUpload} onChange={(mediaIds) => setC({ mediaIds })} />
          <div className="backdrop-grid">
            <Slider label="How many" value={c.count} min={L.count.min} max={L.count.max} unit="" onChange={(count) => setC({ count })} />
            <Slider label="Size" value={c.size} min={L.size.min} max={L.size.max} unit=" px" onChange={(size) => setC({ size })} />
            <Slider label="Speed" value={c.speed} min={L.speed.min} max={L.speed.max} unit=" px/s" onChange={(speed) => setC({ speed })} />
            <Slider label="Released over" value={c.durationSec} min={L.durationSec.min} max={L.durationSec.max} unit=" s" onChange={(durationSec) => setC({ durationSec })} />
            <Slider label="3D tumbling" value={c.tumble ?? 0} min={0} max={100} unit="%" onChange={(tumble) => setC({ tumble })} />
          </div>
        </>
      )}
    </div>
  );
}

// ======================= battle royale =======================

const RULE_LABELS: Record<EliminationType, { label: string; unit: string; default: number }> = {
  percent: { label: "A percentage of remaining players", unit: "%", default: 25 },
  min_points: { label: "Players below a total score", unit: "points", default: 1000 },
  bottom_n: { label: "A number of lowest-ranked players", unit: "players", default: 1 },
};

function EliminationField({ rule, onChange }: { rule: EliminationRule | null; onChange: (r: EliminationRule | null) => void }) {
  return (
    <div className="stack">
      <div className="row">
        <label className="field">
          Elimination after this question (ends a group)
          <select
            value={rule?.type ?? ""}
            onChange={(e) => {
              const type = e.target.value as EliminationType | "";
              onChange(type ? { type, value: rule?.type === type ? rule.value : RULE_LABELS[type].default } : null);
            }}
          >
            <option value="">No elimination — group continues</option>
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

// ======================= question editor =======================

function QuestionEditor(props: {
  index: number;
  count: number;
  q: QuestionInput;
  quizTheme: Theme;
  quizTransition: Transition;
  royale: boolean;
  media: MediaInfo[];
  onUpload: (file: File) => Promise<MediaInfo>;
  onChange: (p: Partial<QuestionInput>) => void;
  onMove: (dir: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  previewKey: number;
  replayPreview: () => void;
}) {
  const { q, index, onChange } = props;
  const theme = mergeTheme(props.quizTheme, q.theme);
  const transition = q.transition ?? props.quizTransition;
  const urlOf = (mediaId: string | null) => props.media.find((m) => m.id === mediaId)?.url ?? null;
  const qMedia = props.media.find((m) => m.id === q.mediaId);
  const qKind = qMedia ? mediaKindOf(qMedia.mimeType) : null;

  const setOption = (i: number, patch: Partial<QuestionInput["options"][number]>) => {
    const options = q.options.slice();
    options[i] = { ...options[i], ...patch };
    onChange({ options });
  };

  return (
    <>
      <div className="card stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h2 style={{ margin: 0 }}>Question {index + 1}</h2>
          <div className="row">
            <button onClick={() => props.onMove(-1)} disabled={index === 0}>↑</button>
            <button onClick={() => props.onMove(1)} disabled={index === props.count - 1}>↓</button>
            <button onClick={props.onDuplicate}>Duplicate</button>
            <button className="danger" onClick={props.onDelete}>Delete</button>
          </div>
        </div>
        <label className="field">
          Question
          <textarea rows={2} value={q.text} maxLength={500} onChange={(e) => onChange({ text: e.target.value })} placeholder="Type the question shown on the big screen" />
        </label>
        <div className="field">
          Picture, video or sound clip (shown on the big screen)
          <div className="row">
            <MediaPicker
              value={q.mediaId}
              media={props.media}
              kinds={["image", "video", "audio"]}
              accept={ACCEPT.question}
              emptyLabel="None"
              onChange={(mediaId) => onChange({ mediaId })}
              onUpload={props.onUpload}
            />
          </div>
        </div>
        {(qKind === "video" || qKind === "audio") && (
          <fieldset className="choice-group">
            <legend>Answer timer starts</legend>
            <label>
              <input type="radio" checked={q.timerStart === "with_question"} onChange={() => onChange({ timerStart: "with_question" })} />{" "}
              With the question — players can answer while the clip plays
            </label>
            <label>
              <input type="radio" checked={q.timerStart === "after_media"} onChange={() => onChange({ timerStart: "after_media" })} />{" "}
              When the clip ends — players watch or listen first
            </label>
          </fieldset>
        )}
        <label className="field" style={{ maxWidth: 220 }}>
          Time limit (seconds)
          <input
            type="number"
            min={MIN_TIME_LIMIT_SEC}
            max={MAX_TIME_LIMIT_SEC}
            value={q.timeLimitSec}
            onChange={(e) => onChange({ timeLimitSec: Math.max(MIN_TIME_LIMIT_SEC, Math.min(MAX_TIME_LIMIT_SEC, Number(e.target.value) || MIN_TIME_LIMIT_SEC)) })}
          />
        </label>

        <div className="stack">
          <span className="muted">Options — tick every correct answer (any one of them scores). An answer can have a picture; with a picture, text is optional.</span>
          <label className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
            <input type="checkbox" checked={q.shuffleAnswers} onChange={(e) => onChange({ shuffleAnswers: e.target.checked })} />
            <span>
              <strong>Shuffle answers</strong>{" "}
              <span className="muted">
                {q.shuffleAnswers
                  ? "— a new random order each game. Tick \"Keep in place\" on an answer like \"All of the above\" to keep it where it is."
                  : "— off: the answers appear in the order written here."}
              </span>
            </span>
          </label>
          {q.options.map((o, i) => (
            <div key={i} className="option-row">
              <div className="swatch" style={{ background: theme.optionColors[i] }}>{OPTION_LETTERS[i]}</div>
              <input
                value={o.text}
                maxLength={200}
                placeholder={o.mediaId ? `Option ${OPTION_LETTERS[i]} (optional)` : `Option ${OPTION_LETTERS[i]}`}
                onChange={(e) => setOption(i, { text: e.target.value })}
              />
              <label className="row" style={{ gap: 6 }}>
                <input type="checkbox" checked={o.isCorrect} onChange={(e) => setOption(i, { isCorrect: e.target.checked })} /> Correct
              </label>
              <button onClick={() => onChange({ options: q.options.filter((_, k) => k !== i) })} disabled={q.options.length <= MIN_OPTIONS}>✕</button>
              <span className="row option-media" style={{ gap: 6 }}>
                {o.mediaId && urlOf(o.mediaId) && <img src={urlOf(o.mediaId)!} alt="" className="option-thumb" />}
                <MediaPicker
                  compact
                  value={o.mediaId}
                  media={props.media}
                  kinds={["image"]}
                  accept={ACCEPT.image}
                  emptyLabel="No picture"
                  onChange={(mediaId) => setOption(i, { mediaId })}
                  onUpload={props.onUpload}
                />
                {q.shuffleAnswers && (
                  <label className="row" style={{ gap: 6 }} title="This answer keeps its position when the others are shuffled">
                    <input type="checkbox" checked={o.pinned} onChange={(e) => setOption(i, { pinned: e.target.checked })} /> Keep in place
                  </label>
                )}
              </span>
            </div>
          ))}
          <div>
            <button onClick={() => onChange({ options: [...q.options, { text: "", isCorrect: false, mediaId: null, pinned: false }] })} disabled={q.options.length >= MAX_OPTIONS}>
              ＋ Add option
            </button>
          </div>
        </div>
      </div>

      {props.royale && (
        <div className="card stack">
          <h3>⚔ Battle Royale</h3>
          {index === props.count - 1 ? (
            <p className="muted" style={{ margin: 0 }}>This is the last question: the game ends here, so there is no elimination after it.</p>
          ) : (
            <EliminationField rule={q.eliminationAfter} onChange={(eliminationAfter) => onChange({ eliminationAfter })} />
          )}
        </div>
      )}

      <div className="card stack">
        <h3>Presentation</h3>
        <div className="row">
          <label className="field">
            Transition
            <select value={q.transition ?? ""} onChange={(e) => onChange({ transition: (e.target.value || null) as Transition | null })}>
              <option value="">Quiz default ({TRANSITION_LABELS[props.quizTransition]})</option>
              {TRANSITIONS.map((t) => <option key={t} value={t}>{TRANSITION_LABELS[t]}</option>)}
            </select>
          </label>
        </div>
        <span className="muted">Theme — tick a field to override the quiz default for this question</span>
        <ThemeFields
          theme={q.theme ?? {}}
          base={props.quizTheme}
          media={props.media}
          onUpload={props.onUpload}
          onChange={(t) => onChange({ theme: Object.keys(t).length ? t : null })}
        />
      </div>

      <div className="card stack">
        <h3>Music for this question</h3>
        <MusicSlots
          screens={["question", "reveal", "leaderboard", ...(props.royale && q.eliminationAfter && index < props.count - 1 ? ["elimination" as const] : [])]}
          value={q.music ?? {}}
          media={props.media}
          emptyLabel={() => "Quiz setting"}
          onChange={(m) => onChange({ music: Object.keys(m).length ? m : null })}
        />
      </div>

      <div className="card stack">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <h3 style={{ margin: 0 }}>Preview</h3>
          <button onClick={props.replayPreview}>▶ Replay transition</button>
        </div>
        <div className="preview-frame">
          <div className="stage" style={{ ...themeStyle(theme), zoom: 0.5, height: "200%" }}>
            <Backdrop backdrop={theme.backdrop} />
            <div key={`${props.previewKey}-${transition}`} className={`stage-body aq-enter-${transition}`} style={{ paddingTop: 32 }}>
              <QuestionStage
                text={q.text || "Your question here"}
                options={q.options.map((o, i) => ({ ...o, text: o.text || (o.mediaId ? "" : `Option ${OPTION_LETTERS[i]}`), mediaUrl: urlOf(o.mediaId) }))}
                secondsLeft={q.timeLimitSec}
                totalSeconds={q.timeLimitSec}
                media={qMedia && qKind ? <QuestionMedia media={{ url: qMedia.url, kind: qKind }} /> : null}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
