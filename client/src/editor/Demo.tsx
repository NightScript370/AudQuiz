import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HostStage } from "../pages/HostGame";
import { useFocusTrap } from "../components/Modal";
import { emit, getSocket } from "../lib";
import { tNow, useT } from "../i18n";
import { segmentOf } from "./segments";
import { useButtonMenu } from "./MediaMenu";
import { DEMO_CPUS, DEMO_CROWDS, type DemoCrowd, type HostState, type MediaInfo, type QuizInput } from "../../../shared/types";

/** Question `index` alone in a quiz of its own, keeping the quiz's and its segment's look, music and scoring. */
function demoQuiz(draft: QuizInput, index: number): QuizInput {
  const e = tNow().editor;
  const seg = draft.segments[segmentOf(draft.segments, index)];
  return {
    ...draft,
    title: draft.title.trim() || e.untitled,
    description: "",
    isPublic: false,
    mode: "classic", // solo play has no eliminations
    royaleAuto: null,
    questions: [draft.questions[index]],
    segments: seg ? [{ ...seg, name: seg.name.trim() || e.segment, start: 0, count: 1, showIntro: false, eliminationAfter: null }] : [],
  };
}

/** "Try this question", and beside it a menu that starts it with CPU players who answer in a chosen way. */
export function DemoButton({ problem, onStart }: {
  /** Why the question can't be played yet, or "". */
  problem: string;
  onStart: (crowd: DemoCrowd | null) => void;
}) {
  const e = useT().editor;
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const pos = useButtonMenu(button, menu, open, setOpen);
  return (
    <div className="split-button">
      <button onClick={() => onStart(null)} disabled={!!problem} title={problem || e.tryQuestionHint}><span aria-hidden="true">🎮 </span>{e.tryQuestion}</button>
      <button ref={button} onClick={() => setOpen(!open)} disabled={!!problem} aria-expanded={open} aria-label={e.demo.withCpus(DEMO_CPUS)} title={problem || e.demo.withCpus(DEMO_CPUS)}>
        <span aria-hidden="true">▾</span>
      </button>
      {open && createPortal(
        <div ref={menu} className="media-menu demo-menu" data-reveal="" role="group" aria-label={e.demo.withCpus(DEMO_CPUS)} style={pos ?? { visibility: "hidden" }}>
          <p className="muted hint"><span aria-hidden="true">🤖 </span>{e.demo.withCpus(DEMO_CPUS)}</p>
          {DEMO_CROWDS.map((c) => (
            <button
              key={c}
              onClick={() => {
                setOpen(false);
                button.current?.focus(); // where the focus returns after the demo
                onStart(c);
              }}
            >
              {e.demo.crowds[c]}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/**
 * "Try this question": the question as it stands in the editor (saved or not), played solo over the
 * editor. It stops at the answer: play it again (answers shuffled anew) or go back.
 */
export function QuestionDemo({ draft, index, media, crowd, onClose }: { draft: QuizInput; index: number; media: MediaInfo[]; crowd: DemoCrowd | null; onClose: () => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<HostState | null>(null);
  const [error, setError] = useState("");
  const session = useRef<{ code: string; hostToken: string } | null>(null);
  const run = useRef(0);
  const latest = useRef({ draft, index, media, crowd });
  latest.current = { draft, index, media, crowd };
  useFocusTrap(box, onClose);

  const start = useCallback(async () => {
    const n = ++run.current;
    const { draft, index, media, crowd } = latest.current;
    setError("");
    const ack = await emit<{ code: string; hostToken: string }>("host:demo", {
      quiz: demoQuiz(draft, index),
      media: media.map((m) => ({ id: m.id, mimeType: m.mimeType })),
      crowd,
    });
    if (n !== run.current) return;
    if (ack.ok) session.current = ack.data ?? null;
    else {
      session.current = null;
      setState(null);
      setError(ack.error ?? t.host.couldNotOpen);
    }
  }, []);

  useEffect(() => {
    const socket = getSocket();
    const onState = (s: HostState) => { if (s.demo) setState(s); };
    // After a network drop: back into the demo, or a new one if it is gone (e.g. the server restarted).
    const onConnect = async () => {
      if (!session.current) return;
      const ack = await emit("host:resume", session.current);
      if (!ack.ok && session.current) start();
    };
    socket.on("host:state", onState);
    socket.on("connect", onConnect);
    start();
    return () => {
      run.current++;
      session.current = null;
      socket.off("host:state", onState);
      socket.off("connect", onConnect);
      emit("host:demoEnd");
    };
  }, [start]);

  // Each run is a new screen: keep the focus (and the keyboard) in the demo.
  useEffect(() => { box.current?.focus(); }, [state?.code]);

  const seg = draft.segments[segmentOf(draft.segments, index)];
  return createPortal(
    <div ref={box} className="question-demo" role="dialog" aria-modal="true" aria-label={t.editor.tryQuestion} tabIndex={-1}>
      {state ? (
        <HostStage
          key={state.code}
          state={state}
          onNext={() => emit("host:next")}
          onEnd={onClose}
          onTeamsWindow={() => {}}
          demo={{ crowd, index, total: draft.questions.length, segment: seg ? { position: index - seg.start + 1, count: seg.count } : null, onReplay: start }}
        />
      ) : (
        <div className="card stack question-demo-wait">
          {error ? <p className="error" role="alert">{error}</p> : <p className="muted">{t.common.loading}</p>}
          <div className="row">
            <button onClick={onClose}>{t.host.backToEditor}</button>
            {error && <button className="primary" onClick={start}>{t.host.playAgain}</button>}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
