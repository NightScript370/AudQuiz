import { useState } from "react";
import Field from "../components/Field";
import QuestionStage from "../components/QuestionStage";
import { Final, Leaderboard, Lobby, SegmentIntro } from "../pages/HostGame";
import { Inspector, ProjectorPeek, StageFrame, sampleHostState, sampleJoin, useNarrow } from "./preview";
import { FinaleFields, MascotCharacter, ScriptsEditor, useMascotPlay } from "./MascotFields";
import { OPTION_LETTERS } from "../lib";
import { useT } from "../i18n";
import { DEFAULT_MASCOT, MASCOT_MOMENTS, type Mascot, type MascotMoment, type MediaInfo, type QuizInput, type Theme } from "../../../shared/types";

/** The quiz-wide mascot: its character, and what it does at each moment, tried out on the stage. */
export function MascotTab({ draft, sel, media, upload, setTheme }: {
  draft: QuizInput; sel: number; media: MediaInfo[]; upload: (file: File) => Promise<MediaInfo>; setTheme: (t: Theme) => void;
}) {
  const t = useT();
  const e = t.editor;
  const m = e.mascot;
  const [moment, setMoment] = useState<MascotMoment>("right");
  const [play, startPlay, stopPlay] = useMascotPlay();
  const [peek, setPeek] = useState(false);
  const narrow = useNarrow();
  const { theme } = draft;
  const mascot: Mascot = theme.mascot ?? { ...DEFAULT_MASCOT, on: false };
  const set = (patch: Partial<Mascot>) => setTheme({ ...theme, mascot: { ...mascot, ...patch } });
  const urlOf = (id: string | null | undefined) => media.find((x) => x.id === id)?.url ?? null;
  const onQuestion = ["question", "right", "wrong", "noAnswer"].includes(moment);
  const scripts = mascot.moments[moment] ?? [];

  const screen = () => {
    switch (moment) {
      case "lobby": return <Lobby state={sampleHostState(draft, "lobby")} {...sampleJoin()} />;
      case "final": return <Final state={sampleHostState(draft, "final")} />;
      case "leaderboard": return <Leaderboard state={sampleHostState(draft, "final")} />;
      case "teams": return <h1 className="stage-title"><span aria-hidden="true">👥 </span>{t.host.theTeams}</h1>;
      case "elimination": return <h1 className="stage-title"><span aria-hidden="true">⚔ </span>{t.host.elimination}</h1>;
      case "intro": {
        const seg = draft.segments[0];
        return (
          <SegmentIntro
            segment={{
              name: seg?.name || e.segmentName, description: seg?.description ?? "", mediaUrl: urlOf(seg?.mediaId),
              count: seg?.count ?? 5, pointsMultiplier: seg?.pointsMultiplier ?? 1, speedBonus: seg?.speedBonus ?? true,
            }}
          />
        );
      }
      default: {
        const q = draft.questions[sel];
        const reveal = moment !== "question";
        const options = q.options.map((o, i) => ({ ...o, text: o.text || (o.mediaId ? "" : e.sampleAnswer(OPTION_LETTERS[i])), mediaUrl: urlOf(o.mediaId) }));
        const counts = options.map((o) => (moment === "noAnswer" ? 0 : o.isCorrect === (moment === "right") ? 4 : 1));
        return <QuestionStage text={q.text || e.sampleQuestion} options={options} secondsLeft={reveal ? null : 20} totalSeconds={30} reveal={reveal ? { counts } : null} wrongMarks={theme.wrongMarks} />;
      }
    }
  };
  const stage = (exact: boolean) => (
    <StageFrame
      theme={theme}
      quizTitle={draft.title}
      progress={onQuestion ? { index: sel, total: draft.questions.length } : undefined}
      corner={moment !== "lobby" && moment !== "final"}
      onSet={onQuestion}
      exact={exact}
      play={play}
    >
      {screen()}
    </StageFrame>
  );

  return (
    <div className="editor-body no-rail">
      <main className="editor-center">
        {narrow && (
          <div className="stage-toolbar">
            <button onClick={() => setPeek(true)}><span aria-hidden="true">🔍 </span>{e.projectorView}</button>
          </div>
        )}
        {stage(false)}
        {peek && <ProjectorPeek onClose={() => setPeek(false)}>{stage(true)}</ProjectorPeek>}
        <p className="muted stage-hint">{m.stageHint}</p>
      </main>

      <Inspector label={m.settings} buttonLabel={`⚙ ${m.title}`}>
        <div className="inspector-head"><h2>{m.title}</h2></div>
        <section className="panel-section">
          <label className="check">
            <input type="checkbox" checked={mascot.on} onChange={(ev) => set({ on: ev.target.checked })} />
            <span><strong>{m.enable}</strong> <span className="muted">— {m.enableHint}</span></span>
          </label>
        </section>
        {mascot.on && (
          <>
            <section className="panel-section">
              <h3>{m.character}</h3>
              <MascotCharacter value={mascot} media={media} onUpload={upload} onChange={set} onPlay={startPlay} />
            </section>
            <section className="panel-section">
              <h3>{m.whatItSays}</h3>
              <Field label={m.moment}>
                <select value={moment} onChange={(ev) => { setMoment(ev.target.value as MascotMoment); stopPlay(); }}>
                  {MASCOT_MOMENTS.map((k) => <option key={k} value={k}>{m.moments[k]}{mascot.moments[k]?.length ? " 💬" : ""}</option>)}
                </select>
              </Field>
              {moment === "final" ? (
                <FinaleFields mascot={mascot} royale={draft.mode === "battle_royale"} media={media} onUpload={upload} onChange={set} onPlay={startPlay} />
              ) : <ScriptsEditor
                key={moment}
                scripts={scripts}
                mascot={mascot}
                media={media}
                onUpload={upload}
                onChange={(next) => set({ moments: { ...mascot.moments, [moment]: next } })}
                onPlay={startPlay}
              />}
              {moment !== "final" && !scripts.length && <p className="muted hint">{moment === "noAnswer" ? m.noAnswerFallback : m.silent}</p>}
            </section>
          </>
        )}
      </Inspector>
    </div>
  );
}
