import Field from "../components/Field";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { TopBar, SignInTerms } from "./Home";
import { Lobby, Final, SegmentIntro, SegmentPill } from "./HostGame";
import QuestionStage from "../components/QuestionStage";
import QuestionMedia from "../components/QuestionMedia";
import { Celebration } from "../components/ThemeExtras";
import { api, editLink, hostLink, keyFromHash, saveMyQuiz, forgetMyQuiz, OPTION_LETTERS, refreshMe, setLocalMediaUrls, signInUrl, useMe } from "../lib";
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
import { DemoButton, QuestionDemo } from "../editor/Demo";
import { MascotTab } from "../editor/MascotTab";
import { FinaleFields, MascotOverrideFields, ScriptsEditor, useMascotPlay } from "../editor/MascotFields";
import { THEME_PRESETS, PresetSwatch, applyPreset } from "../editor/presets";
import MyPresets from "../editor/MyPresets";
import SegmentLooks, { addLook } from "../editor/SegmentLooks";
import { QuestionFit, QuizFit } from "../editor/ScreenFit";
import FitScreen from "../components/FitScreen";
import { langNow, ruleText, tNow, useT } from "../i18n";
import { ContrastWarnings } from "../editor/contrast";
import {
  DEFAULT_THEME,
  NEW_QUIZ_THEME,
  MAX_OPTIONS,
  MIN_OPTIONS,
  MAX_TIME_LIMIT_SEC,
  MIN_TIME_LIMIT_SEC,
  TRANSITIONS,
  CELEBRATION_LIMITS,
  DEFAULT_CELEBRATION,
  mergeTheme,
  segmentTheme,
  QUESTION_MASCOT_MOMENTS,
  DEFAULT_MASCOT,
  type Mascot,
  SEGMENT_MASCOT_MOMENTS,
  type MascotOverride,
  type ThemeOverride,
  cleanScripts,
  cleanThemeMedia,
  mediaKindOf,
  autoEliminationPoints,
  MAX_SEGMENT_NAME_LENGTH,
  MAX_SEGMENT_DESCRIPTION_LENGTH,
  POINTS_MULTIPLIERS,
  REPORT_RETENTION_DAYS,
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
  type DemoCrowd,
  MULTI_SCORINGS,
  type MultiScoring,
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

type Tab = "questions" | "screens" | "theme" | "mascot" | "settings";
const TABS: { id: Tab; icon: string }[] = [
  { id: "questions", icon: "❓" },
  { id: "screens", icon: "🏁" },
  { id: "theme", icon: "🎨" },
  { id: "mascot", icon: "🦊" },
  { id: "settings", icon: "⚙️" },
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
      const t = tNow();
      const segBad = input.segments.findIndex((sg) => segmentProblem(t, sg));
      if (segBad >= 0) throw new Error(`${t.editor.segmentN(segBad + 1)}: ${segmentProblem(t, input.segments[segBad])}`);
      const bad = input.questions.findIndex((q) => questionProblem(t, q));
      if (bad >= 0) throw new Error(`${t.play.question(bad + 1)}: ${questionProblem(t, input.questions[bad])}`);
      return { quiz: await saveLocalQuiz(id, input), review: null };
    },
    remove: () => deleteLocalQuiz(id),
    upload: (file) => addLocalMedia(id, file),
    deleteMedia: (mediaId) => deleteLocalMedia(id, mediaId),
  };
}

export default function Editor() {
  const t = useT();
  const e = t.editor;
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
        <div className="card error" role="alert">{e.couldNotOpen(loadError)}</div>
      </div>
    );
  }
  if (!draft) return <div className="page"><TopBar /><p className="muted">{t.common.loading}</p></div>;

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
    setStatus(e.saving);
    try {
      // Questions nobody started on are left out (segments shrink to match).
      const kept = keepQuestions(draft.questions, draft.segments, (q) => !isBlankQuestion(q));
      const { quiz, review } = await backend.save({ ...draft, ...kept });
      setReview(review);
      const { id: _id, createdAt: _c, updatedAt: _u, ...input } = quiz;
      setDraft(input.questions.length ? input : { ...input, questions: [newQuestion()] });
      setDirty(false);
      setStatus(e.saved);
      if (role === "legacy" && sharing) saveMyQuiz({ id, title: quiz.title, editKey, hostKey: sharing.hostKey });
    } catch (err: any) {
      setStatus("");
      setError(err.message);
      // Point at the first segment or question that can't be saved.
      const badSeg = draft.segments.findIndex((sg) => segmentProblem(t, sg));
      const bad = draft.questions.findIndex((q) => questionProblem(t, q));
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
    if (!confirm(e.deleteQuizConfirm)) return;
    try {
      await backend.remove();
    } catch (err: any) {
      return setError(err.message);
    }
    forgetMyQuiz(id);
    refreshMe();
    navigate("/create");
  }

  // A device-only quiz's files have addresses of their own in this browser.
  if (local) setLocalMediaUrls(new Map(media.map((m) => [m.id, m.url])));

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
    const models = new Set(m.filter((x) => mediaKindOf(x.mimeType) === "model").map((x) => x.id));
    setDraft((d) => d && {
      ...d,
      theme: cleanThemeMedia(d.theme, images, fonts, models),
      music: scrubMusic(d.music, ids),
      ...(d.looks ? { looks: d.looks.map((l) => ({ ...l, theme: cleanThemeMedia(l.theme, images, fonts, models) })) } : {}),
      segments: d.segments.map((sg) => {
        const sm = sg.music && scrubMusic(sg.music, ids);
        return {
          ...sg,
          music: sm && Object.keys(sm).length ? sm : null,
          theme: cleanThemeMedia(sg.theme, images, fonts, models),
          mediaId: sg.mediaId && images.has(sg.mediaId) ? sg.mediaId : null,
        };
      }),
      questions: d.questions.map((q) => {
        const qm = q.music && scrubMusic(q.music, ids);
        return {
          ...q,
          music: qm && Object.keys(qm).length ? qm : null,
          theme: cleanThemeMedia(q.theme, images, fonts, models),
          mediaId: q.mediaId && ids.has(q.mediaId) ? q.mediaId : null,
          options: q.options.map((o) => ({ ...o, mediaId: o.mediaId && ids.has(o.mediaId) ? o.mediaId : null, mascot: o.mascot && cleanScripts(o.mascot, images) })),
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
        <Link to="/" className="logo" aria-label="AudQuiz">Aud<span>Quiz</span></Link>
        <Field label={t.create.quizTitle} className="editor-title-field">
          <input
            className="editor-title"
            value={draft.title}
            maxLength={200}
            dir="auto"
            onChange={(ev) => update({ title: ev.target.value })}
          />
        </Field>
        <div className="spacer" />
        <span className={`save-state ${error ? "error" : "muted"}`} role="status">{error || status || (dirty ? e.unsaved : "")}</span>
        <button className="hide-narrow" onClick={host} disabled={dirty} title={dirty ? e.saveFirst : ""}>
          {e.hostThis}
        </button>
        <button className="primary" onClick={save} disabled={!dirty} title={e.saveShortcut}>{t.common.save}</button>
      </header>

      <div className="editor-columns">
        <nav className="tabs editor-tabs" aria-label={e.sections} data-reveal="">
          {TABS.map((x) => (
            <button key={x.id} aria-current={tab === x.id ? "page" : undefined} className={tab === x.id ? "active" : ""} onClick={() => setTab(x.id)}>
              <span className="tab-icon" aria-hidden>{x.icon}</span>
              <span>{e.tabs[x.id]}</span>
            </button>
          ))}
        </nav>
        <div className="editor-main">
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
              update={update}
              upload={upload}
            />
          )}
          {tab === "screens" && <ScreensTab draft={draft} media={media} upload={upload} update={update} />}
          {tab === "theme" && <ThemeTab draft={draft} sel={sel} media={media} upload={upload} setTheme={setTheme} update={update} openQuestion={(i) => { openQuestion(i); setTab("questions"); }} />}
          {tab === "mascot" && <MascotTab draft={draft} sel={sel} media={media} upload={upload} setTheme={setTheme} />}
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
      </div>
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
  const e = useT().editor;
  return (
    <div className="stage-toolbar">
      <div className="segmented" data-reveal="" role="group" aria-label={e.preview}>
        <button aria-pressed={value === "projector"} className={value === "projector" ? "active" : ""} onClick={() => onChange("projector")}><span aria-hidden="true">🖥 </span>{e.projector}</button>
        <button aria-pressed={value === "phone"} className={value === "phone" ? "active" : ""} onClick={() => onChange("phone")}><span aria-hidden="true">📱 </span>{e.phone}</button>
      </div>
      {extra}
      {narrow && onPeek && value === "projector" && <button onClick={onPeek}><span aria-hidden="true">🔍 </span>{e.projectorView}</button>}
    </div>
  );
}

/** A block of the side panel. A lone text box or menu needs no title: its label is on its border. */
function Section({ title, children, hint }: { title?: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <section className="panel-section">
      {title && <h3>{title}</h3>}
      {hint && <p className="muted hint">{hint}</p>}
      {children}
    </section>
  );
}

/** A segment's or question's look with its mascot changes replaced; null when nothing is left. */
function withMascot(theme: ThemeOverride | null, mascot: MascotOverride | null): ThemeOverride | null {
  const { mascot: _, ...rest } = theme ?? {};
  const next: ThemeOverride = mascot ? { ...rest, mascot } : rest;
  return Object.keys(next).length ? next : null;
}

/** Whether a look changes more than the mascot (which has its own badge). */
const hasOwnLook = (theme: ThemeOverride | null) => !!withMascot(theme, null);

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

function QuestionsTab({ draft, sel, segSel, media, onSelect, onSelectSegment, ops, segOps, onChange, update, upload }: {
  draft: QuizInput;
  sel: number;
  segSel: number | null;
  media: MediaInfo[];
  onSelect: (i: number) => void;
  onSelectSegment: (k: number) => void;
  ops: QuestionOps;
  segOps: SegmentOps;
  onChange: (p: Partial<QuestionInput>) => void;
  update: (p: Partial<QuizInput>) => void;
  upload: Upload;
}) {
  const rail = (
    <Rail
      questions={draft.questions}
      segments={draft.segments}
      quizTheme={draft.theme}
      looks={draft.looks}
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
    return <SegmentEditor key={segSel} draft={draft} k={segSel} media={media} upload={upload} ops={segOps} update={update} addQuestion={() => ops.addTo(segSel)} rail={rail} />;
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
  const t = useT();
  const e = t.editor;
  const q = draft.questions[sel];
  const [view, setView] = useState<"projector" | "phone">("projector");
  const [replay, setReplay] = useState(0);
  const [peek, setPeek] = useState(false);
  const [play, startPlay, stopPlay] = useMascotPlay();
  /** The open demo of this question, with CPU players or (null) without. */
  const [demo, setDemo] = useState<{ crowd: DemoCrowd | null } | null>(null);
  const demoProblem = isBlankQuestion(q) ? e.problems.noText : questionProblem(t, q);
  const openDemo = (crowd: DemoCrowd | null) => {
    // Anything the editor is playing would talk over the demo.
    stopPlay();
    document.querySelectorAll<HTMLMediaElement>("audio, video").forEach((m) => m.pause());
    setDemo({ crowd });
  };
  useEffect(stopPlay, [sel]); // another question: don't go on with this one's lines
  const si = segmentOf(draft.segments, sel);
  const seg = si >= 0 ? draft.segments[si] : null;
  const segTheme = segmentTheme(draft, seg);
  const theme = mergeTheme(segTheme, q.theme);
  const transition = q.transition ?? seg?.transition ?? draft.transition;
  const pill = seg ? { name: seg.name || e.segment, position: sel - seg.start + 1, count: seg.count, pointsMultiplier: seg.pointsMultiplier } : undefined;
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
      label={q.options[i].mediaId ? e.changeAnswerPic(OPTION_LETTERS[i]) : e.addAnswerPic(OPTION_LETTERS[i])}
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
      label={q.mediaId ? e.changeQuestionMedia : e.addQuestionMedia}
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
          extra={
            <>
              {view === "projector" && transition !== "none" && (
                <button onClick={() => setReplay((k) => k + 1)} title={e.replayHint}>{e.replay}</button>
              )}
              <DemoButton problem={demoProblem} onStart={openDemo} />
            </>
          }
        />
        {demo && <QuestionDemo draft={draft} index={sel} media={media} crowd={demo.crowd} onClose={() => setDemo(null)} />}
        {view === "projector" ? (
          <>
            <StageFrame
              theme={theme}
              quizTitle={draft.title}
              progress={{ index: sel, total: draft.questions.length }}
              segment={pill}
              royale={royale}
              corner
              onSet
              bodyKey={`${sel}-${replay}-${transition}`}
              bodyClass={replay ? `aq-enter-${transition}` : ""}
              play={play}
            >
              <QuestionStage
                text={q.text}
                options={q.options.map((o) => ({ ...o, mediaUrl: urlOf(o.mediaId) }))}
                selectAll={q.selectAll}
                secondsLeft={q.timeLimitSec}
                totalSeconds={q.timeLimitSec}
                sideInfo={<div className="side-pill"><strong>0 / 8</strong> {t.host.answered}</div>}
                media={qMedia && qKind ? (
                  <div className="media-edit">
                    <QuestionMedia media={{ url: qMedia.url, kind: qKind }} />
                    {mediaMenu(e.change, "media-edit-btn")}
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
                  mediaSlot: mediaMenu(`＋ ${e.addQuestionMedia}`, "media-slot"),
                }}
              />
            </StageFrame>
            {peek && (
              <ProjectorPeek onClose={() => setPeek(false)}>
                <StageFrame theme={theme} quizTitle={draft.title} progress={{ index: sel, total: draft.questions.length }} segment={pill} royale={royale} corner onSet exact>
                  <QuestionStage
                    text={q.text}
                    options={q.options.map((o) => ({ ...o, mediaUrl: urlOf(o.mediaId) }))}
                    selectAll={q.selectAll}
                    secondsLeft={q.timeLimitSec}
                    totalSeconds={q.timeLimitSec}
                    sideInfo={<div className="side-pill"><strong>0 / 8</strong> {t.host.answered}</div>}
                    media={qMedia && qKind ? <QuestionMedia media={{ url: qMedia.url, kind: qKind }} /> : null}
                  />
                </StageFrame>
              </ProjectorPeek>
            )}
            <p className="muted stage-hint">{e.stageHint(q.shuffleAnswers)} {e.codeHint}</p>
            <QuestionFit draft={draft} index={sel} media={media} />
          </>
        ) : (
          <PhoneFrame
            state={samplePlayerState("question", {
              questionIndex: sel, total: draft.questions.length, optionColors: theme.optionColors, optionTextColors: theme.optionTextColors, surfaces: theme.surfaces, optionCount: q.options.length, selectAll: q.selectAll,
            })}
          />
        )}
      </main>

      <Inspector label={e.questionSettings} buttonLabel={e.questionNSettings(sel + 1)}>
        <div className="inspector-head">
          <h2>{t.play.question(sel + 1)} <span className="muted">{t.play.rankOf(draft.questions.length)}</span></h2>
          <div className="row">
            <button onClick={() => ops.step(sel, -1)} aria-label={e.moveEarlier} title={e.moveEarlierHint}>↑</button>
            <button onClick={() => ops.step(sel, 1)} aria-label={e.moveLater} title={e.moveLaterHint}>↓</button>
            <button onClick={() => ops.duplicate(sel)}>{e.duplicate}</button>
            <button className="danger" onClick={() => { if (confirm(e.deleteQuestionConfirm(sel + 1))) ops.remove(sel); }}>{t.common.delete}</button>
          </div>
        </div>
        {questionProblem(t, q) && <p className="inspector-warn" role="alert">⚠ {e.cantSave(questionProblem(t, q)!)}</p>}
        {isBlankQuestion(q) && <p className="muted hint">{e.emptyLeftOut}</p>}

        {draft.segments.length > 0 && (
          <Section>
            <Field label={e.segment}>
              <select value={si} onChange={(ev) => ops.moveInto(sel, Number(ev.target.value) < 0 ? null : Number(ev.target.value))}>
                <option value={-1}>{e.noSegment}</option>
                {draft.segments.map((sg, k) => <option key={k} value={k}>{sg.name || e.segmentN(k + 1)}</option>)}
              </select>
            </Field>
            {seg && (seg.pointsMultiplier > 1 || !seg.speedBonus || !seg.streaks) && (
              <p className="muted hint">
                {e.scoringHere([seg.pointsMultiplier > 1 && t.host.timesPoints(seg.pointsMultiplier), !seg.speedBonus && e.noSpeedBonus, !seg.streaks && e.noStreakBonus].filter(Boolean).join(", "))}
              </p>
            )}
          </Section>
        )}

        <Section>
          <div className="row">
            <Field label={e.timeLimit}>
              <input
                type="number"
                className="narrow"
                min={MIN_TIME_LIMIT_SEC}
                max={MAX_TIME_LIMIT_SEC}
                value={q.timeLimitSec}
                aria-label={e.timeLimitSeconds}
                onChange={(ev) => onChange({ timeLimitSec: Math.max(MIN_TIME_LIMIT_SEC, Math.min(MAX_TIME_LIMIT_SEC, Number(ev.target.value) || MIN_TIME_LIMIT_SEC)) })}
              />
            </Field>
            <span className="muted">{e.seconds}</span>
            {[10, 20, 30, 60].map((s) => (
              <button key={s} className={`chip ${q.timeLimitSec === s ? "active" : ""}`} aria-pressed={q.timeLimitSec === s} aria-label={t.common.seconds(s)} onClick={() => onChange({ timeLimitSec: s })}>{s}</button>
            ))}
          </div>
        </Section>

        <Section title={e.answers}>
          <Field label={e.answerType}>
            <select value={q.selectAll ? "all" : "one"} onChange={(ev) => onChange({ selectAll: ev.target.value === "all" })}>
              <option value="one">{e.oneCorrect}</option>
              <option value="all">{e.allCorrect}</option>
            </select>
          </Field>
          {q.selectAll && !q.singleHintDismissed && q.options.filter((o) => o.isCorrect).length === 1 && (
            <div className="single-hint" role="status">
              <p>{e.singleHint}</p>
              <div className="row">
                <button type="button" className="primary" onClick={() => onChange({ selectAll: false })}>{e.switchSingle}</button>
                <button type="button" onClick={() => onChange({ singleHintDismissed: true })}>{e.keepSelectAll}</button>
              </div>
            </div>
          )}
          {q.selectAll && (
            <>
              <Field label={e.scoring}>
                <select value={q.scoring ?? "exact"} onChange={(ev) => onChange({ scoring: ev.target.value as MultiScoring })}>
                  {MULTI_SCORINGS.map((s) => <option key={s} value={s}>{e.scorings[s]}</option>)}
                </select>
              </Field>
              <p className="muted hint">{e.scoringHints[q.scoring ?? "exact"]}</p>
              {!q.options.some((o) => o.isCorrect) && <p className="none-marked" role="status">{e.noneMarked}</p>}
            </>
          )}
          <label className="check">
            <input type="checkbox" checked={q.shuffleAnswers} onChange={(ev) => onChange({ shuffleAnswers: ev.target.checked })} />
            <span>
              <strong>{e.shuffle}</strong>
              <span className="muted"> — {q.shuffleAnswers ? e.shuffleOn : e.shuffleOff}</span>
            </span>
          </label>
          <p className="muted hint">{q.selectAll ? e.markCorrectAll : e.markCorrect}</p>
        </Section>

        {(qKind === "video" || qKind === "audio") && (
          <Section title={e.timerStarts}>
            <label className="check">
              <input type="radio" name={`timer-${sel}`} checked={q.timerStart === "with_question"} onChange={() => onChange({ timerStart: "with_question" })} />
              <span>{e.timerWithQuestion}</span>
            </label>
            <label className="check">
              <input type="radio" name={`timer-${sel}`} checked={q.timerStart === "after_media"} onChange={() => onChange({ timerStart: "after_media" })} />
              <span>{e.timerAfterMedia}</span>
            </label>
          </Section>
        )}

        <MoreOptions q={q} quiz={draft} seg={seg} media={media} upload={upload} onChange={onChange} />
        <MascotOverrideFields
          key={`mascot-${sel}`}
          value={q.theme?.mascot}
          base={segTheme.mascot}
          moments={QUESTION_MASCOT_MOMENTS}
          question
          answers={q.options}
          onAnswer={(i, mascot) => setOption(i, { mascot })}
          media={media}
          onUpload={upload}
          onChange={(m) => onChange({ theme: withMascot(q.theme, m) })}
          onPlay={startPlay}
        />
      </Inspector>
    </div>
  );
}

/** Rarely changed settings, folded away; a badge says which ones differ from the quiz's defaults. */
function MoreOptions({ q, quiz, seg, media, upload, onChange }: {
  q: QuestionInput; quiz: QuizInput; seg: SegmentInput | null; media: MediaInfo[]; upload: Upload; onChange: (p: Partial<QuestionInput>) => void;
}) {
  const e = useT().editor;
  const custom = [q.transition && e.customWhat.transition, q.music && e.customWhat.music, hasOwnLook(q.theme) && e.customWhat.look].filter(Boolean) as string[];
  const inherited = seg?.transition ? e.fromSegment(e.transitions[seg.transition]) : e.quizDefault(e.transitions[quiz.transition]);
  return (
    <details className="more-options" open={custom.length > 0 || undefined}>
      <summary>
        {e.moreOptions}
        {custom.length > 0 && <span className="badge">{e.custom(custom.join(", "))}</span>}
      </summary>
      <Section>
        <Field label={e.transition}>
          <select value={q.transition ?? ""} onChange={(ev) => onChange({ transition: (ev.target.value || null) as Transition | null })}>
            <option value="">{inherited}</option>
            {TRANSITIONS.map((x) => <option key={x} value={x}>{e.transitions[x]}</option>)}
          </select>
        </Field>
      </Section>
      <Section title={e.musicQuestion}>
        <MusicSlots
          screens={["question", "reveal", "leaderboard"]}
          value={q.music ?? {}}
          media={media}
          emptyLabel={(k) => (seg?.music?.[k] ? e.segmentSetting : e.quizSetting)}
          onChange={(m) => onChange({ music: Object.keys(m).length ? m : null })}
        />
      </Section>
      <Section title={e.lookQuestion} hint={e.lookQuestionHint}>
        <ThemeFields
          theme={q.theme ?? {}}
          base={segmentTheme(quiz, seg)}
          media={media}
          onUpload={upload}
          onChange={(th) => onChange({ theme: Object.keys(th).length ? th : null })}
        />
      </Section>
    </details>
  );
}

// ======================= segments =======================

/** A segment open in the Questions tab: its title screen on the stage, its settings beside it. */
function SegmentEditor({ draft, k, media, upload, ops, update, addQuestion, rail }: {
  draft: QuizInput;
  k: number;
  media: MediaInfo[];
  upload: Upload;
  ops: SegmentOps;
  update: (p: Partial<QuizInput>) => void;
  addQuestion: () => void;
  rail: React.ReactNode;
}) {
  const t = useT();
  const e = t.editor;
  const seg = draft.segments[k];
  const change = (patch: Partial<SegmentInput>) => ops.change(k, patch);
  const [view, setView] = useState<"projector" | "phone">("projector");
  const [peek, setPeek] = useState(false);
  const [play, startPlay] = useMascotPlay();
  const theme = segmentTheme(draft, seg);
  const look = draft.looks?.find((l) => l.id === seg.lookId);
  /** Turns this segment's changes (on top of the look it uses) into a look others can use too. */
  const shareLook = (name: string) => {
    const { mascot, ...own } = seg.theme ?? {};
    const added = addLook(draft, name, { ...look?.theme, ...own }, (i) => i === k);
    if (added) update({ ...added.patch, segments: added.patch.segments.map((s, i) => (i === k ? { ...s, theme: mascot ? { mascot } : null } : s)) });
  };
  const royale = draft.mode === "battle_royale";
  const endsGame = seg.count > 0 && seg.start + seg.count >= draft.questions.length;
  const can = segmentCanMove(draft.questions, draft.segments, k);
  const picture = media.find((m) => m.id === seg.mediaId)?.url ?? null;
  const info = { name: seg.name || e.segmentName, description: seg.description, mediaUrl: picture, count: seg.count, pointsMultiplier: seg.pointsMultiplier, speedBonus: seg.speedBonus };
  const pictureMenu = (children: React.ReactNode, className: string) => (
    <MediaMenu
      className={className}
      label={seg.mediaId ? e.changeIntroPic : e.addIntroPic}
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
  const custom = [seg.transition && e.customWhat.transition, seg.music && e.customWhat.music, hasOwnLook(seg.theme) && e.customWhat.look].filter(Boolean) as string[];

  return (
    <div className="editor-body">
      {rail}
      <main className="editor-center">
        <ViewSwitch value={view} onChange={setView} onPeek={() => setPeek(true)} />
        {view === "projector" ? (
          <>
            <StageFrame theme={theme} quizTitle={draft.title} royale={royale} play={play}>
              <SegmentIntro
                segment={info}
                edit={{
                  picture: picture ? pictureMenu(<img className="segment-intro-img" src={picture} alt="" />, "answer-pic") : pictureMenu(`＋ ${e.picture}`, "media-slot small-slot"),
                  name: (
                    <input
                      className="stage-input segment-intro-name"
                      value={seg.name}
                      maxLength={MAX_SEGMENT_NAME_LENGTH}
                      placeholder={e.segmentName}
                      aria-label={e.segmentName}
                      dir="auto"
                      onChange={(ev) => change({ name: ev.target.value })}
                    />
                  ),
                  description: (
                    <input
                      className="stage-input segment-intro-desc"
                      value={seg.description}
                      maxLength={MAX_SEGMENT_DESCRIPTION_LENGTH}
                      placeholder={e.segmentDescPlaceholder}
                      aria-label={e.segmentDesc}
                      dir="auto"
                      onChange={(ev) => change({ description: ev.target.value })}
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
              {seg.showIntro ? e.introOnHint : e.introOffHint}
            </p>
          </>
        ) : (
          <PhoneFrame
            state={{
              ...samplePlayerState("intro", { questionIndex: seg.start, total: draft.questions.length, optionColors: theme.optionColors, optionTextColors: theme.optionTextColors, surfaces: theme.surfaces, optionCount: 4 }),
              segment: { name: seg.name || e.segmentName, description: seg.description, pointsMultiplier: seg.pointsMultiplier },
            }}
          />
        )}
      </main>

      <Inspector label={e.segmentSettings} buttonLabel={e.namedSettings(seg.name || e.segment)}>
        <div className="inspector-head">
          <h2>{e.segment} <span className="muted">· {t.common.questions(seg.count)}</span></h2>
          <div className="row">
            <button onClick={() => ops.move(k, -1)} disabled={!can.up} aria-label={e.moveSegmentEarlier} title={e.moveEarlier}>↑</button>
            <button onClick={() => ops.move(k, 1)} disabled={!can.down} aria-label={e.moveSegmentLater} title={e.moveLater}>↓</button>
            <button onClick={addQuestion}>＋ {e.question}</button>
          </div>
        </div>
        {segmentProblem(t, seg) && <p className="inspector-warn" role="alert">⚠ {e.cantSave(segmentProblem(t, seg)!)}</p>}

        <Section title={e.titleScreen}>
          <label className="check">
            <input type="checkbox" checked={seg.showIntro} onChange={(ev) => change({ showIntro: ev.target.checked })} />
            <span><strong>{e.showTitleScreen}</strong> <span className="muted">{e.beforeFirst}</span></span>
          </label>
        </Section>

        <Section title={e.leaderboard}>
          <label className="check">
            <input type="radio" name={`lb-${k}`} checked={seg.leaderboard === "every"} onChange={() => change({ leaderboard: "every" })} />
            <span>{e.lbEvery}</span>
          </label>
          <label className="check">
            <input type="radio" name={`lb-${k}`} checked={seg.leaderboard === "end"} onChange={() => change({ leaderboard: "end" })} />
            <span>{e.lbEnd}</span>
          </label>
        </Section>

        <Section title={e.scoring}>
          <Field label={e.points} className="narrow-field">
            <select value={seg.pointsMultiplier} onChange={(ev) => change({ pointsMultiplier: Number(ev.target.value) })}>
              {POINTS_MULTIPLIERS.map((m) => <option key={m} value={m}>{m === 1 ? e.normal : e.multiplied(m)}</option>)}
            </select>
          </Field>
          <label className="check">
            <input type="checkbox" checked={seg.speedBonus} onChange={(ev) => change({ speedBonus: ev.target.checked })} />
            <span><strong>{e.speedBonus}</strong> <span className="muted">— {seg.speedBonus ? e.speedOn : e.speedOff}</span></span>
          </label>
          <label className="check">
            <input type="checkbox" checked={seg.streaks} onChange={(ev) => change({ streaks: ev.target.checked })} />
            <span><strong>{e.streakBonus}</strong> <span className="muted">— {seg.streaks ? e.streakOn : e.streakOff}</span></span>
          </label>
        </Section>

        <Section>
          <div className="row">
            <Field label={e.newQuestions}>
              <input
                type="number"
                className="narrow"
                min={MIN_TIME_LIMIT_SEC}
                max={MAX_TIME_LIMIT_SEC}
                value={seg.defaultTimeLimitSec ?? 20}
                aria-label={e.newQuestionsSeconds}
                onChange={(ev) => change({ defaultTimeLimitSec: Math.max(MIN_TIME_LIMIT_SEC, Math.min(MAX_TIME_LIMIT_SEC, Number(ev.target.value) || MIN_TIME_LIMIT_SEC)) })}
              />
            </Field>
            <span className="muted">{e.seconds}</span>
          </div>
          <p className="muted hint">{e.newQuestionsHint}</p>
        </Section>

        {royale && (
          <Section title={`⚔ ${t.host.battleRoyale}`}>
            {endsGame ? (
              <p className="muted hint">{e.segmentEndsGame}</p>
            ) : (
              <EliminationField label={e.elimAfterSegment} rule={seg.eliminationAfter} onChange={(eliminationAfter) => change({ eliminationAfter })} />
            )}
          </Section>
        )}

        <details className="more-options" open={custom.length > 0 || undefined}>
          <summary>
            {e.moreOptions}
            {custom.length > 0 && <span className="badge">{e.custom(custom.join(", "))}</span>}
          </summary>
          <Section>
            <Field label={e.transition}>
              <select value={seg.transition ?? ""} onChange={(ev) => change({ transition: (ev.target.value || null) as Transition | null })}>
                <option value="">{e.quizDefault(e.transitions[draft.transition])}</option>
                {TRANSITIONS.map((x) => <option key={x} value={x}>{e.transitions[x]}</option>)}
              </select>
            </Field>
          </Section>
          <Section title={e.musicSegment} hint={e.musicSegmentHint}>
            <MusicSlots
              screens={["intro", "question", "reveal", "leaderboard", ...(royale && seg.eliminationAfter && !endsGame ? ["elimination" as const] : [])]}
              value={seg.music ?? {}}
              media={media}
              emptyLabel={() => e.quizSetting}
              onChange={(m) => change({ music: Object.keys(m).length ? m : null })}
            />
          </Section>
          <Section title={e.lookSegment} hint={e.lookSegmentHint}>
            {(!!draft.looks?.length || hasOwnLook(seg.theme)) && (
              <div className="row">
                {!!draft.looks?.length && (
                  <Field label={e.looks.shared}>
                    <select value={look?.id ?? ""} onChange={(ev) => change({ lookId: ev.target.value || undefined })}>
                      <option value="">{e.looks.quizLook}</option>
                      {draft.looks.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </Field>
                )}
                {hasOwnLook(seg.theme) && (
                  <button onClick={() => { const name = prompt(e.looks.newName, seg.name)?.trim(); if (name) shareLook(name); }} title={e.looks.shareHint}>{e.looks.share}</button>
                )}
              </div>
            )}
            <ThemeFields
              theme={seg.theme ?? {}}
              base={segmentTheme(draft, { theme: null, lookId: seg.lookId })}
              media={media}
              onUpload={upload}
              onChange={(th) => change({ theme: Object.keys(th).length ? th : null })}
            />
          </Section>
        </details>
        <MascotOverrideFields
          value={seg.theme?.mascot}
          base={draft.theme.mascot}
          moments={SEGMENT_MASCOT_MOMENTS.filter((k) => k !== "elimination" || royale)}
          media={media}
          onUpload={upload}
          onChange={(m) => change({ theme: withMascot(seg.theme, m) })}
          onPlay={startPlay}
        />

        <Section title={e.remove}>
          <div className="row">
            <button onClick={() => ops.ungroup(k)} title={e.ungroupHint}>{e.ungroup}</button>
            <button
              className="danger"
              onClick={() => { if (confirm(e.deleteSegmentConfirm(seg.name, seg.count))) ops.removeAll(k); }}
            >
              {e.deleteWithQuestions}
            </button>
          </div>
          <p className="muted hint">{e.ungroupKeeps}</p>
        </Section>
      </Inspector>
    </div>
  );
}

// ======================= lobby & final =======================

function ScreensTab({ draft, media, upload, update }: {
  draft: QuizInput; media: MediaInfo[]; upload: Upload; update: (p: Partial<QuizInput>) => void;
}) {
  const e = useT().editor;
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
  const [play, startPlay, stopPlay] = useMascotPlay();
  useEffect(stopPlay, [screen]);
  // The same settings as in the Mascot tab, for this screen.
  const mascot: Mascot = theme.mascot ?? { ...DEFAULT_MASCOT, on: false };
  const setMascot = (patch: MascotOverride) => update({ theme: { ...theme, mascot: { ...mascot, ...patch } } });
  const mascotSection = (
    <Section title={e.mascot.title}>
      <label className="check">
        <input type="checkbox" checked={mascot.on} onChange={(ev) => setMascot({ on: ev.target.checked })} />
        <span>{e.mascot.enable}</span>
      </label>
      <p className="muted hint">{e.mascot.sameAsTab}</p>
      {mascot.on && (screen === "final" ? (
        <FinaleFields mascot={mascot} royale={draft.mode === "battle_royale"} media={media} onUpload={upload} onChange={setMascot} onPlay={startPlay} />
      ) : (
        <ScriptsEditor scripts={mascot.moments.lobby ?? []} mascot={mascot} media={media} onUpload={upload} onChange={(lobby) => setMascot({ moments: { ...mascot.moments, lobby } })} onPlay={startPlay} />
      ))}
    </Section>
  );
  const { joinUrl, qrUrl } = sampleJoin();
  const state = sampleHostState(draft, screen);
  const pictureUrl = media.find((m) => m.id === lobby.mediaId)?.url;

  const greeting = (
    <div className="lobby-greeting editable">
      <MediaMenu
        className={`greeting-pic ${pictureUrl ? "" : "empty"}`}
        label={pictureUrl ? e.changeGreetingPic : e.addGreetingPic}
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
        placeholder={e.greetingPlaceholder}
        aria-label={e.lobbyGreeting}
        dir="auto"
        onChange={(ev) => setLobby({ message: ev.target.value })}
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
              <div className="segmented" data-reveal="" role="group" aria-label={e.screen}>
                <button aria-pressed={screen === "lobby"} className={screen === "lobby" ? "active" : ""} onClick={() => setScreen("lobby")}>{e.lobby}</button>
                <button aria-pressed={screen === "final"} className={screen === "final" ? "active" : ""} onClick={() => setScreen("final")}>{e.finalResults}</button>
              </div>
              {screen === "final" && view === "projector" && c && <button onClick={() => setBurst((b) => b + 1)}>{e.replayCelebration}</button>}
            </>
          }
        />
        {view === "projector" ? (
          <StageFrame theme={theme} quizTitle={draft.title} royale={draft.mode === "battle_royale"} play={play}>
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
              total: draft.questions.length, optionColors: theme.optionColors, optionTextColors: theme.optionTextColors, optionCount: 0,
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
        {view === "projector" && screen === "lobby" && <p className="muted stage-hint">{e.lobbyHint}</p>}
      </main>

      <Inspector label={e.screensSettings}>
        {screen === "lobby" ? (
          <>
            <div className="inspector-head"><h2>{e.lobby}</h2></div>
            <Section>
              <Field label={e.greeting}>
                <input type="text" maxLength={L.messageLength} placeholder={e.greetingExample} value={lobby.message} dir="auto" onChange={(ev) => setLobby({ message: ev.target.value })} />
              </Field>
              <p className="muted hint">{e.greetingHint}</p>
              <MediaPicker floatLabel={e.picture} value={lobby.mediaId} media={media} kinds={["image"]} accept={ACCEPT.image} emptyLabel={e.noPicture} onChange={(mediaId) => setLobby({ mediaId })} onUpload={upload} />
            </Section>
            <Section>
              <MusicSlots screens={["lobby"]} label={() => e.lobbyMusic} value={draft.music} media={media} emptyLabel={() => e.defaultTrack} onChange={(music) => update({ music })} />
            </Section>
            {mascotSection}
          </>
        ) : (
          <>
            <div className="inspector-head"><h2>{e.finalResults}</h2></div>
            <Section title={e.celebration} hint={e.celebrationHint}>
              <label className="check">
                <input type="checkbox" checked={!!c} onChange={(ev) => update({ theme: { ...theme, celebration: ev.target.checked ? { ...DEFAULT_CELEBRATION } : null } })} />
                <span>{e.celebrate}</span>
              </label>
              {c && (
                <>
                  <PicturePicks ids={c.mediaIds} media={media} onUpload={upload} onChange={(mediaIds) => setC({ mediaIds })} />
                  <Slider label={e.howMany} value={c.count} min={L.count.min} max={L.count.max} unit="" onChange={(count) => setC({ count })} />
                  <Slider label={e.size} value={c.size} min={L.size.min} max={L.size.max} unit=" px" onChange={(size) => setC({ size })} />
                  <Slider label={e.speed} value={c.speed} min={L.speed.min} max={L.speed.max} unit={e.pxPerSec} onChange={(speed) => setC({ speed })} />
                  <Slider label={e.releasedOver} value={c.durationSec} min={L.durationSec.min} max={L.durationSec.max} unit={e.secUnit} onChange={(durationSec) => setC({ durationSec })} />
                  <Slider label={e.tumbling} value={c.tumble ?? 0} min={0} max={100} unit="%" onChange={(tumble) => setC({ tumble })} />
                </>
              )}
            </Section>
            <Section>
              <MusicSlots screens={["final"]} label={() => e.finalMusic} value={draft.music} media={media} emptyLabel={() => e.defaultTrack} onChange={(music) => update({ music })} />
            </Section>
            {mascotSection}
          </>
        )}
      </Inspector>
    </div>
  );
}

// ======================= theme =======================

function ThemeTab({ draft, sel, media, upload, setTheme, update, openQuestion }: {
  draft: QuizInput; sel: number; media: MediaInfo[]; upload: Upload; setTheme: (t: Theme) => void;
  update: (patch: Partial<QuizInput>) => void; openQuestion: (index: number) => void;
}) {
  const t = useT();
  const e = t.editor;
  const [reveal, setReveal] = useState(false);
  const [undo, setUndo] = useState<{ theme: Theme; name: string } | null>(null);
  const [peek, setPeek] = useState(false);
  const narrow = useNarrow();
  const q = draft.questions[sel];
  /** The shared segment look being edited: the stage shows it instead of the quiz's look. */
  const [lookId, setLookId] = useState<string | null>(null);
  const look = draft.looks?.find((l) => l.id === lookId) ?? null;
  const theme = mergeTheme(draft.theme, look?.theme);
  const urlOf = (mediaId: string | null) => media.find((m) => m.id === mediaId)?.url ?? null;
  const text = q?.text || e.sampleQuestion;
  const options = q
    ? q.options.map((o, i) => ({ ...o, text: o.text || (o.mediaId ? "" : e.sampleAnswer(OPTION_LETTERS[i])), mediaUrl: urlOf(o.mediaId) }))
    : [0, 1, 2, 3].map((i) => ({ text: e.sampleAnswer(OPTION_LETTERS[i]), isCorrect: i === 0, mediaUrl: null }));

  return (
    <div className="editor-body no-rail">
      <main className="editor-center">
        <div className="stage-toolbar">
          <div className="segmented" data-reveal="" role="group" aria-label={e.show}>
            <button aria-pressed={!reveal} className={!reveal ? "active" : ""} onClick={() => setReveal(false)}>{e.question}</button>
            <button aria-pressed={reveal} className={reveal ? "active" : ""} onClick={() => setReveal(true)}>{e.answerReveal}</button>
          </div>
          {narrow && <button onClick={() => setPeek(true)}><span aria-hidden="true">🔍 </span>{e.projectorView}</button>}
          <span className="muted">{look ? e.looks.showing(look.name) : e.quizLook(q?.theme ? sel + 1 : null)}</span>
        </div>
        {[false, true].map((exact) => {
          if (exact && !peek) return null;
          const stage = (
            <StageFrame key={String(exact)} theme={theme} quizTitle={draft.title} progress={{ index: sel, total: draft.questions.length }} corner onSet exact={exact}>
              <FitScreen phase={reveal ? "reveal" : "question"}>
              <QuestionStage
                text={text}
                options={options}
                secondsLeft={reveal ? null : 20}
                totalSeconds={30}
                reveal={reveal ? { counts: options.map((_, i) => [7, 2, 1, 0, 3, 1][i]) } : null}
                sideInfo={reveal ? null : <div className="side-pill"><strong>3 / 8</strong> {t.host.answered}</div>}
                wrongMarks={theme.wrongMarks}
              />
              </FitScreen>
            </StageFrame>
          );
          return exact ? <ProjectorPeek key="peek" onClose={() => setPeek(false)}>{stage}</ProjectorPeek> : stage;
        })}
      </main>

      <Inspector label={e.tabs.theme} buttonLabel={e.themeSettings}>
        <div className="inspector-head"><h2>{e.tabs.theme}</h2></div>
        <ContrastWarnings theme={theme} />
        {look ? (
          <Section title={e.looks.title}>
            <SegmentLooks draft={draft} open={look} onOpen={setLookId} media={media} upload={upload} update={update} />
          </Section>
        ) : (<>
        <Section title={e.presetTitle} hint={e.presetHint}>
          <div className="preset-grid">
            {THEME_PRESETS.map((p) => (
              <button
                key={p.name}
                className="preset"
                onClick={() => {
                  setUndo({ theme, name: e.presets[p.name] });
                  setTheme(applyPreset(theme, p));
                }}
              >
                <PresetSwatch theme={p.theme} />
                <span>{e.presets[p.name]}</span>
              </button>
            ))}
          </div>
          {undo && (
            <div className="row undo-row" role="status">
              <span className="muted">{e.applied(undo.name)}</span>
              <button onClick={() => { setTheme(undo.theme); setUndo(null); }}>{e.undo}</button>
            </div>
          )}
        </Section>
        <Section title={e.myPresets.title}>
          <MyPresets theme={theme} media={media} upload={upload} onApply={(next, name) => { setUndo({ theme, name }); setTheme(next); }} />
        </Section>
        <Section title={e.looks.title} hint={e.looks.hint}>
          <SegmentLooks draft={draft} open={null} onOpen={setLookId} media={media} upload={upload} update={update} />
        </Section>
        <Section title={e.fit.title}>
          <QuizFit draft={draft} media={media} onOpen={openQuestion} />
        </Section>
        <Section title={e.customize}>
          <ThemeFields theme={theme} media={media} onUpload={upload} onChange={(th) => setTheme(th as Theme)} />
          <div><button onClick={() => { setUndo({ theme, name: e.defaultName }); setTheme({ ...NEW_QUIZ_THEME, lobby: theme.lobby ?? null, celebration: theme.celebration ?? null, mascot: theme.mascot ?? null }); }}>{e.resetTheme}</button></div>
        </Section>
        </>)}
      </Inspector>
    </div>
  );
}

// ======================= settings =======================

/** Where a public quiz stands with the admin's review. */
function ReviewNotice({ review, dirty }: { review: QuizReview | null; dirty: boolean }) {
  const e = useT().editor;
  const status = review?.status ?? "pending";
  return (
    <p className={`review-notice ${status}`} role="status">
      {status === "approved" && (dirty ? e.reviewApprovedDirty : e.reviewApproved)}
      {status === "pending" && (dirty ? e.reviewPendingDirty : e.reviewPending)}
      {status === "rejected" && (
        <>
          {e.reviewRejected}{review?.note ? <>: <em dir="auto">{review.note}</em></> : "."} {e.reviewRejectedAfter}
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
  const t = useT();
  const e = t.editor;
  const canPublish = !local && role !== "editor";
  return (
    <div className="editor-settings">
      <div className="settings-layout">
      <SectionMenu
        label={e.sectionsNav}
        items={[
          ["set-details", e.details],
          ["set-rules", e.gameRules],
          ["set-music", e.musicPerScreen],
          ["set-media", e.fields.library],
          ...(local || role !== "editor" || props.sharing ? [["set-sharing", local ? t.hostSelect.device : e.sharing] as [string, string]] : []),
          ...(role !== "editor" ? [["set-delete", e.deleteQuiz] as [string, string]] : []),
        ]}
      />
      <div className="settings-cards">
      <div className="card row spread show-narrow">
        <span className="muted">{props.dirty ? e.saveBeforeHosting : e.openRoom}</span>
        <button className="primary" onClick={props.onHost} disabled={props.dirty}>{e.hostThis}</button>
      </div>
      <div className="card stack" id="set-details">
        <h2>{e.details}</h2>
        <Field label={e.title}>
          <input value={draft.title} maxLength={200} dir="auto" onChange={(ev) => update({ title: ev.target.value })} />
        </Field>
        <Field label={e.description}>
          <textarea rows={2} value={draft.description} maxLength={2000} dir="auto" onChange={(ev) => update({ description: ev.target.value })} />
        </Field>
        <label className="check">
          <input type="checkbox" checked={draft.isPublic} disabled={!canPublish} onChange={(ev) => update({ isPublic: ev.target.checked })} />
          <span>
            <strong>{e.public}</strong>{" "}
            <span className="muted">— {local ? e.publicLocal : role === "editor" ? e.publicEditor : e.publicOwner}</span>
          </span>
        </label>
        {draft.isPublic && !local && <ReviewNotice review={props.review} dirty={props.dirty} />}
      </div>

      <div className="card stack" id="set-rules">
        <h2>{e.gameRules}</h2>
        <Field label={e.gameMode} className="narrow-field">
          <select value={draft.mode} onChange={(ev) => update({ mode: ev.target.value as QuizInput["mode"] })}>
            <option value="classic">{e.modeClassic}</option>
            <option value="battle_royale">{e.modeRoyale}</option>
          </select>
        </Field>
        {draft.mode === "battle_royale" && <RoyaleSettings draft={draft} update={update} />}
        <label className="check">
          <input type="checkbox" checked={draft.shuffleQuestions} onChange={(ev) => update({ shuffleQuestions: ev.target.checked })} />
          <span>
            <strong>{e.shuffleQuestions}</strong>{" "}
            <span className="muted">
              — {e.newOrder}
              {draft.segments.length > 0 ? ` ${e.shuffleWithinSegments}` : ""}
            </span>
          </span>
        </label>
        <label className="check">
          <input type="checkbox" checked={draft.shuffleSegments} disabled={draft.segments.length < 2} onChange={(ev) => update({ shuffleSegments: ev.target.checked })} />
          <span>
            <strong>{e.shuffleSegments}</strong>{" "}
            <span className="muted">— {draft.segments.length < 2 ? e.shuffleSegmentsNeed : e.shuffleSegmentsOn}</span>
          </span>
        </label>
        <Field label={e.defaultTransition} className="narrow-field">
          <select value={draft.transition} onChange={(ev) => update({ transition: ev.target.value as Transition })}>
            {TRANSITIONS.map((x) => <option key={x} value={x}>{e.transitions[x]}</option>)}
          </select>
        </Field>
      </div>

      <div className="card stack" id="set-music">
        <h2>{e.musicPerScreen}</h2>
        <p className="muted flush">{e.musicPerScreenHint}</p>
        <MusicSlots
          screens={["default", "lobby", ...(draft.segments.length ? ["intro" as const] : []), "question", "reveal", "leaderboard", ...(draft.mode === "battle_royale" ? ["elimination" as const] : []), "final"]}
          value={draft.music}
          media={media}
          emptyLabel={(k) => (k === "default" ? e.noMusic : e.defaultTrack)}
          onChange={(music) => update({ music })}
        />
      </div>

      {props.removals.length > 0 && (
        <div className="card stack removal-notice" role="note">
          <h2>{e.removedTitle}</h2>
          <ul>
            {props.removals.map((r, i) => (
              <li key={i}>
                <bdi><strong>{r.originalName}</strong></bdi> ({new Date(r.createdAt).toLocaleDateString(langNow())}): <bdi>{r.reason}</bdi>
              </li>
            ))}
          </ul>
          <p className="muted flush">{e.removedSee} <Link to="/copyright">{t.rights.copyrightPolicy}</Link> {e.removedMistake}</p>
        </div>
      )}
      <div id="set-media">
        <MediaManager media={media} onMedia={props.onMedia} upload={props.backend.upload} deleteMedia={props.backend.deleteMedia} />
      </div>

      <div id="set-sharing" className="stack">
        {local && <DeviceOnlyCard quizId={props.quizId} dirty={props.dirty} />}
        {role === "owner" && !local && (
          <div className="card row spread">
            <span><strong>{t.account.reports}</strong> <span className="muted">— {e.reportsHint(REPORT_RETENTION_DAYS)}</span></span>
            <Link className="btn" to={`/reports?quiz=${props.quizId}`}>{e.openReports}</Link>
          </div>
        )}
        {role === "owner" && !local && props.sharing && <SharingCard quizId={props.quizId} sharing={props.sharing} onSharing={props.onSharing} />}
        {role === "legacy" && props.sharing && <LegacyCard quizId={props.quizId} editKey={props.editKey} sharing={props.sharing} dirty={props.dirty} />}
        {role === "editor" && (
          <div className="card stack">
            <h2>{e.sharedWithYou}</h2>
            <p className="muted flush">{e.sharedWithYouHint}</p>
          </div>
        )}
      </div>

      {role !== "editor" && (
        <div className="card row spread" id="set-delete">
          <span className="muted">{local ? e.deleteAllLocal : e.deleteAll}</span>
          <button className="danger" onClick={props.onDelete}>{e.deleteQuiz}</button>
        </div>
      )}
      </div>
      </div>
    </div>
  );
}

/** Jumps to a settings card: a list beside them, chips above them on narrow screens. */
function SectionMenu({ label, items }: { label: string; items: [string, string][] }) {
  return (
    <nav className="settings-menu" aria-label={label} data-reveal="">
      {items.map(([id, name]) => (
        <button
          key={id}
          onClick={() => {
            const card = document.getElementById(id);
            card?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
            card?.setAttribute("tabindex", "-1");
            card?.focus({ preventScroll: true });
          }}
        >
          {name}
        </button>
      ))}
    </nav>
  );
}

/** The owner's shared links: each off until turned on, and can be replaced by a new one. */
function SharingCard({ quizId, sharing, onSharing }: { quizId: string; sharing: QuizSharing; onSharing: (s: QuizSharing) => void }) {
  const e = useT().editor;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = async (patch: Parameters<typeof api.setSharing>[1], ask?: string) => {
    if (ask && !confirm(ask)) return;
    setBusy(true);
    setError("");
    try {
      onSharing(await api.setSharing(quizId, patch));
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card stack">
      <h2>{e.sharing}</h2>
      <p className="muted flush">{e.sharingHint}</p>
      <label className="check">
        <input type="checkbox" checked={sharing.editLinkOn} disabled={busy} onChange={(ev) => change({ editLinkOn: ev.target.checked })} />
        <span>
          <strong>{e.editLink}</strong> <span className="muted">— {e.editLinkHint}</span>
        </span>
      </label>
      {sharing.editLinkOn && (
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div style={{ flex: 1 }}><CopyLink label={e.editLink} value={editLink(quizId, sharing.editKey)} /></div>
          <button disabled={busy} onClick={() => change({ resetEditKey: true }, e.newEditLinkConfirm)}>{e.newLink}</button>
        </div>
      )}
      <label className="check">
        <input type="checkbox" checked={sharing.hostLinkOn} disabled={busy} onChange={(ev) => change({ hostLinkOn: ev.target.checked })} />
        <span>
          <strong>{e.hostLink}</strong> <span className="muted">— {e.hostLinkHint}</span>
        </span>
      </label>
      {sharing.hostLinkOn && (
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div style={{ flex: 1 }}><CopyLink label={e.hostLink} value={hostLink(quizId, sharing.hostKey)} /></div>
          <button disabled={busy} onClick={() => change({ resetHostKey: true }, e.newHostLinkConfirm)}>{e.newLink}</button>
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}

/** A quiz kept only in this browser: say so, and offer to move it into the account. */
function DeviceOnlyCard({ quizId, dirty }: { quizId: string; dirty: boolean }) {
  const t = useT();
  const e = t.editor;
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
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="card stack">
      <h2>{t.hostSelect.device}</h2>
      <p className="muted flush">{e.deviceOnlyHint}</p>
      {!me ? null : !user ? (
        <div className="row spread">
          <span className="muted">{e.deviceSignIn}</span>
          <a className="btn" href={signInUrl()}>{t.create.signInGithub}</a>
          <SignInTerms />
        </div>
      ) : atCap ? (
        <p className="muted flush">{e.deviceAtCap(user.quizLimit ?? 0)}</p>
      ) : (
        <div className="row spread">
          <span className="muted">{dirty ? e.saveFirstLong : e.moveHint}</span>
          <button className="primary" disabled={dirty || !!busy} onClick={move}>{busy || t.create.saveToAccount}</button>
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}

/** A quiz made before accounts, opened with its edit link: its old links still work until someone claims it. */
function LegacyCard({ quizId, editKey, sharing, dirty }: { quizId: string; editKey: string; sharing: QuizSharing; dirty: boolean }) {
  const t = useT();
  const e = t.editor;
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
    } catch (err: any) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <div className="card stack">
      <h2>{e.links}</h2>
      <p className="muted flush">{e.legacyHint}</p>
      <CopyLink label={e.editLink} value={editLink(quizId, editKey)} />
      <CopyLink label={e.hostLink} value={hostLink(quizId, sharing.hostKey)} />
      {me && (
        user ? (
          <div className="row spread">
            <span className="muted">{dirty ? e.saveFirstLong : e.keepInAccount}</span>
            <button className="primary" disabled={busy || dirty} onClick={claim}>{t.create.addToAccount}</button>
          </div>
        ) : (
          <div className="row spread">
            <span className="muted">{e.signInToKeep}</span>
            <a className="btn" href={signInUrl(`/edit/${quizId}#key=${encodeURIComponent(editKey)}`)}>{t.create.signInGithub}</a>
            <SignInTerms />
          </div>
        )
      )}
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}

/** Battle Royale: where eliminations come from (segments, or automatic ones spread over the game). */
function RoyaleSettings({ draft, update }: { draft: QuizInput; update: (p: Partial<QuizInput>) => void }) {
  const t = useT();
  const e = t.editor;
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
        {e.fromSegments(fromSegments.map((sg) => e.afterSegment(sg.name, ruleText(t, sg.eliminationAfter!))).join(", "))} {e.endsEarly}
      </p>
    );
  }
  return (
    <div className="stack royale-auto">
      <p className="muted flush">
        {e.royaleIntro}
      </p>
      <label className="check">
        <input
          type="checkbox"
          checked={!!auto}
          onChange={(ev) => update({ royaleAuto: ev.target.checked ? { count: 2, mode: "rules", rules: [{ type: "percent", value: 25 }, { type: "percent", value: 25 }], finalists: 5 } : null })}
        />
        <span><strong>{e.autoElims}</strong></span>
      </label>
      {auto && (
        <>
          <Field label={e.elimCount} className="narrow-field">
            <input
              type="number"
              min={ROYALE_AUTO_LIMITS.count.min}
              max={ROYALE_AUTO_LIMITS.count.max}
              value={auto.count}
              onChange={(ev) => setAuto({ count: Math.max(ROYALE_AUTO_LIMITS.count.min, Math.min(ROYALE_AUTO_LIMITS.count.max, Math.round(Number(ev.target.value)) || 1)) })}
            />
          </Field>
          <p className="muted flush">
            {points.length === 0 ? e.addMoreQuestions : e.elimPoints(draft.questions.length, points.map((p) => p + 1))}
            {points.length > 0 && points.length < auto.count && ` ${e.onlyFit(points.length)}`}
          </p>
          <label className="check">
            <input type="radio" name="royale-mode" checked={auto.mode === "rules"} onChange={() => setAuto({ mode: "rules" })} />
            <span><strong>{e.ruleEach}</strong></span>
          </label>
          <label className="check">
            <input type="radio" name="royale-mode" checked={auto.mode === "finalists"} onChange={() => setAuto({ mode: "finalists" })} />
            <span><strong>{e.aimFinalists}</strong> <span className="muted">— {e.aimFinalistsHint}</span></span>
          </label>
          {auto.mode === "rules" ? (
            auto.rules.slice(0, auto.count).map((r, i) => (
              <EliminationField
                key={i}
                label={e.elimN(i + 1)}
                noneLabel={null}
                rule={r}
                onChange={(rule) => rule && setAuto({ rules: auto.rules.map((x, n) => (n === i ? rule : x)) })}
              />
            ))
          ) : (
            <Field label={e.finalists} className="narrow-field">
              <input
                type="number"
                min={ROYALE_AUTO_LIMITS.finalists.min}
                max={ROYALE_AUTO_LIMITS.finalists.max}
                value={auto.finalists}
                onChange={(ev) => setAuto({ finalists: Math.max(1, Math.min(ROYALE_AUTO_LIMITS.finalists.max, Math.round(Number(ev.target.value)) || 1)) })}
              />
            </Field>
          )}
        </>
      )}
      <p className="muted flush">{e.endsEarly}</p>
    </div>
  );
}
