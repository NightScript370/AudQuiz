import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { TopBar, SignInTerms } from "./Home";
import { Lobby, Final, SegmentIntro, SegmentPill } from "./HostGame";
import QuestionStage from "../components/QuestionStage";
import QuestionMedia from "../components/QuestionMedia";
import { Celebration } from "../components/ThemeExtras";
import { api, editLink, hostLink, keyFromHash, saveMyQuiz, forgetMyQuiz, OPTION_LETTERS, refreshMe, signInUrl, useMe } from "../lib";
import { addLocalMedia, deleteLocalMedia, deleteLocalQuiz, isLocalId, loadLocalQuiz, saveLocalQuiz, saveLocalToAccount } from "../localQuizzes";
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
import {
  afterInsert,
  afterRemove,
  keepQuestions,
  moveIntoSegment,
  moveQuestion,
  moveSegment,
  newSegment,
  nextSegmentName,
  removeWithQuestions,
  segmentCanMove,
  segmentEnd,
  segmentOf,
  segmentProblem,
  stepQuestion,
  ungroup,
} from "../editor/segments";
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
  autoEliminationPoints,
  describeRule,
  MAX_SEGMENT_NAME_LENGTH,
  MAX_SEGMENT_DESCRIPTION_LENGTH,
  POINTS_MULTIPLIERS,
  ROYALE_AUTO_LIMITS,
  type EliminationRule,
  type RoyaleAuto,
  type SegmentInput,
  type Celebration as CelebrationConfig,
  type LobbyGreeting,
  type MediaInfo,
  type QuestionInput,
  type QuizInput,
  type QuizFull,
  type QuizRole,
  type QuizSharing,
  type QuizReview,
  type MediaRemovalInfo,
  type Theme,
  type Transition,
} from "../../../shared/types";

function newQuestion(timeLimitSec = 20): QuestionInput {
  return {
    text: "",
    timeLimitSec,
    music: null,
    transition: null,
    theme: null,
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

/** Where the quiz lives: on the server (account, shared edit link, or from before accounts) or on this device. */
interface Backend {
  load(): Promise<{ quiz: QuizFull; media: MediaInfo[]; role: QuizRole; sharing: QuizSharing | null; review: QuizReview | null; removals: MediaRemovalInfo[] }>;
  save(input: QuizInput): Promise<{ quiz: QuizFull; review: QuizReview | null }>;
  remove(): Promise<void>;
  upload: Upload;
  deleteMedia(mediaId: string): Promise<void>;
}

function serverBackend(id: string, editKey: string): Backend {
  return {
    load: () => api.loadForEdit(id, editKey),
    save: (input) => api.saveQuiz(id, editKey, input),
    remove: () => api.deleteQuiz(id, editKey),
    upload: (file) => api.uploadMedia(id, editKey, file),
    deleteMedia: (mediaId) => api.deleteMedia(id, editKey, mediaId),
  };
}

function localBackend(id: string): Backend {
  return {
    load: async () => ({ ...(await loadLocalQuiz(id)), role: "owner", sharing: null, review: null, removals: [] }),
    save: async (input) => {
      // The same checks the server makes when saving.
      const segBad = input.segments.findIndex((sg) => segmentProblem(sg));
      if (segBad >= 0) throw new Error(`Segment ${segBad + 1}: ${segmentProblem(input.segments[segBad])}`);
      const bad = input.questions.findIndex((q) => questionProblem(q));
      if (bad >= 0) throw new Error(`Question ${bad + 1}: ${questionProblem(input.questions[bad])}`);
      return { quiz: await saveLocalQuiz(id, input), review: null };
    },
    remove: () => deleteLocalQuiz(id),
    upload: (file) => addLocalMedia(id, file),
    deleteMedia: (mediaId) => deleteLocalMedia(id, mediaId),
  };
}

export default function Editor() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const editKey = useMemo(keyFromHash, []);
  const local = isLocalId(id);
  const backend = useMemo(() => (local ? localBackend(id) : serverBackend(id, editKey)), [id, editKey, local]);
  const [draft, setDraft] = useState<QuizInput | null>(null);
  const [role, setRole] = useState<QuizRole>("owner");
  const [sharing, setSharing] = useState<QuizSharing | null>(null);
  const [review, setReview] = useState<QuizReview | null>(null);
  const [removals, setRemovals] = useState<MediaRemovalInfo[]>([]);
  const [media, setMedia] = useState<MediaInfo[]>([]);
  const [tab, setTab] = useState<Tab>("questions");
  const [selected, setSelected] = useState(0);
  /** A segment open in the Questions tab (instead of a question). */
  const [selSeg, setSelSeg] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    backend
      .load()
      .then(({ quiz, media, role, sharing, review, removals }) => {
        const { id: _id, createdAt: _c, updatedAt: _u, ...input } = quiz;
        // A new quiz starts with one empty question, so there is always something on the stage.
        setDraft(input.questions.length ? input : { ...input, questions: [newQuestion()] });
        setRole(role);
        setSharing(sharing);
        setReview(review);
        setRemovals(removals);
        setMedia(media);
        // A quiz from before accounts: remember it, so signing in can add it to the account.
        if (role === "legacy" && sharing) saveMyQuiz({ id, title: quiz.title, editKey, hostKey: sharing.hostKey });
      })
      .catch((e) => setLoadError(e.message));
  }, [backend]);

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
      // Questions nobody started on are left out (segments shrink to match).
      const kept = keepQuestions(draft.questions, draft.segments, (q) => !isBlankQuestion(q));
      const { quiz, review } = await backend.save({ ...draft, ...kept });
      setReview(review);
      const { id: _id, createdAt: _c, updatedAt: _u, ...input } = quiz;
      setDraft(input.questions.length ? input : { ...input, questions: [newQuestion()] });
      setDirty(false);
      setStatus("Saved ✓");
      if (role === "legacy" && sharing) saveMyQuiz({ id, title: quiz.title, editKey, hostKey: sharing.hostKey });
    } catch (e: any) {
      setStatus("");
      setError(e.message);
      // Point at the first segment or question that can't be saved.
      const badSeg = draft.segments.findIndex((sg) => segmentProblem(sg));
      const bad = draft.questions.findIndex((q) => questionProblem(q));
      if (badSeg >= 0) {
        setTab("questions");
        setSelSeg(badSeg);
      } else if (bad >= 0) {
        setTab("questions");
        setSelSeg(null);
        setSelected(bad);
      }
    }
  }
  saveRef.current = save;

  // The owner hosts as themself; someone with the edit link (or a quiz from before accounts) uses that link.
  const host = () => navigate(`/host/${id}${local || role === "owner" ? "" : `#key=${encodeURIComponent(editKey)}`}`);

  async function remove() {
    if (!confirm("Delete this quiz permanently? This cannot be undone.")) return;
    try {
      await backend.remove();
    } catch (e: any) {
      return setError(e.message);
    }
    forgetMyQuiz(id);
    refreshMe();
    navigate("/create");
  }

  const upload: Upload = async (file) => {
    const m = await backend.upload(file);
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
      segments: d.segments.map((sg) => {
        const sm = sg.music && scrubMusic(sg.music, ids);
        return {
          ...sg,
          music: sm && Object.keys(sm).length ? sm : null,
          theme: cleanThemeMedia(sg.theme, images, fonts),
          mediaId: sg.mediaId && images.has(sg.mediaId) ? sg.mediaId : null,
        };
      }),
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
  const segSel = selSeg !== null && selSeg < draft.segments.length ? selSeg : null;
  const openQuestion = (i: number) => {
    setSelSeg(null);
    setSelected(i);
  };
  const questionOps = {
    /** A new question at the end, outside segments. */
    add: () => {
      update({ questions: [...draft.questions, newQuestion()] });
      openQuestion(draft.questions.length);
    },
    /** A new question at the end of a segment, with the segment's default time. */
    addTo: (k: number) => {
      const at = segmentEnd(draft.segments, k);
      const questions = draft.questions.slice();
      questions.splice(at, 0, newQuestion(draft.segments[k].defaultTimeLimitSec ?? 20));
      update({ questions, segments: afterInsert(draft.segments, at, k) });
      openQuestion(at);
    },
    /** One step up or down (in and out of segments at their edges). */
    step: (i: number, dir: -1 | 1) => {
      const r = stepQuestion(draft.questions, draft.segments, i, dir);
      if (!r) return;
      update({ questions: r.questions, segments: r.segments });
      openQuestion(r.index);
    },
    /** Drag and drop: `to` counts positions before the question is taken out. */
    drop: (from: number, to: number, into: number | null) => {
      const dest = to > from ? to - 1 : to;
      // A segment that loses its only question keeps its place but empties.
      const r = moveQuestion(draft.questions, draft.segments, from, dest, into);
      update(r);
      openQuestion(dest);
    },
    moveInto: (i: number, into: number | null) => {
      const r = moveIntoSegment(draft.questions, draft.segments, i, into);
      update({ questions: r.questions, segments: r.segments });
      openQuestion(r.index);
    },
    duplicate: (i: number) => {
      const questions = draft.questions.slice();
      questions.splice(i + 1, 0, structuredClone(questions[i]));
      const si = segmentOf(draft.segments, i);
      update({ questions, segments: afterInsert(draft.segments, i + 1, si >= 0 ? si : null) });
      openQuestion(i + 1);
    },
    remove: (i: number) => {
      if (draft.questions.length <= 1) return update({ questions: [newQuestion()], segments: draft.segments.map((sg) => ({ ...sg, start: 0, count: 0 })) });
      update({ questions: draft.questions.filter((_, k) => k !== i), segments: afterRemove(draft.segments, i) });
      openQuestion(Math.max(0, i - 1));
    },
  };
  const segmentOps = {
    /** A new, empty segment at the end. */
    add: () => {
      update({ segments: [...draft.segments, newSegment(draft.questions.length, nextSegmentName(draft.segments))] });
      setSelSeg(draft.segments.length);
    },
    change: (k: number, patch: Partial<SegmentInput>) => {
      setDraft((d) => d && { ...d, segments: d.segments.map((sg, n) => (n === k ? { ...sg, ...patch } : sg)) });
      setDirty(true);
      setStatus("");
    },
    move: (k: number, dir: -1 | 1) => {
      const r = moveSegment(draft.questions, draft.segments, k, dir);
      if (!r) return;
      update({ questions: r.questions, segments: r.segments });
      setSelSeg(r.index);
    },
    ungroup: (k: number) => {
      update({ segments: ungroup(draft.segments, k) });
      setSelSeg(null);
    },
    removeAll: (k: number) => {
      const r = removeWithQuestions(draft.questions, draft.segments, k);
      update(r.questions.length ? r : { questions: [newQuestion()], segments: r.segments.map((sg) => ({ ...sg, start: 0, count: 0 })) });
      setSelSeg(null);
      setSelected(0);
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
          segSel={segSel}
          media={media}
          onSelect={openQuestion}
          onSelectSegment={setSelSeg}
          ops={questionOps}
          segOps={segmentOps}
          onChange={(patch) => updateQuestion(sel, patch)}
          upload={upload}
        />
      )}
      {tab === "screens" && <ScreensTab draft={draft} media={media} upload={upload} update={update} />}
      {tab === "theme" && <ThemeTab draft={draft} sel={sel} media={media} upload={upload} setTheme={setTheme} />}
      {tab === "settings" && (
        <SettingsTab
          draft={draft}
          update={update}
          media={media}
          quizId={id}
          editKey={editKey}
          role={role}
          local={local}
          sharing={sharing}
          onSharing={setSharing}
          review={review}
          removals={removals}
          backend={backend}
          onMedia={onMedia}
          onDelete={remove}
          onHost={host}
          dirty={dirty}
        />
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

type QuestionOps = {
  add: () => void;
  addTo: (k: number) => void;
  step: (i: number, dir: -1 | 1) => void;
  drop: (from: number, to: number, into: number | null) => void;
  moveInto: (i: number, into: number | null) => void;
  duplicate: (i: number) => void;
  remove: (i: number) => void;
};
type SegmentOps = {
  add: () => void;
  change: (k: number, patch: Partial<SegmentInput>) => void;
  move: (k: number, dir: -1 | 1) => void;
  ungroup: (k: number) => void;
  removeAll: (k: number) => void;
};

/** Battle Royale: question indexes the automatic eliminations follow (none when a segment has its own). */
function autoPointsOf(draft: QuizInput): number[] {
  if (draft.mode !== "battle_royale" || !draft.royaleAuto) return [];
  if (draft.segments.some((sg) => sg.eliminationAfter && sg.count > 0)) return [];
  return autoEliminationPoints(draft.questions.length, draft.royaleAuto.count);
}

function QuestionsTab({ draft, sel, segSel, media, onSelect, onSelectSegment, ops, segOps, onChange, upload }: {
  draft: QuizInput;
  sel: number;
  segSel: number | null;
  media: MediaInfo[];
  onSelect: (i: number) => void;
  onSelectSegment: (k: number) => void;
  ops: QuestionOps;
  segOps: SegmentOps;
  onChange: (p: Partial<QuestionInput>) => void;
  upload: Upload;
}) {
  const rail = (
    <Rail
      questions={draft.questions}
      segments={draft.segments}
      quizTheme={draft.theme}
      royale={draft.mode === "battle_royale"}
      autoPoints={autoPointsOf(draft)}
      selected={sel}
      selectedSeg={segSel}
      onSelect={onSelect}
      onSelectSegment={onSelectSegment}
      onStep={ops.step}
      onDrop={ops.drop}
      onAdd={ops.add}
      onAddSegment={segOps.add}
      onAddToSegment={ops.addTo}
    />
  );
  if (segSel !== null) {
    return <SegmentEditor key={segSel} draft={draft} k={segSel} media={media} upload={upload} ops={segOps} addQuestion={() => ops.addTo(segSel)} rail={rail} />;
  }
  return <QuestionEditor draft={draft} sel={sel} media={media} ops={ops} onChange={onChange} upload={upload} rail={rail} />;
}

function QuestionEditor({ draft, sel, media, ops, onChange, upload, rail }: {
  draft: QuizInput;
  sel: number;
  media: MediaInfo[];
  ops: QuestionOps;
  onChange: (p: Partial<QuestionInput>) => void;
  upload: Upload;
  rail: React.ReactNode;
}) {
  const q = draft.questions[sel];
  const [view, setView] = useState<"projector" | "phone">("projector");
  const [replay, setReplay] = useState(0);
  const [peek, setPeek] = useState(false);
  const si = segmentOf(draft.segments, sel);
  const seg = si >= 0 ? draft.segments[si] : null;
  const segTheme = mergeTheme(draft.theme, seg?.theme);
  const theme = mergeTheme(segTheme, q.theme);
  const transition = q.transition ?? seg?.transition ?? draft.transition;
  const pill = seg ? { name: seg.name || "Segment", position: sel - seg.start + 1, count: seg.count, pointsMultiplier: seg.pointsMultiplier } : undefined;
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
      {rail}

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
              segment={pill}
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
                <StageFrame theme={theme} quizTitle={draft.title} progress={{ index: sel, total: draft.questions.length }} segment={pill} royale={royale} corner exact>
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
            <button onClick={() => ops.step(sel, -1)} aria-label="Move earlier" title="Move earlier (out of or into a segment at its edge)">↑</button>
            <button onClick={() => ops.step(sel, 1)} aria-label="Move later" title="Move later (out of or into a segment at its edge)">↓</button>
            <button onClick={() => ops.duplicate(sel)}>Duplicate</button>
            <button className="danger" onClick={() => { if (confirm(`Delete question ${sel + 1}?`)) ops.remove(sel); }}>Delete</button>
          </div>
        </div>
        {questionProblem(q) && <p className="inspector-warn">⚠ {questionProblem(q)}. The quiz can't be saved until this is fixed.</p>}
        {isBlankQuestion(q) && <p className="muted hint">An empty question is left out when you save.</p>}

        {draft.segments.length > 0 && (
          <Section title="Segment">
            <select value={si} aria-label="Segment" onChange={(e) => ops.moveInto(sel, Number(e.target.value) < 0 ? null : Number(e.target.value))}>
              <option value={-1}>None (outside segments)</option>
              {draft.segments.map((sg, k) => <option key={k} value={k}>{sg.name || `Segment ${k + 1}`}</option>)}
            </select>
            {seg && (seg.pointsMultiplier > 1 || !seg.speedBonus || !seg.streaks) && (
              <p className="muted hint">
                Scoring here: {[seg.pointsMultiplier > 1 && `×${seg.pointsMultiplier} points`, !seg.speedBonus && "no speed bonus", !seg.streaks && "no streak bonus"].filter(Boolean).join(", ")}.
              </p>
            )}
          </Section>
        )}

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

        <MoreOptions q={q} quiz={draft} seg={seg} media={media} upload={upload} onChange={onChange} />
      </Inspector>
    </div>
  );
}

/** Rarely changed settings, folded away; a badge says which ones differ from the quiz's defaults. */
function MoreOptions({ q, quiz, seg, media, upload, onChange }: {
  q: QuestionInput; quiz: QuizInput; seg: SegmentInput | null; media: MediaInfo[]; upload: Upload; onChange: (p: Partial<QuestionInput>) => void;
}) {
  const custom = [q.transition && "transition", q.music && "music", q.theme && "look"].filter(Boolean) as string[];
  const inherited = seg?.transition ? `Segment (${TRANSITION_LABELS[seg.transition]})` : `Quiz default (${TRANSITION_LABELS[quiz.transition]})`;
  return (
    <details className="more-options" open={custom.length > 0 || undefined}>
      <summary>
        More options
        {custom.length > 0 && <span className="badge">Custom {custom.join(", ")}</span>}
      </summary>
      <Section title="Transition">
        <select value={q.transition ?? ""} onChange={(e) => onChange({ transition: (e.target.value || null) as Transition | null })}>
          <option value="">{inherited}</option>
          {TRANSITIONS.map((t) => <option key={t} value={t}>{TRANSITION_LABELS[t]}</option>)}
        </select>
      </Section>
      <Section title="Music for this question">
        <MusicSlots
          screens={["question", "reveal", "leaderboard"]}
          value={q.music ?? {}}
          media={media}
          emptyLabel={(k) => (seg?.music?.[k] ? "Segment setting" : "Quiz setting")}
          onChange={(m) => onChange({ music: Object.keys(m).length ? m : null })}
        />
      </Section>
      <Section title="Look for this question" hint="Tick a setting to change it for this question only.">
        <ThemeFields
          theme={q.theme ?? {}}
          base={mergeTheme(quiz.theme, seg?.theme)}
          media={media}
          onUpload={upload}
          onChange={(t) => onChange({ theme: Object.keys(t).length ? t : null })}
        />
      </Section>
    </details>
  );
}

// ======================= segments =======================

/** A segment open in the Questions tab: its title screen on the stage, its settings beside it. */
function SegmentEditor({ draft, k, media, upload, ops, addQuestion, rail }: {
  draft: QuizInput;
  k: number;
  media: MediaInfo[];
  upload: Upload;
  ops: SegmentOps;
  addQuestion: () => void;
  rail: React.ReactNode;
}) {
  const seg = draft.segments[k];
  const change = (patch: Partial<SegmentInput>) => ops.change(k, patch);
  const [view, setView] = useState<"projector" | "phone">("projector");
  const [peek, setPeek] = useState(false);
  const theme = mergeTheme(draft.theme, seg.theme);
  const royale = draft.mode === "battle_royale";
  const endsGame = seg.count > 0 && seg.start + seg.count >= draft.questions.length;
  const can = segmentCanMove(draft.questions, draft.segments, k);
  const picture = media.find((m) => m.id === seg.mediaId)?.url ?? null;
  const info = { name: seg.name || "Segment name", description: seg.description, mediaUrl: picture, count: seg.count, pointsMultiplier: seg.pointsMultiplier, speedBonus: seg.speedBonus };
  const pictureMenu = (children: React.ReactNode, className: string) => (
    <MediaMenu
      className={className}
      label={seg.mediaId ? "Change the title screen's picture" : "Add a picture to the title screen"}
      value={seg.mediaId}
      media={media}
      kinds={["image"]}
      accept={ACCEPT.image}
      onChange={(mediaId) => change({ mediaId })}
      onUpload={upload}
    >
      {children}
    </MediaMenu>
  );
  const custom = [seg.transition && "transition", seg.music && "music", seg.theme && "look"].filter(Boolean) as string[];

  return (
    <div className="editor-body">
      {rail}
      <main className="editor-center">
        <ViewSwitch value={view} onChange={setView} onPeek={() => setPeek(true)} />
        {view === "projector" ? (
          <>
            <StageFrame theme={theme} quizTitle={draft.title} royale={royale}>
              <SegmentIntro
                segment={info}
                edit={{
                  picture: picture ? pictureMenu(<img className="segment-intro-img" src={picture} alt="" />, "answer-pic") : pictureMenu("＋ Picture", "media-slot small-slot"),
                  name: (
                    <input
                      className="stage-input segment-intro-name"
                      value={seg.name}
                      maxLength={MAX_SEGMENT_NAME_LENGTH}
                      placeholder="Segment name"
                      aria-label="Segment name"
                      onChange={(e) => change({ name: e.target.value })}
                    />
                  ),
                  description: (
                    <input
                      className="stage-input segment-intro-desc"
                      value={seg.description}
                      maxLength={MAX_SEGMENT_DESCRIPTION_LENGTH}
                      placeholder="A line under the name (optional)"
                      aria-label="Segment description"
                      onChange={(e) => change({ description: e.target.value })}
                    />
                  ),
                }}
              />
            </StageFrame>
            {peek && (
              <ProjectorPeek onClose={() => setPeek(false)}>
                <StageFrame theme={theme} quizTitle={draft.title} royale={royale} exact>
                  <SegmentIntro segment={info} />
                </StageFrame>
              </ProjectorPeek>
            )}
            <p className="muted stage-hint">
              {seg.showIntro
                ? "The title screen shows before the segment's first question; the host presses Next to begin."
                : "The title screen is off: the segment starts straight with its first question. Its name still shows in the top bar."}
            </p>
          </>
        ) : (
          <PhoneFrame
            state={{
              ...samplePlayerState("intro", { questionIndex: seg.start, total: draft.questions.length, optionColors: theme.optionColors, optionCount: 4 }),
              segment: { name: seg.name || "Segment name", description: seg.description, pointsMultiplier: seg.pointsMultiplier },
            }}
          />
        )}
      </main>

      <Inspector label="Segment settings" buttonLabel={`⚙ ${seg.name || "Segment"} settings`}>
        <div className="inspector-head">
          <h2>Segment <span className="muted">· {seg.count} question{seg.count === 1 ? "" : "s"}</span></h2>
          <div className="row">
            <button onClick={() => ops.move(k, -1)} disabled={!can.up} aria-label="Move segment earlier" title="Move earlier">↑</button>
            <button onClick={() => ops.move(k, 1)} disabled={!can.down} aria-label="Move segment later" title="Move later">↓</button>
            <button onClick={addQuestion}>＋ Question</button>
          </div>
        </div>
        {segmentProblem(seg) && <p className="inspector-warn">⚠ {segmentProblem(seg)}. The quiz can't be saved until this is fixed.</p>}

        <Section title="Title screen">
          <label className="check">
            <input type="checkbox" checked={seg.showIntro} onChange={(e) => change({ showIntro: e.target.checked })} />
            <span><strong>Show a title screen</strong> <span className="muted">before the first question</span></span>
          </label>
        </Section>

        <Section title="Leaderboard">
          <label className="check">
            <input type="radio" checked={seg.leaderboard === "every"} onChange={() => change({ leaderboard: "every" })} />
            <span>After every question</span>
          </label>
          <label className="check">
            <input type="radio" checked={seg.leaderboard === "end"} onChange={() => change({ leaderboard: "end" })} />
            <span>Only after the segment's last question</span>
          </label>
        </Section>

        <Section title="Scoring">
          <label className="field narrow-field">
            Points
            <select value={seg.pointsMultiplier} onChange={(e) => change({ pointsMultiplier: Number(e.target.value) })}>
              {POINTS_MULTIPLIERS.map((m) => <option key={m} value={m}>{m === 1 ? "Normal" : `×${m} (answers and streak bonus)`}</option>)}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={seg.speedBonus} onChange={(e) => change({ speedBonus: e.target.checked })} />
            <span><strong>Speed bonus</strong> <span className="muted">{seg.speedBonus ? "— faster answers score more" : "— off: every right answer scores full points"}</span></span>
          </label>
          <label className="check">
            <input type="checkbox" checked={seg.streaks} onChange={(e) => change({ streaks: e.target.checked })} />
            <span><strong>Streak bonus</strong> <span className="muted">{seg.streaks ? "— when the host has streaks on" : "— off in this segment (streaks still keep counting)"}</span></span>
          </label>
        </Section>

        <Section title="New questions" hint="Time limit for questions you add to this segment.">
          <div className="row">
            <input
              type="number"
              className="narrow"
              min={MIN_TIME_LIMIT_SEC}
              max={MAX_TIME_LIMIT_SEC}
              value={seg.defaultTimeLimitSec ?? 20}
              aria-label="Time limit for new questions, in seconds"
              onChange={(e) => change({ defaultTimeLimitSec: Math.max(MIN_TIME_LIMIT_SEC, Math.min(MAX_TIME_LIMIT_SEC, Number(e.target.value) || MIN_TIME_LIMIT_SEC)) })}
            />
            <span className="muted">seconds</span>
          </div>
        </Section>

        {royale && (
          <Section title="⚔ Battle Royale">
            {endsGame ? (
              <p className="muted hint">This segment ends the game, so there is no elimination after it.</p>
            ) : (
              <EliminationField label="Elimination after this segment" rule={seg.eliminationAfter} onChange={(eliminationAfter) => change({ eliminationAfter })} />
            )}
          </Section>
        )}

        <details className="more-options" open={custom.length > 0 || undefined}>
          <summary>
            More options
            {custom.length > 0 && <span className="badge">Custom {custom.join(", ")}</span>}
          </summary>
          <Section title="Transition">
            <select value={seg.transition ?? ""} onChange={(e) => change({ transition: (e.target.value || null) as Transition | null })}>
              <option value="">Quiz default ({TRANSITION_LABELS[draft.transition]})</option>
              {TRANSITIONS.map((t) => <option key={t} value={t}>{TRANSITION_LABELS[t]}</option>)}
            </select>
          </Section>
          <Section title="Music for this segment" hint="Questions can still set their own.">
            <MusicSlots
              screens={["intro", "question", "reveal", "leaderboard", ...(royale && seg.eliminationAfter && !endsGame ? ["elimination" as const] : [])]}
              value={seg.music ?? {}}
              media={media}
              emptyLabel={() => "Quiz setting"}
              onChange={(m) => change({ music: Object.keys(m).length ? m : null })}
            />
          </Section>
          <Section title="Look for this segment" hint="Tick a setting to change it for this segment's title screen and questions.">
            <ThemeFields
              theme={seg.theme ?? {}}
              base={draft.theme}
              media={media}
              onUpload={upload}
              onChange={(t) => change({ theme: Object.keys(t).length ? t : null })}
            />
          </Section>
        </details>

        <Section title="Remove">
          <div className="row">
            <button onClick={() => ops.ungroup(k)} title="Remove the segment; its questions stay">Ungroup</button>
            <button
              className="danger"
              onClick={() => { if (confirm(`Delete "${seg.name || "this segment"}" and its ${seg.count} question${seg.count === 1 ? "" : "s"}?`)) ops.removeAll(k); }}
            >
              Delete with questions
            </button>
          </div>
          <p className="muted hint">Ungroup keeps the questions, outside segments.</p>
        </Section>
      </Inspector>
    </div>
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

/** Where a public quiz stands with the admin's review. */
function ReviewNotice({ review, dirty }: { review: QuizReview | null; dirty: boolean }) {
  const status = review?.status ?? "pending";
  return (
    <p className={`review-notice ${status}`} role="status">
      {status === "approved" && (dirty ? "✅ Listed publicly. Saving changes sends it back for review until it's approved again." : "✅ Approved and listed publicly.")}
      {status === "pending" && (dirty ? "⏳ Once saved, it waits for approval before it's listed publicly." : "⏳ Waiting for approval before it's listed publicly. You can still host it yourself.")}
      {status === "rejected" && (
        <>
          ❌ Not approved for the public list{review?.note ? <>: <em>{review.note}</em></> : "."} Change the quiz and save to send it for review again.
        </>
      )}
    </p>
  );
}

function SettingsTab(props: {
  draft: QuizInput;
  update: (p: Partial<QuizInput>) => void;
  media: MediaInfo[];
  quizId: string;
  editKey: string;
  role: QuizRole;
  local: boolean;
  sharing: QuizSharing | null;
  onSharing: (s: QuizSharing) => void;
  review: QuizReview | null;
  removals: MediaRemovalInfo[];
  backend: Backend;
  onMedia: (m: MediaInfo[]) => void;
  onDelete: () => void;
  onHost: () => void;
  dirty: boolean;
}) {
  const { draft, update, media, role, local } = props;
  const canPublish = !local && role !== "editor";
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
          <input type="checkbox" checked={draft.isPublic} disabled={!canPublish} onChange={(e) => update({ isPublic: e.target.checked })} />
          <span>
            <strong>Public</strong>{" "}
            <span className="muted">
              {local
                ? "— only quizzes kept in an account can be public."
                : role === "editor"
                  ? "— listed for every hoster. Only the quiz's owner can change this."
                  : "— listed for every hoster once approved. Private quizzes can only be hosted by you, or with the host link below if you share it."}
            </span>
          </span>
        </label>
        {draft.isPublic && !local && <ReviewNotice review={props.review} dirty={props.dirty} />}
      </div>

      <div className="card stack">
        <h2>Game rules</h2>
        <label className="field narrow-field">
          Game mode
          <select value={draft.mode} onChange={(e) => update({ mode: e.target.value as QuizInput["mode"] })}>
            <option value="classic">Classic — everyone plays every question</option>
            <option value="battle_royale">Battle Royale — players get eliminated along the way</option>
          </select>
        </label>
        {draft.mode === "battle_royale" && <RoyaleSettings draft={draft} update={update} />}
        <label className="check">
          <input type="checkbox" checked={draft.shuffleQuestions} onChange={(e) => update({ shuffleQuestions: e.target.checked })} />
          <span>
            <strong>Shuffle questions</strong>{" "}
            <span className="muted">
              — a new order each game.
              {draft.segments.length > 0 ? " Questions are mixed only within their segment; questions outside segments keep their place." : ""}
            </span>
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.shuffleSegments} disabled={draft.segments.length < 2} onChange={(e) => update({ shuffleSegments: e.target.checked })} />
          <span>
            <strong>Shuffle segment order</strong>{" "}
            <span className="muted">
              {draft.segments.length < 2
                ? "— needs two or more segments (add them on the Questions tab)."
                : "— the segments play in a new order each game; questions outside segments keep their place."}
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
          A screen without its own track plays the default track. Segments and questions can override it.
        </p>
        <MusicSlots
          screens={["default", "lobby", ...(draft.segments.length ? ["intro" as const] : []), "question", "reveal", "leaderboard", ...(draft.mode === "battle_royale" ? ["elimination" as const] : []), "final"]}
          value={draft.music}
          media={media}
          emptyLabel={(k) => (k === "default" ? "No music" : "Default track")}
          onChange={(music) => update({ music })}
        />
      </div>

      {props.removals.length > 0 && (
        <div className="card stack removal-notice" role="note">
          <h2>Files removed by AudQuiz</h2>
          <ul>
            {props.removals.map((r, i) => (
              <li key={i}>
                <strong>{r.originalName}</strong> ({new Date(r.createdAt).toLocaleDateString()}): {r.reason}
              </li>
            ))}
          </ul>
          <p className="muted flush">See the <Link to="/copyright">Copyright policy</Link> if you think this was a mistake.</p>
        </div>
      )}
      <MediaManager media={media} onMedia={props.onMedia} upload={props.backend.upload} deleteMedia={props.backend.deleteMedia} />

      {local && <DeviceOnlyCard quizId={props.quizId} dirty={props.dirty} />}
      {role === "owner" && !local && (
        <div className="card row spread">
          <span><strong>Reports</strong> <span className="muted">— results of finished games played with this quiz (no player names, kept 90 days).</span></span>
          <Link className="btn" to={`/reports?quiz=${props.quizId}`}>Open reports</Link>
        </div>
      )}
      {role === "owner" && !local && props.sharing && <SharingCard quizId={props.quizId} sharing={props.sharing} onSharing={props.onSharing} />}
      {role === "legacy" && props.sharing && <LegacyCard quizId={props.quizId} editKey={props.editKey} sharing={props.sharing} dirty={props.dirty} />}
      {role === "editor" && (
        <div className="card stack">
          <h2>Shared with you</h2>
          <p className="muted flush">You opened this quiz with its owner's edit link: you can change it and host it. Only the owner can delete it, make it public or change its links.</p>
        </div>
      )}

      {role !== "editor" && (
        <div className="card row spread">
          <span className="muted">Delete this quiz and all of its {local ? "files" : "uploaded files"}.</span>
          <button className="danger" onClick={props.onDelete}>Delete quiz</button>
        </div>
      )}
    </div>
  );
}

/** The owner's shared links: each off until turned on, and can be replaced by a new one. */
function SharingCard({ quizId, sharing, onSharing }: { quizId: string; sharing: QuizSharing; onSharing: (s: QuizSharing) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = async (patch: Parameters<typeof api.setSharing>[1], ask?: string) => {
    if (ask && !confirm(ask)) return;
    setBusy(true);
    setError("");
    try {
      onSharing(await api.setSharing(quizId, patch));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card stack">
      <h2>Sharing</h2>
      <p className="muted flush">You can always edit and host this quiz while signed in. To let others in, turn on a link and send it to them.</p>
      <label className="check">
        <input type="checkbox" checked={sharing.editLinkOn} disabled={busy} onChange={(e) => change({ editLinkOn: e.target.checked })} />
        <span>
          <strong>Edit link</strong> <span className="muted">— anyone with it can change and host this quiz, but not delete it, make it public or change these links.</span>
        </span>
      </label>
      {sharing.editLinkOn && (
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div style={{ flex: 1 }}><CopyLink label="Edit link" value={editLink(quizId, sharing.editKey)} /></div>
          <button disabled={busy} onClick={() => change({ resetEditKey: true }, "Make a new edit link? The current one stops working.")}>New link</button>
        </div>
      )}
      <label className="check">
        <input type="checkbox" checked={sharing.hostLinkOn} disabled={busy} onChange={(e) => change({ hostLinkOn: e.target.checked })} />
        <span>
          <strong>Host link</strong> <span className="muted">— anyone with it can host this quiz (it's needed only while the quiz is private).</span>
        </span>
      </label>
      {sharing.hostLinkOn && (
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div style={{ flex: 1 }}><CopyLink label="Host link" value={hostLink(quizId, sharing.hostKey)} /></div>
          <button disabled={busy} onClick={() => change({ resetHostKey: true }, "Make a new host link? The current one stops working.")}>New link</button>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

/** A quiz kept only in this browser: say so, and offer to move it into the account. */
function DeviceOnlyCard({ quizId, dirty }: { quizId: string; dirty: boolean }) {
  const me = useMe();
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const user = me?.user;
  const atCap = !!user && user.quizLimit !== null && user.quizCount >= user.quizLimit;
  async function move() {
    setError("");
    try {
      const newId = await saveLocalToAccount(quizId, setBusy);
      await refreshMe();
      navigate(`/edit/${newId}`, { replace: true });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="card stack">
      <h2>On this device only</h2>
      <p className="muted flush">
        This quiz and its files are kept in this browser and nowhere else. Hosting it sends its questions to the server for that game only.
        Clearing this browser's site data deletes it.
      </p>
      {!me ? null : !user ? (
        <div className="row spread">
          <span className="muted">Sign in to keep it in your account, open it anywhere and share it.</span>
          <a className="btn" href={signInUrl()}>Sign in with GitHub</a>
          <SignInTerms />
        </div>
      ) : atCap ? (
        <p className="muted flush">Your account already keeps {user.quizLimit} quizzes, the most it can. Delete one there to move this one in.</p>
      ) : (
        <div className="row spread">
          <span className="muted">{dirty ? "Save your changes first." : "Moves it (with its files) into your account and removes it from this device."}</span>
          <button className="primary" disabled={dirty || !!busy} onClick={move}>{busy || "Save to my account"}</button>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

/** A quiz made before accounts, opened with its edit link: its old links still work until someone claims it. */
function LegacyCard({ quizId, editKey, sharing, dirty }: { quizId: string; editKey: string; sharing: QuizSharing; dirty: boolean }) {
  const me = useMe();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const user = me?.user;
  async function claim() {
    setBusy(true);
    setError("");
    try {
      await api.claimQuiz(quizId, editKey);
      forgetMyQuiz(quizId);
      await refreshMe();
      navigate(`/edit/${quizId}`, { replace: true });
      window.location.reload();
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <div className="card stack">
      <h2>Links</h2>
      <p className="muted flush">
        This quiz was made before accounts. Until it's added to an account, anyone with the edit link can change or delete it, and anyone
        with the host link can host it. Adding it to your account turns both links off (you can turn them back on).
      </p>
      <CopyLink label="Edit link" value={editLink(quizId, editKey)} />
      <CopyLink label="Host link" value={hostLink(quizId, sharing.hostKey)} />
      {me && (
        user ? (
          <div className="row spread">
            <span className="muted">{dirty ? "Save your changes first." : "Keep it in your account."}</span>
            <button className="primary" disabled={busy || dirty} onClick={claim}>Add to my account</button>
          </div>
        ) : (
          <div className="row spread">
            <span className="muted">Sign in to keep it in your account.</span>
            <a className="btn" href={signInUrl(`/edit/${quizId}#key=${encodeURIComponent(editKey)}`)}>Sign in with GitHub</a>
            <SignInTerms />
          </div>
        )
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

/** Battle Royale: where eliminations come from (segments, or automatic ones spread over the game). */
function RoyaleSettings({ draft, update }: { draft: QuizInput; update: (p: Partial<QuizInput>) => void }) {
  const fromSegments = draft.segments.filter((sg) => sg.eliminationAfter && sg.count > 0);
  const auto = draft.royaleAuto;
  const setAuto = (patch: Partial<RoyaleAuto>) => {
    const next = { ...auto!, ...patch };
    // Rule mode keeps one rule per elimination.
    const rules: EliminationRule[] = Array.from({ length: next.count }, (_, i) => next.rules[i] ?? next.rules[next.rules.length - 1] ?? { type: "percent", value: 25 });
    update({ royaleAuto: { ...next, rules } });
  };
  const points = autoPointsOf(draft);
  if (fromSegments.length > 0) {
    return (
      <p className="muted flush">
        Eliminations come from your segments: {fromSegments.map((sg) => `after "${sg.name}" (${describeRule(sg.eliminationAfter!).toLowerCase()})`).join(", ")}.
        The game ends early when one player is left.
      </p>
    );
  }
  return (
    <div className="stack royale-auto">
      <p className="muted flush">
        Set an elimination on a segment (Questions tab, click the segment), or let the game spread them evenly over the questions:
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={!!auto}
          onChange={(e) => update({ royaleAuto: e.target.checked ? { count: 2, mode: "rules", rules: [{ type: "percent", value: 25 }, { type: "percent", value: 25 }], finalists: 5 } : null })}
        />
        <span><strong>Automatic eliminations</strong></span>
      </label>
      {auto && (
        <>
          <label className="field narrow-field">
            Number of eliminations
            <input
              type="number"
              min={ROYALE_AUTO_LIMITS.count.min}
              max={ROYALE_AUTO_LIMITS.count.max}
              value={auto.count}
              onChange={(e) => setAuto({ count: Math.max(ROYALE_AUTO_LIMITS.count.min, Math.min(ROYALE_AUTO_LIMITS.count.max, Math.round(Number(e.target.value)) || 1)) })}
            />
          </label>
          <p className="muted flush">
            {points.length === 0
              ? "Add more questions: there must be questions between eliminations."
              : `With ${draft.questions.length} questions: after question${points.length === 1 ? "" : "s"} ${points.map((p) => p + 1).join(", ")}.`}
            {points.length > 0 && points.length < auto.count && ` Only ${points.length} fit.`}
          </p>
          <label className="check">
            <input type="radio" checked={auto.mode === "rules"} onChange={() => setAuto({ mode: "rules" })} />
            <span><strong>Set a rule for each elimination</strong></span>
          </label>
          <label className="check">
            <input type="radio" checked={auto.mode === "finalists"} onChange={() => setAuto({ mode: "finalists" })} />
            <span><strong>Aim for a number of finalists</strong> <span className="muted">— the game works out how many to cut each time (always at least one)</span></span>
          </label>
          {auto.mode === "rules" ? (
            auto.rules.slice(0, auto.count).map((r, i) => (
              <EliminationField
                key={i}
                label={`Elimination ${i + 1}`}
                noneLabel={null}
                rule={r}
                onChange={(rule) => rule && setAuto({ rules: auto.rules.map((x, n) => (n === i ? rule : x)) })}
              />
            ))
          ) : (
            <label className="field narrow-field">
              Players left for the last part
              <input
                type="number"
                min={ROYALE_AUTO_LIMITS.finalists.min}
                max={ROYALE_AUTO_LIMITS.finalists.max}
                value={auto.finalists}
                onChange={(e) => setAuto({ finalists: Math.max(1, Math.min(ROYALE_AUTO_LIMITS.finalists.max, Math.round(Number(e.target.value)) || 1)) })}
              />
            </label>
          )}
        </>
      )}
      <p className="muted flush">The game ends early when one player is left.</p>
    </div>
  );
}
