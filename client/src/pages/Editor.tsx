import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { TopBar } from "./Home";
import { Lobby, Final } from "./HostGame";
import QuestionStage from "../components/QuestionStage";
import QuestionMedia from "../components/QuestionMedia";
import { Celebration } from "../components/ThemeExtras";
import { api, editLink, hostLink, keyFromHash, saveMyQuiz, forgetMyQuiz, OPTION_LETTERS } from "../lib";
import {
  ACCEPT,
  CopyLink,
  EliminationField,
  MediaManager,
  MediaPicker,
  MusicSlots,
  PicturePicks,
  Slider,
  ThemeFields,
  TRANSITION_LABELS,
  scrubMusic,
} from "../editor/fields";
import { MediaMenu } from "../editor/MediaMenu";
import { Rail, isBlankQuestion, questionProblem } from "../editor/Rail";
import { Inspector, PhoneFrame, ProjectorPeek, StageFrame, sampleHostState, sampleJoin, samplePlayerState, useNarrow } from "../editor/preview";
import { THEME_PRESETS, applyPreset } from "../editor/presets";
import {
  DEFAULT_THEME,
  MAX_OPTIONS,
  MIN_OPTIONS,
  MAX_TIME_LIMIT_SEC,
  MIN_TIME_LIMIT_SEC,
  TRANSITIONS,
  CELEBRATION_LIMITS,
  DEFAULT_CELEBRATION,
  mergeTheme,
  cleanThemeMedia,
  mediaKindOf,
  type Celebration as CelebrationConfig,
  type LobbyGreeting,
  type MediaInfo,
  type QuestionInput,
  type QuizInput,
  type Theme,
  type Transition,
} from "../../../shared/types";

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

type Tab = "questions" | "screens" | "theme" | "settings";
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "questions", label: "Questions", icon: "❓" },
  { id: "screens", label: "Lobby & final", icon: "🏁" },
  { id: "theme", label: "Theme", icon: "🎨" },
  { id: "settings", label: "Settings", icon: "⚙️" },
];

type Upload = (file: File) => Promise<MediaInfo>;

export default function Editor() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const editKey = useMemo(keyFromHash, []);
  const [draft, setDraft] = useState<QuizInput | null>(null);
  const [hostKey, setHostKey] = useState("");
  const [media, setMedia] = useState<MediaInfo[]>([]);
  const [tab, setTab] = useState<Tab>("questions");
  const [selected, setSelected] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    api
      .loadForEdit(id, editKey)
      .then(({ quiz, hostKey, media }) => {
        const { id: _id, createdAt: _c, updatedAt: _u, ...input } = quiz;
        // A new quiz starts with one empty question, so there is always something on the stage.
        setDraft(input.questions.length ? input : { ...input, questions: [newQuestion()] });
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

  // Ctrl/Cmd+S saves.
  const saveRef = useRef<() => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
    setDraft((d) => d && { ...d, ...patch });
    setDirty(true);
    setStatus("");
  };
  const updateQuestion = (i: number, patch: Partial<QuestionInput>) => {
    setDraft((d) => {
      if (!d) return d;
      const questions = d.questions.slice();
      questions[i] = { ...questions[i], ...patch };
      return { ...d, questions };
    });
    setDirty(true);
    setStatus("");
  };
  const setTheme = (theme: Theme) => update({ theme });

  async function save() {
    if (!dirty || !draft) return;
    setError("");
    setStatus("Saving…");
    try {
      // Questions nobody started on are left out.
      const { quiz } = await api.saveQuiz(id, editKey, { ...draft, questions: draft.questions.filter((q) => !isBlankQuestion(q)) });
      const { id: _id, createdAt: _c, updatedAt: _u, ...input } = quiz;
      setDraft(input.questions.length ? input : { ...input, questions: [newQuestion()] });
      setDirty(false);
      setStatus("Saved ✓");
      saveMyQuiz({ id, title: quiz.title, editKey, hostKey });
    } catch (e: any) {
      setStatus("");
      setError(e.message);
      // Point at the first question that can't be saved.
      const bad = draft.questions.findIndex((q) => questionProblem(q));
      if (bad >= 0) {
        setTab("questions");
        setSelected(bad);
      }
    }
  }
  saveRef.current = save;

  const host = () => navigate(`/host/${id}#key=${encodeURIComponent(hostKey)}`);

  async function remove() {
    if (!confirm("Delete this quiz permanently? This cannot be undone.")) return;
    await api.deleteQuiz(id, editKey);
    forgetMyQuiz(id);
    navigate("/create");
  }

  const upload: Upload = async (file) => {
    const m = await api.uploadMedia(id, editKey, file);
    setMedia((list) => [...list, m]);
    return m;
  };

  /** The library changed (e.g. a file was deleted): drop references to files that are gone. */
  const onMedia = (m: MediaInfo[]) => {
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
  };

  const sel = Math.min(selected, draft.questions.length - 1);
  const questionOps = {
    add: () => {
      update({ questions: [...draft.questions, newQuestion()] });
      setSelected(draft.questions.length);
    },
    move: (from: number, to: number) => {
      const questions = draft.questions.slice();
      const [q] = questions.splice(from, 1);
      questions.splice(to, 0, q);
      update({ questions });
      // Keep the same question selected wherever it went.
      if (sel === from) setSelected(to);
      else if (from < sel && to >= sel) setSelected(sel - 1);
      else if (from > sel && to <= sel) setSelected(sel + 1);
    },
    duplicate: (i: number) => {
      const questions = draft.questions.slice();
      questions.splice(i + 1, 0, structuredClone(questions[i]));
      update({ questions });
      setSelected(i + 1);
    },
    remove: (i: number) => {
      if (draft.questions.length <= 1) return update({ questions: [newQuestion()] });
      update({ questions: draft.questions.filter((_, k) => k !== i) });
      setSelected(Math.max(0, i - 1));
    },
  };

  return (
    <div className="editor-shell">
      <header className="editor-top">
        <Link to="/" className="logo">Aud<span>Quiz</span></Link>
        <input
          className="editor-title"
          value={draft.title}
          maxLength={200}
          placeholder="Quiz title"
          aria-label="Quiz title"
          onChange={(e) => update({ title: e.target.value })}
        />
        <nav className="tabs editor-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>
              <span className="tab-icon" aria-hidden>{t.icon}</span>
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="spacer" />
        <span className={`save-state ${error ? "error" : "muted"}`} role="status">{error || status || (dirty ? "Unsaved changes" : "")}</span>
        <button className="hide-narrow" onClick={host} disabled={dirty} title={dirty ? "Save first" : ""}>
          Host this quiz
        </button>
        <button className="primary" onClick={save} disabled={!dirty} title="Save (Ctrl+S)">Save</button>
      </header>

      {tab === "questions" && (
        <QuestionsTab
          draft={draft}
          sel={sel}
          media={media}
          onSelect={setSelected}
          ops={questionOps}
          onChange={(patch) => updateQuestion(sel, patch)}
          upload={upload}
        />
      )}
      {tab === "screens" && <ScreensTab draft={draft} media={media} upload={upload} update={update} />}
      {tab === "theme" && <ThemeTab draft={draft} sel={sel} media={media} upload={upload} setTheme={setTheme} />}
      {tab === "settings" && (
        <SettingsTab draft={draft} update={update} media={media} quizId={id} editKey={editKey} hostKey={hostKey} onMedia={onMedia} onDelete={remove} onHost={host} dirty={dirty} />
      )}
    </div>
  );
}

// ======================= shared bits =======================

/** Projector / Phone switch above the stage. */
function ViewSwitch({ value, onChange, extra, onPeek }: {
  value: "projector" | "phone";
  onChange: (v: "projector" | "phone") => void;
  extra?: React.ReactNode;
  /** Phones: show the exact projector look. */
  onPeek?: () => void;
}) {
  const narrow = useNarrow();
  return (
    <div className="stage-toolbar">
      <div className="segmented" role="group" aria-label="Preview">
        <button aria-pressed={value === "projector"} className={value === "projector" ? "active" : ""} onClick={() => onChange("projector")}>🖥 Projector</button>
        <button aria-pressed={value === "phone"} className={value === "phone" ? "active" : ""} onClick={() => onChange("phone")}>📱 Phone</button>
      </div>
      {extra}
      {narrow && onPeek && value === "projector" && <button onClick={onPeek}>🔍 Projector view</button>}
    </div>
  );
}

function Section({ title, children, hint }: { title: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <section className="panel-section">
      <h3>{title}</h3>
      {hint && <p className="muted hint">{hint}</p>}
      {children}
    </section>
  );
}

// ======================= questions =======================

function QuestionsTab({ draft, sel, media, onSelect, ops, onChange, upload }: {
  draft: QuizInput;
  sel: number;
  media: MediaInfo[];
  onSelect: (i: number) => void;
  ops: { add: () => void; move: (from: number, to: number) => void; duplicate: (i: number) => void; remove: (i: number) => void };
  onChange: (p: Partial<QuestionInput>) => void;
  upload: Upload;
}) {
  const q = draft.questions[sel];
  const [view, setView] = useState<"projector" | "phone">("projector");
  const [replay, setReplay] = useState(0);
  const [peek, setPeek] = useState(false);
  const theme = mergeTheme(draft.theme, q.theme);
  const transition = q.transition ?? draft.transition;
  const urlOf = (mediaId: string | null) => media.find((m) => m.id === mediaId)?.url ?? null;
  const qMedia = media.find((m) => m.id === q.mediaId);
  const qKind = qMedia ? mediaKindOf(qMedia.mimeType) : null;
  const royale = draft.mode === "battle_royale";

  const setOption = (i: number, patch: Partial<QuestionInput["options"][number]>) => {
    const options = q.options.slice();
    options[i] = { ...options[i], ...patch };
    onChange({ options });
  };

  const optionMenu = (i: number, children: React.ReactNode, className: string) => (
    <MediaMenu
      className={className}
      label={q.options[i].mediaId ? `Change the picture of answer ${OPTION_LETTERS[i]}` : `Add a picture to answer ${OPTION_LETTERS[i]}`}
      value={q.options[i].mediaId}
      media={media}
      kinds={["image"]}
      accept={ACCEPT.image}
      onChange={(mediaId) => setOption(i, { mediaId })}
      onUpload={upload}
    >
      {children}
    </MediaMenu>
  );

  const mediaMenu = (children: React.ReactNode, className: string) => (
    <MediaMenu
      className={className}
      label={q.mediaId ? "Change the question's picture or clip" : "Add a picture, video or sound clip"}
      value={q.mediaId}
      media={media}
      kinds={["image", "video", "audio"]}
      accept={ACCEPT.question}
      onChange={(mediaId) => onChange({ mediaId })}
      onUpload={upload}
    >
      {children}
    </MediaMenu>
  );

  return (
    <div className="editor-body">
      <Rail
        questions={draft.questions}
        quizTheme={draft.theme}
        royale={royale}
        selected={sel}
        onSelect={onSelect}
        onMove={ops.move}
        onAdd={ops.add}
      />

      <main className="editor-center">
        <ViewSwitch
          value={view}
          onChange={setView}
          onPeek={() => setPeek(true)}
          extra={view === "projector" && transition !== "none" && (
            <button onClick={() => setReplay((k) => k + 1)} title="Replay this question's entrance">▶ Replay transition</button>
          )}
        />
        {view === "projector" ? (
          <>
            <StageFrame
              theme={theme}
              quizTitle={draft.title}
              progress={{ index: sel, total: draft.questions.length }}
              royale={royale}
              corner
              bodyKey={`${sel}-${replay}-${transition}`}
              bodyClass={replay ? `aq-enter-${transition}` : ""}
            >
              <QuestionStage
                text={q.text}
                options={q.options.map((o) => ({ ...o, mediaUrl: urlOf(o.mediaId) }))}
                secondsLeft={q.timeLimitSec}
                totalSeconds={q.timeLimitSec}
                sideInfo={<div className="side-pill"><strong>0 / 8</strong> answered</div>}
                media={qMedia && qKind ? (
                  <div className="media-edit">
                    <QuestionMedia media={{ url: qMedia.url, kind: qKind }} />
                    {mediaMenu("Change", "media-edit-btn")}
                  </div>
                ) : null}
                edit={{
                  onText: (text) => onChange({ text }),
                  onOptionText: (i, text) => setOption(i, { text }),
                  onToggleCorrect: (i) => setOption(i, { isCorrect: !q.options[i].isCorrect }),
                  onTogglePin: q.shuffleAnswers ? (i) => setOption(i, { pinned: !q.options[i].pinned }) : null,
                  pinned: q.options.map((o) => o.pinned),
                  onRemoveOption: q.options.length > MIN_OPTIONS ? (i) => onChange({ options: q.options.filter((_, k) => k !== i) }) : null,
                  onAddOption: q.options.length < MAX_OPTIONS
                    ? () => onChange({ options: [...q.options, { text: "", isCorrect: false, mediaId: null, pinned: false }] })
                    : null,
                  optionPicture: (i) => {
                    const url = urlOf(q.options[i].mediaId);
                    return url && optionMenu(i, <img className="answer-img" src={url} alt="" />, "answer-pic");
                  },
                  optionPictureAdd: (i) => !q.options[i].mediaId && optionMenu(i, "🖼", ""),
                  mediaSlot: mediaMenu("＋ Add a picture, video or sound clip", "media-slot"),
                }}
              />
            </StageFrame>
            {peek && (
              <ProjectorPeek onClose={() => setPeek(false)}>
                <StageFrame theme={theme} quizTitle={draft.title} progress={{ index: sel, total: draft.questions.length }} royale={royale} corner exact>
                  <QuestionStage
                    text={q.text}
                    options={q.options.map((o) => ({ ...o, mediaUrl: urlOf(o.mediaId) }))}
                    secondsLeft={q.timeLimitSec}
                    totalSeconds={q.timeLimitSec}
                    sideInfo={<div className="side-pill"><strong>0 / 8</strong> answered</div>}
                    media={qMedia && qKind ? <QuestionMedia media={{ url: qMedia.url, kind: qKind }} /> : null}
                  />
                </StageFrame>
              </ProjectorPeek>
            )}
            <p className="muted stage-hint">
              Type straight onto the screen. ✓ marks a correct answer{q.shuffleAnswers ? ", 📌 keeps an answer in place when shuffling" : ""}; drop a picture onto an answer or the clip area to add it.
            </p>
          </>
        ) : (
          <PhoneFrame
            state={samplePlayerState("question", {
              questionIndex: sel, total: draft.questions.length, optionColors: theme.optionColors, optionCount: q.options.length,
            })}
          />
        )}
      </main>

      <Inspector label="Question settings" buttonLabel={`⚙ Question ${sel + 1} settings`}>
        <div className="inspector-head">
          <h2>Question {sel + 1} <span className="muted">of {draft.questions.length}</span></h2>
          <div className="row">
            <button onClick={() => ops.move(sel, sel - 1)} disabled={sel === 0} aria-label="Move earlier" title="Move earlier">↑</button>
            <button onClick={() => ops.move(sel, sel + 1)} disabled={sel === draft.questions.length - 1} aria-label="Move later" title="Move later">↓</button>
            <button onClick={() => ops.duplicate(sel)}>Duplicate</button>
            <button className="danger" onClick={() => { if (confirm(`Delete question ${sel + 1}?`)) ops.remove(sel); }}>Delete</button>
          </div>
        </div>
        {questionProblem(q) && <p className="inspector-warn">⚠ {questionProblem(q)}. The quiz can't be saved until this is fixed.</p>}
        {isBlankQuestion(q) && <p className="muted hint">An empty question is left out when you save.</p>}

        <Section title="Time limit">
          <div className="row">
            <input
              type="number"
              className="narrow"
              min={MIN_TIME_LIMIT_SEC}
              max={MAX_TIME_LIMIT_SEC}
              value={q.timeLimitSec}
              aria-label="Time limit in seconds"
              onChange={(e) => onChange({ timeLimitSec: Math.max(MIN_TIME_LIMIT_SEC, Math.min(MAX_TIME_LIMIT_SEC, Number(e.target.value) || MIN_TIME_LIMIT_SEC)) })}
            />
            <span className="muted">seconds</span>
            {[10, 20, 30, 60].map((s) => (
              <button key={s} className={`chip ${q.timeLimitSec === s ? "active" : ""}`} onClick={() => onChange({ timeLimitSec: s })}>{s}</button>
            ))}
          </div>
        </Section>

        <Section title="Answers">
          <label className="check">
            <input type="checkbox" checked={q.shuffleAnswers} onChange={(e) => onChange({ shuffleAnswers: e.target.checked })} />
            <span>
              <strong>Shuffle answers</strong>
              <span className="muted">
                {q.shuffleAnswers
                  ? " — a new order each game. Use 📌 on an answer like \"All of the above\" to keep it where it is."
                  : " — off: answers appear in the order shown."}
              </span>
            </span>
          </label>
          <p className="muted hint">Mark every correct answer with ✓; any one of them scores.</p>
        </Section>

        {(qKind === "video" || qKind === "audio") && (
          <Section title="Answer timer starts">
            <label className="check">
              <input type="radio" checked={q.timerStart === "with_question"} onChange={() => onChange({ timerStart: "with_question" })} />
              <span>With the question — players can answer while the clip plays</span>
            </label>
            <label className="check">
              <input type="radio" checked={q.timerStart === "after_media"} onChange={() => onChange({ timerStart: "after_media" })} />
              <span>When the clip ends — players watch or listen first</span>
            </label>
          </Section>
        )}

        {royale && (
          <Section title="⚔ Battle Royale">
            {sel === draft.questions.length - 1 ? (
              <p className="muted hint">This is the last question: the game ends here, so there is no elimination after it.</p>
            ) : (
              <EliminationField rule={q.eliminationAfter} onChange={(eliminationAfter) => onChange({ eliminationAfter })} />
            )}
          </Section>
        )}

        <MoreOptions q={q} quiz={draft} sel={sel} media={media} upload={upload} onChange={onChange} />
      </Inspector>
    </div>
  );
}

/** Rarely changed settings, folded away; a badge says which ones differ from the quiz's defaults. */
function MoreOptions({ q, quiz, sel, media, upload, onChange }: {
  q: QuestionInput; quiz: QuizInput; sel: number; media: MediaInfo[]; upload: Upload; onChange: (p: Partial<QuestionInput>) => void;
}) {
  const custom = [q.transition && "transition", q.music && "music", q.theme && "look"].filter(Boolean) as string[];
  const royale = quiz.mode === "battle_royale";
  return (
    <details className="more-options" open={custom.length > 0 || undefined}>
      <summary>
        More options
        {custom.length > 0 && <span className="badge">Custom {custom.join(", ")}</span>}
      </summary>
      <Section title="Transition">
        <select value={q.transition ?? ""} onChange={(e) => onChange({ transition: (e.target.value || null) as Transition | null })}>
          <option value="">Quiz default ({TRANSITION_LABELS[quiz.transition]})</option>
          {TRANSITIONS.map((t) => <option key={t} value={t}>{TRANSITION_LABELS[t]}</option>)}
        </select>
      </Section>
      <Section title="Music for this question">
        <MusicSlots
          screens={["question", "reveal", "leaderboard", ...(royale && q.eliminationAfter && sel < quiz.questions.length - 1 ? ["elimination" as const] : [])]}
          value={q.music ?? {}}
          media={media}
          emptyLabel={() => "Quiz setting"}
          onChange={(m) => onChange({ music: Object.keys(m).length ? m : null })}
        />
      </Section>
      <Section title="Look for this question" hint="Tick a setting to change it for this question only.">
        <ThemeFields
          theme={q.theme ?? {}}
          base={quiz.theme}
          media={media}
          onUpload={upload}
          onChange={(t) => onChange({ theme: Object.keys(t).length ? t : null })}
        />
      </Section>
    </details>
  );
}

// ======================= lobby & final =======================

function ScreensTab({ draft, media, upload, update }: {
  draft: QuizInput; media: MediaInfo[]; upload: Upload; update: (p: Partial<QuizInput>) => void;
}) {
  const [screen, setScreen] = useState<"lobby" | "final">("lobby");
  const [view, setView] = useState<"projector" | "phone">("projector");
  const [burst, setBurst] = useState(0);
  const [peek, setPeek] = useState(false);
  const theme = draft.theme;
  const lobby: LobbyGreeting = theme.lobby ?? { message: "", mediaId: null };
  const setLobby = (patch: Partial<LobbyGreeting>) => {
    const next = { ...lobby, ...patch };
    update({ theme: { ...theme, lobby: next.message || next.mediaId ? next : null } });
  };
  const c = theme.celebration;
  const setC = (patch: Partial<CelebrationConfig>) => c && update({ theme: { ...theme, celebration: { ...c, ...patch } } });
  const L = CELEBRATION_LIMITS;
  const { joinUrl, qrUrl } = sampleJoin();
  const state = sampleHostState(draft, screen);
  const pictureUrl = media.find((m) => m.id === lobby.mediaId)?.url;

  const greeting = (
    <div className="lobby-greeting editable">
      <MediaMenu
        className={`greeting-pic ${pictureUrl ? "" : "empty"}`}
        label={pictureUrl ? "Change the greeting picture" : "Add a picture beside the greeting"}
        value={lobby.mediaId}
        media={media}
        kinds={["image"]}
        accept={ACCEPT.image}
        onChange={(mediaId) => setLobby({ mediaId })}
        onUpload={upload}
      >
        {pictureUrl ? <img src={pictureUrl} alt="" /> : "＋ 🖼"}
      </MediaMenu>
      <input
        className="stage-input"
        value={lobby.message}
        maxLength={L.messageLength}
        placeholder="Click to add a greeting"
        aria-label="Lobby greeting"
        onChange={(e) => setLobby({ message: e.target.value })}
      />
    </div>
  );

  return (
    <div className="editor-body no-rail">
      <main className="editor-center">
        <ViewSwitch
          value={view}
          onChange={setView}
          onPeek={() => setPeek(true)}
          extra={
            <>
              <div className="segmented" role="group" aria-label="Screen">
                <button aria-pressed={screen === "lobby"} className={screen === "lobby" ? "active" : ""} onClick={() => setScreen("lobby")}>Lobby</button>
                <button aria-pressed={screen === "final"} className={screen === "final" ? "active" : ""} onClick={() => setScreen("final")}>Final results</button>
              </div>
              {screen === "final" && view === "projector" && c && <button onClick={() => setBurst((b) => b + 1)}>▶ Replay celebration</button>}
            </>
          }
        />
        {view === "projector" ? (
          <StageFrame theme={theme} quizTitle={draft.title} royale={draft.mode === "battle_royale"}>
            {screen === "lobby" ? (
              <Lobby state={state} joinUrl={joinUrl} qrUrl={qrUrl} greeting={greeting} />
            ) : (
              <>
                <Final state={state} />
                <div className="editor-celebration" key={burst}>
                  <Celebration config={c} />
                </div>
              </>
            )}
          </StageFrame>
        ) : (
          <PhoneFrame
            state={samplePlayerState(screen, {
              questionIndex: screen === "final" ? draft.questions.length - 1 : -1,
              total: draft.questions.length, optionColors: theme.optionColors, optionCount: 0,
            })}
          />
        )}
        {peek && (
          <ProjectorPeek onClose={() => setPeek(false)}>
            <StageFrame theme={theme} quizTitle={draft.title} royale={draft.mode === "battle_royale"} exact>
              {screen === "lobby" ? <Lobby state={state} joinUrl={joinUrl} qrUrl={qrUrl} /> : <Final state={state} />}
            </StageFrame>
          </ProjectorPeek>
        )}
        {view === "projector" && screen === "lobby" && <p className="muted stage-hint">Click the greeting line to type; click the picture box to add one. Names are examples.</p>}
      </main>

      <Inspector label="Lobby and final screen settings">
        {screen === "lobby" ? (
          <>
            <div className="inspector-head"><h2>Lobby</h2></div>
            <Section title="Greeting" hint="Shown above the join code. Leave empty for none.">
              <input type="text" maxLength={L.messageLength} placeholder="e.g. Welcome!" value={lobby.message} onChange={(e) => setLobby({ message: e.target.value })} />
              <MediaPicker value={lobby.mediaId} media={media} kinds={["image"]} accept={ACCEPT.image} emptyLabel="No picture" onChange={(mediaId) => setLobby({ mediaId })} onUpload={upload} />
            </Section>
            <Section title="Lobby music">
              <MusicSlots screens={["lobby"]} value={draft.music} media={media} emptyLabel={() => "Default track"} onChange={(music) => update({ music })} />
            </Section>
          </>
        ) : (
          <>
            <div className="inspector-head"><h2>Final results</h2></div>
            <Section title="Celebration" hint="Pictures pour down once when the podium appears.">
              <label className="check">
                <input type="checkbox" checked={!!c} onChange={(e) => update({ theme: { ...theme, celebration: e.target.checked ? { ...DEFAULT_CELEBRATION } : null } })} />
                <span>Celebrate with falling pictures</span>
              </label>
              {c && (
                <>
                  <PicturePicks ids={c.mediaIds} media={media} onUpload={upload} onChange={(mediaIds) => setC({ mediaIds })} />
                  <Slider label="How many" value={c.count} min={L.count.min} max={L.count.max} unit="" onChange={(count) => setC({ count })} />
                  <Slider label="Size" value={c.size} min={L.size.min} max={L.size.max} unit=" px" onChange={(size) => setC({ size })} />
                  <Slider label="Speed" value={c.speed} min={L.speed.min} max={L.speed.max} unit=" px/s" onChange={(speed) => setC({ speed })} />
                  <Slider label="Released over" value={c.durationSec} min={L.durationSec.min} max={L.durationSec.max} unit=" s" onChange={(durationSec) => setC({ durationSec })} />
                  <Slider label="3D tumbling" value={c.tumble ?? 0} min={0} max={100} unit="%" onChange={(tumble) => setC({ tumble })} />
                </>
              )}
            </Section>
            <Section title="Final results music">
              <MusicSlots screens={["final"]} value={draft.music} media={media} emptyLabel={() => "Default track"} onChange={(music) => update({ music })} />
            </Section>
          </>
        )}
      </Inspector>
    </div>
  );
}

// ======================= theme =======================

function ThemeTab({ draft, sel, media, upload, setTheme }: {
  draft: QuizInput; sel: number; media: MediaInfo[]; upload: Upload; setTheme: (t: Theme) => void;
}) {
  const [reveal, setReveal] = useState(false);
  const [undo, setUndo] = useState<{ theme: Theme; name: string } | null>(null);
  const [peek, setPeek] = useState(false);
  const narrow = useNarrow();
  const q = draft.questions[sel];
  const theme = draft.theme;
  const urlOf = (mediaId: string | null) => media.find((m) => m.id === mediaId)?.url ?? null;
  const text = q?.text || "Which of these is correct?";
  const options = q
    ? q.options.map((o, i) => ({ ...o, text: o.text || (o.mediaId ? "" : `Answer ${OPTION_LETTERS[i]}`), mediaUrl: urlOf(o.mediaId) }))
    : [0, 1, 2, 3].map((i) => ({ text: `Answer ${OPTION_LETTERS[i]}`, isCorrect: i === 0, mediaUrl: null }));

  return (
    <div className="editor-body no-rail">
      <main className="editor-center">
        <div className="stage-toolbar">
          <div className="segmented" role="group" aria-label="Show">
            <button aria-pressed={!reveal} className={!reveal ? "active" : ""} onClick={() => setReveal(false)}>Question</button>
            <button aria-pressed={reveal} className={reveal ? "active" : ""} onClick={() => setReveal(true)}>Answer reveal</button>
          </div>
          {narrow && <button onClick={() => setPeek(true)}>🔍 Projector view</button>}
          <span className="muted">The quiz's look{q?.theme ? " (question " + (sel + 1) + " has its own changes, not shown here)" : ""}</span>
        </div>
        {[false, true].map((exact) => {
          if (exact && !peek) return null;
          const stage = (
            <StageFrame key={String(exact)} theme={theme} quizTitle={draft.title} progress={{ index: sel, total: draft.questions.length }} corner exact={exact}>
              <QuestionStage
                text={text}
                options={options}
                secondsLeft={reveal ? null : 20}
                totalSeconds={30}
                reveal={reveal ? { counts: options.map((_, i) => [7, 2, 1, 0, 3, 1][i]) } : null}
                sideInfo={reveal ? null : <div className="side-pill"><strong>3 / 8</strong> answered</div>}
              />
            </StageFrame>
          );
          return exact ? <ProjectorPeek key="peek" onClose={() => setPeek(false)}>{stage}</ProjectorPeek> : stage;
        })}
      </main>

      <Inspector label="Theme" buttonLabel="🎨 Theme settings">
        <div className="inspector-head"><h2>Theme</h2></div>
        <Section title="Start from a preset" hint="Replaces colors, font, background effects, counter and highlight. Your lobby greeting and celebration stay.">
          <div className="preset-grid">
            {THEME_PRESETS.map((p) => (
              <button
                key={p.name}
                className="preset"
                onClick={() => {
                  setUndo({ theme, name: p.name });
                  setTheme(applyPreset(theme, p));
                }}
              >
                <span className="preset-swatch" style={{ background: p.theme.background, fontFamily: p.theme.fontFamily, color: p.theme.text }}>
                  <span className="preset-bar" style={{ background: p.theme.surface }}>Aa</span>
                  <span className="preset-opts">
                    {p.theme.optionColors.slice(0, 4).map((c) => <span key={c} style={{ background: c }} />)}
                  </span>
                </span>
                <span>{p.name}</span>
              </button>
            ))}
          </div>
          {undo && (
            <div className="row undo-row" role="status">
              <span className="muted">Applied “{undo.name}”.</span>
              <button onClick={() => { setTheme(undo.theme); setUndo(null); }}>Undo</button>
            </div>
          )}
        </Section>
        <Section title="Customize">
          <ThemeFields theme={theme} media={media} onUpload={upload} onChange={(t) => setTheme(t as Theme)} />
          <div><button onClick={() => { setUndo({ theme, name: "Default" }); setTheme({ ...DEFAULT_THEME, lobby: theme.lobby ?? null, celebration: theme.celebration ?? null }); }}>Reset to the default theme</button></div>
        </Section>
      </Inspector>
    </div>
  );
}

// ======================= settings =======================

function SettingsTab(props: {
  draft: QuizInput;
  update: (p: Partial<QuizInput>) => void;
  media: MediaInfo[];
  quizId: string;
  editKey: string;
  hostKey: string;
  onMedia: (m: MediaInfo[]) => void;
  onDelete: () => void;
  onHost: () => void;
  dirty: boolean;
}) {
  const { draft, update, media } = props;
  return (
    <div className="editor-settings">
      <div className="card row spread show-narrow">
        <span className="muted">{props.dirty ? "Save your changes before hosting." : "Open a room and start a game."}</span>
        <button className="primary" onClick={props.onHost} disabled={props.dirty}>Host this quiz</button>
      </div>
      <div className="card stack">
        <h2>Quiz details</h2>
        <label className="field">
          Title
          <input value={draft.title} maxLength={200} onChange={(e) => update({ title: e.target.value })} />
        </label>
        <label className="field">
          Description
          <textarea rows={2} value={draft.description} maxLength={2000} onChange={(e) => update({ description: e.target.value })} />
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.isPublic} onChange={(e) => update({ isPublic: e.target.checked })} />
          <span>
            <strong>Public</strong> <span className="muted">— listed for every hoster. Private quizzes can only be hosted with the host link below.</span>
          </span>
        </label>
      </div>

      <div className="card stack">
        <h2>Game rules</h2>
        <label className="field narrow-field">
          Game mode
          <select value={draft.mode} onChange={(e) => update({ mode: e.target.value as QuizInput["mode"] })}>
            <option value="classic">Classic — everyone plays every question</option>
            <option value="battle_royale">Battle Royale — eliminations between groups</option>
          </select>
        </label>
        {draft.mode === "battle_royale" && (
          <p className="muted flush">
            On the Questions tab, set "Battle Royale" on a question to end a group there. The game ends early when one player is left.
          </p>
        )}
        <label className="check">
          <input type="checkbox" checked={draft.shuffleQuestions} onChange={(e) => update({ shuffleQuestions: e.target.checked })} />
          <span>
            <strong>Shuffle questions</strong>{" "}
            <span className="muted">
              — play the questions in a new random order each game
              {draft.mode === "battle_royale" ? ", mixed only within each group so every elimination still comes after the same number of questions" : ""}.
            </span>
          </span>
        </label>
        <label className="field narrow-field">
          Default transition
          <select value={draft.transition} onChange={(e) => update({ transition: e.target.value as Transition })}>
            {TRANSITIONS.map((t) => <option key={t} value={t}>{TRANSITION_LABELS[t]}</option>)}
          </select>
        </label>
      </div>

      <div className="card stack">
        <h2>Music per screen</h2>
        <p className="muted flush">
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

      <MediaManager quizId={props.quizId} editKey={props.editKey} media={media} onMedia={props.onMedia} />

      <div className="card stack">
        <h2>Links</h2>
        <p className="muted flush">Anyone with the edit link can change or delete this quiz. Anyone with the host link can host it.</p>
        <CopyLink label="Edit link" value={editLink(props.quizId, props.editKey)} />
        <CopyLink label="Host link" value={hostLink(props.quizId, props.hostKey)} />
      </div>

      <div className="card row spread">
        <span className="muted">Delete this quiz and all of its uploaded files.</span>
        <button className="danger" onClick={props.onDelete}>Delete quiz</button>
      </div>
    </div>
  );
}
