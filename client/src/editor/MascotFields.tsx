import { useState, type ReactNode } from "react";
import Field from "../components/Field";
import { ACCEPT, MediaPicker, Slider } from "./fields";
import { MediaMenu } from "./MediaMenu";
import { SAMPLE_WINNERS, type MascotPlay } from "./preview";
import { fillWinner } from "../components/Mascot";
import { useModelAnimations, type ModelAnimation } from "./glb";
import { useT } from "../i18n";
import { OPTION_LETTERS } from "../lib";
import {
  DEFAULT_MASCOT,
  MASCOT_ADVANCE,
  MASCOT_LIMITS,
  MASCOT_MOVES,
  MASCOT_SIDES,
  mascotStepActs,
  mascotStepSeconds,
  mergeMascot,
  type Mascot,
  type MascotAdvance,
  type MascotFinale,
  type MascotMoment,
  type MascotMove,
  type MascotOverride,
  type MascotScript,
  type MascotSide,
  type MascotStep,
  type MediaInfo,
  type OptionInput,
} from "../../../shared/types";

type Upload = (file: File) => Promise<MediaInfo>;
const EMPTY_STEP: MascotStep = { mediaId: null, text: "", seconds: null };
const L = MASCOT_LIMITS;
/** What a setting is when a mascot doesn't have it. */
const DEFAULTS: { move: MascotMove; squash: number; turn: number } & Partial<Record<keyof Mascot, unknown>> = { move: "hop", squash: 100, turn: 0 };

/** Steps being tried out on the stage, with functions to (re)start and stop them. */
export function useMascotPlay(): [MascotPlay | null, (steps: MascotScript) => void, () => void] {
  const [play, setPlay] = useState<MascotPlay | null>(null);
  return [
    play,
    (steps) => setPlay((p) => ({ n: (p?.n ?? 0) + 1, steps })),
    () => setPlay((p) => p && { n: p.n + 1, steps: [] }),
  ];
}

/** A moment's versions, each a list of picture + textbox steps. */
export function ScriptsEditor({ scripts, mascot, media, onUpload, onChange, onPlay }: {
  scripts: MascotScript[];
  /** The mascot in force here (for its idle picture and how steps move on). */
  mascot: Mascot;
  media: MediaInfo[];
  onUpload: Upload;
  onChange: (scripts: MascotScript[]) => void;
  onPlay: (steps: MascotScript) => void;
}) {
  const m = useT().editor.mascot;
  const urlOf = (id: string | null) => media.find((x) => x.id === id)?.url;
  const idle = urlOf(mascot.idleMediaId);
  const model = urlOf(mascot.modelId ?? null);
  const animations = useModelAnimations(model);
  const acts = (s: MascotStep) => mascotStepActs(mascot, s);
  const setScript = (v: number, script: MascotScript) => onChange(scripts.map((s, i) => (i === v ? script : s)));
  return (
    <div className="stack">
      {scripts.map((script, v) => {
        const setStep = (i: number, patch: Partial<MascotStep>) => setScript(v, script.map((s, k) => (k === i ? { ...s, ...patch } : s)));
        const move = (i: number, dir: -1 | 1) => {
          const next = script.slice();
          [next[i], next[i + dir]] = [next[i + dir], next[i]];
          setScript(v, next);
        };
        return (
          <div key={v} className="mascot-script" role="group" aria-label={m.version(v + 1)}>
            <div className="mascot-script-head">
              <strong>{m.version(v + 1)}</strong>
              <div className="spacer" />
              <button type="button" disabled={!script.some(acts)} onClick={() => onPlay(script.filter(acts))}>{m.play}</button>
              <button type="button" className="danger" aria-label={m.removeVersion(v + 1)} title={m.removeVersion(v + 1)} onClick={() => onChange(scripts.filter((_, i) => i !== v))}>✕</button>
            </div>
            <ol className="mascot-steps">
              {script.map((step, i) => {
                const own = urlOf(step.mediaId);
                return (
                  <li key={i} className="mascot-step">
                    <MediaMenu
                      className="media-slot mascot-step-pic"
                      label={m.stepPicture(i + 1)}
                      value={step.mediaId}
                      media={media}
                      kinds={["image"]}
                      accept={ACCEPT.image}
                      onChange={(mediaId) => setStep(i, { mediaId })}
                      onUpload={onUpload}
                    >
                      {own ? <img src={own} alt="" /> : model ? "🧍" : idle ? <img className="inherited" src={idle} alt="" /> : "🖼"}
                    </MediaMenu>
                    <Field label={m.says}>
                      <textarea rows={2} maxLength={L.textLength} value={step.text} dir="auto" onChange={(e) => setStep(i, { text: e.target.value })} />
                    </Field>
                    {model && !step.mediaId && (
                      <div className="mascot-step-tools">
                        <AnimationSelect label={m.animation} value={step.animation} emptyLabel={m.idleAnimation} animations={animations} onChange={(animation) => setStep(i, animation ? { animation } : { animation: null, once: false })} />
                        {step.animation && (
                          <Field label={m.plays}>
                            <select value={step.once ? "once" : "loop"} onChange={(e) => setStep(i, { once: e.target.value === "once" })}>
                              <option value="loop">{m.loop}</option>
                              <option value="once">{m.once}</option>
                            </select>
                          </Field>
                        )}
                      </div>
                    )}
                    {(step.mediaId || (!model && idle)) && (
                      <div className="mascot-step-tools">
                        <Field label={m.move}>
                          <select value={step.move ?? ""} onChange={(e) => setStep(i, { move: (e.target.value || null) as MascotMove | null })}>
                            <option value="">{m.moveUsual(m.moves[mascot.move ?? DEFAULTS.move])}</option>
                            {MASCOT_MOVES.map((k) => <option key={k} value={k}>{m.moves[k]}</option>)}
                          </select>
                        </Field>
                      </div>
                    )}
                    {i === script.length - 1 && (
                      <label className="check mascot-step-stay">
                        <input type="checkbox" checked={!!step.stay} onChange={(e) => setStep(i, { stay: e.target.checked })} />
                        <span>{m.stay}</span>
                      </label>
                    )}
                    <div className="mascot-step-tools">
                      {mascot.advance === "auto" && (
                        <Field label={step.seconds === null ? m.secondsAuto(mascotStepSeconds(step)) : m.seconds}>
                          <input
                            type="number"
                            min={L.seconds.min}
                            max={L.seconds.max}
                            step={0.5}
                            value={step.seconds ?? ""}
                            onChange={(e) => setStep(i, { seconds: e.target.value === "" ? null : Math.max(L.seconds.min, Math.min(L.seconds.max, Number(e.target.value))) })}
                          />
                        </Field>
                      )}
                      <button type="button" disabled={i === 0} aria-label={m.stepUp(i + 1)} title={m.stepUp(i + 1)} onClick={() => move(i, -1)}>↑</button>
                      <button type="button" disabled={i === script.length - 1} aria-label={m.stepDown(i + 1)} title={m.stepDown(i + 1)} onClick={() => move(i, 1)}>↓</button>
                      <button type="button" className="danger" aria-label={m.removeStep(i + 1)} title={m.removeStep(i + 1)} onClick={() => setScript(v, script.filter((_, k) => k !== i))}>✕</button>
                    </div>
                  </li>
                );
              })}
            </ol>
            {script.length < L.steps && <button type="button" onClick={() => setScript(v, [...script, { ...EMPTY_STEP }])}>＋ {m.step}</button>}
          </div>
        );
      })}
      {scripts.length < L.scripts && (
        <button type="button" onClick={() => onChange([...scripts, [{ ...EMPTY_STEP }]])}>＋ {scripts.length ? m.anotherVersion : m.firstVersion}</button>
      )}
      {scripts.length > 1 && <p className="muted hint">{m.versionsHint}</p>}
    </div>
  );
}

const DEFAULT_GAPS = { close: 500, runaway: 2000 };

/** What the mascot does on the final results: its general lines, and lines by how the game went. */
export function FinaleFields({ mascot, royale, media, onUpload, onChange, onPlay }: {
  mascot: Mascot;
  royale: boolean;
  media: MediaInfo[];
  onUpload: Upload;
  onChange: (m: MascotOverride) => void;
  onPlay: (steps: MascotScript) => void;
}) {
  const m = useT().editor.mascot;
  const f = mascot.finale ?? {};
  const ranges = f.ranges ?? [];
  const set = (patch: Partial<MascotFinale>) => onChange({ finale: { ...f, ...patch } });
  const setRange = (i: number, patch: Partial<(typeof ranges)[number]>) => set({ ranges: ranges.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
  const editor = (scripts: MascotScript[], change: (s: MascotScript[]) => void, winners = 1) => (
    <ScriptsEditor scripts={scripts} mascot={mascot} media={media} onUpload={onUpload} onChange={change} onPlay={(s) => onPlay(fillWinner(s, SAMPLE_WINNERS.slice(0, winners)))} />
  );
  return (
    <>
      <p className="muted hint">{m.winnerHint}</p>
      {editor(mascot.moments.final ?? [], (final) => onChange({ moments: { ...mascot.moments, final } }))}
      <h3>{m.finale}</h3>
      <p className="muted hint">{m.finaleHint}</p>
      <div className="stack" style={{ gap: 8 }} role="group" aria-label={m.tie}>
        <strong>{m.tie}</strong>
        {editor(f.tie ?? [], (tie) => set({ tie }), 2)}
      </div>
      {(["close", "runaway"] as const).map((k) => {
        const now = f[k] ?? { points: DEFAULT_GAPS[k], scripts: [] };
        return (
          <div key={k} className="stack" style={{ gap: 8 }} role="group" aria-label={m[k]}>
            <strong>{m[k]}</strong>
            {royale && <p className="muted hint">{m.gapRoyale}</p>}
            <Field label={m.gapPoints[k]}>
              <NumberBox value={now.points} min={L.gap.min} max={L.gap.max} onChange={(points) => set({ [k]: { ...now, points } })} />
            </Field>
            {editor(now.scripts, (scripts) => set({ [k]: { ...now, scripts } }))}
          </div>
        );
      })}
      <strong>{m.ranges}</strong>
      <p className="muted hint">{m.rangesHint}</p>
      {ranges.map((r, i) => (
        <div key={i} className="stack" style={{ gap: 8 }} role="group" aria-label={m.rangeN(i + 1)}>
          <div className="row">
            <Field label={m.rangeFrom}>
              <NumberBox value={r.from} min={0} max={100} onChange={(from) => setRange(i, { from })} />
            </Field>
            <button type="button" className="danger" aria-label={m.removeRange(i + 1)} title={m.removeRange(i + 1)} onClick={() => set({ ranges: ranges.filter((_, k) => k !== i) })}>✕</button>
          </div>
          {editor(r.scripts, (scripts) => setRange(i, { scripts }))}
        </div>
      ))}
      {ranges.length < L.ranges && (
        <button type="button" onClick={() => set({ ranges: [...ranges, { from: ranges.length ? Math.min(100, Math.max(...ranges.map((r) => r.from)) + 25) : 50, scripts: [[{ ...EMPTY_STEP }]] }] })}>＋ {m.addRange}</button>
      )}
    </>
  );
}

/** A whole number; what's typed is kept as is until it's a number within the limits. */
function NumberBox({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="number"
      min={min}
      max={max}
      value={typed ?? value}
      onChange={(e) => {
        setTyped(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value && Number.isInteger(n) && n >= min && n <= max) onChange(n);
      }}
      onBlur={() => setTyped(null)}
    />
  );
}

/** One of a model's animations, with its length. A chosen one the model doesn't have stays listed, marked. */
function AnimationSelect({ label, value, emptyLabel, animations, onChange }: {
  label: string;
  value: string | null | undefined;
  emptyLabel: string;
  animations: ModelAnimation[] | "broken" | null;
  onChange: (name: string | null) => void;
}) {
  const m = useT().editor.mascot;
  const list = animations === "broken" ? [] : animations;
  return (
    <Field label={label}>
      <select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{emptyLabel}</option>
        {value && !list?.some((a) => a.name === value) && <option value={value}>{list ? `⚠ ${m.notInModel(value)}` : value}</option>}
        {list?.map((a) => <option key={a.name} value={a.name}>{m.animationOption(a.name, Math.round(a.seconds * 10) / 10)}</option>)}
      </select>
    </Field>
  );
}

/**
 * The character's settings (picture, corner, size, how steps move on, when it's happy). With `base`
 * it edits overrides: each setting has a switch, and without it the inherited one stays.
 */
export function MascotCharacter({ value, base, media, onUpload, onChange, onPlay }: {
  value: MascotOverride;
  base?: Mascot;
  media: MediaInfo[];
  onUpload: Upload;
  onChange: (m: MascotOverride) => void;
  onPlay: (steps: MascotScript) => void;
}) {
  const t = useT();
  const m = t.editor.mascot;
  const now = mergeMascot(base ?? DEFAULT_MASCOT, value)!;
  const set = (patch: MascotOverride) => onChange({ ...value, ...patch });
  const animations = useModelAnimations(media.find((x) => x.id === now.modelId)?.url);
  // One setting: as is for the quiz-wide mascot, behind a "change it here" switch for overrides.
  const item = (key: "modelId" | "idleAnimation" | "turn" | "idleMediaId" | "move" | "squash" | "side" | "size" | "advance" | "happyPercent", name: string, control: ReactNode) => {
    if (!base) return <div>{control}</div>;
    const changed = value[key] !== undefined;
    return (
      <div className="stack" style={{ gap: 6 }}>
        <label className="check">
          <input
            type="checkbox"
            checked={changed}
            onChange={(e) => {
              if (e.target.checked) return set({ [key]: now[key] ?? DEFAULTS[key] ?? null });
              const { [key]: _, ...rest } = value;
              onChange(rest);
            }}
          />
          <span>{m.change(name)}</span>
        </label>
        {changed && control}
      </div>
    );
  };
  return (
    <div className="stack">
      {item("modelId", m.model,
        <>
          <MediaPicker floatLabel={m.model} value={now.modelId ?? null} media={media} kinds={["model"]} accept={ACCEPT.model} emptyLabel={m.noModel} onChange={(modelId) => set({ modelId })} onUpload={onUpload} />
          {now.modelId && animations === "broken" && <p className="error" role="alert">{m.brokenModel}</p>}
          {now.modelId && animations?.length === 0 && <p className="muted hint">{m.noAnimations}</p>}
        </>)}
      {now.modelId && item("idleAnimation", m.idleAnimation,
        <AnimationSelect label={m.idleAnimation} value={now.idleAnimation} emptyLabel={m.automatic} animations={animations} onChange={(idleAnimation) => set({ idleAnimation })} />)}
      {now.modelId && item("turn", m.turn,
        <Slider label={m.turn} value={now.turn ?? 0} min={L.turn.min} max={L.turn.max} step={5} unit="°" onChange={(turn) => set({ turn })} />)}
      {item("idleMediaId", m.idlePicture,
        <>
          <MediaPicker floatLabel={m.idlePicture} value={now.idleMediaId} media={media} kinds={["image"]} accept={ACCEPT.image} emptyLabel={t.editor.noPicture} onChange={(idleMediaId) => set({ idleMediaId })} onUpload={onUpload} />
          {now.modelId && <p className="muted hint">{m.fallbackHint}</p>}
        </>)}
      {item("move", m.move,
        <Field label={m.move}>
          <select value={now.move ?? DEFAULTS.move} onChange={(e) => set({ move: e.target.value as MascotMove })}>
            {MASCOT_MOVES.map((k) => <option key={k} value={k}>{m.moves[k]}</option>)}
          </select>
        </Field>)}
      {item("squash", m.squash,
        <Slider label={m.squash} value={now.squash ?? DEFAULTS.squash} min={L.squash.min} max={L.squash.max} step={5} unit="%" onChange={(squash) => set({ squash })} />)}
      {!now.modelId && now.idleMediaId && (
        <div className="row">
          <button type="button" onClick={() => onPlay([{ ...EMPTY_STEP, seconds: 1 }])}>{m.tryMove}</button>
          <button type="button" onClick={() => onPlay([{ ...EMPTY_STEP, seconds: 1, move: "squash" }])}>▶ {m.moves.squash}</button>
        </div>
      )}
      <p className="muted hint">{m.moveHint}</p>
      {item("side", m.side,
        <Field label={m.side}>
          <select value={now.side} onChange={(e) => set({ side: e.target.value as MascotSide })}>
            {MASCOT_SIDES.map((s) => <option key={s} value={s}>{m.sides[s]}</option>)}
          </select>
        </Field>)}
      {item("size", m.size,
        <Slider label={m.size} value={now.size} min={L.size.min} max={L.size.max} unit="%" onChange={(size) => set({ size })} />)}
      {item("advance", m.advance,
        <>
          <Field label={m.advance}>
            <select value={now.advance} onChange={(e) => set({ advance: e.target.value as MascotAdvance })}>
              {MASCOT_ADVANCE.map((a) => <option key={a} value={a}>{m.advances[a]}</option>)}
            </select>
          </Field>
          <p className="muted hint">{m.advanceHints[now.advance]}</p>
        </>)}
      {item("happyPercent", m.happyName,
        <>
          <Slider label={m.happy} value={now.happyPercent} min={L.happyPercent.min} max={L.happyPercent.max} unit="%" onChange={(happyPercent) => set({ happyPercent })} />
          <p className="muted hint">{m.happyHint}</p>
        </>)}
    </div>
  );
}

/** A segment's or question's mascot: folded away, inheriting everything that isn't switched on here. */
export function MascotOverrideFields({ value, base, moments, question = false, answers = [], onAnswer, media, onUpload, onChange, onPlay }: {
  value: MascotOverride | null | undefined;
  /** The mascot this segment or question would have without its own changes. */
  base: Mascot | null | undefined;
  moments: readonly MascotMoment[];
  /** Also offers when the answers open. */
  question?: boolean;
  /** The question's answers: each can have its own lines for when it's the most picked. */
  answers?: OptionInput[];
  onAnswer?: (i: number, scripts: MascotScript[] | null) => void;
  media: MediaInfo[];
  onUpload: Upload;
  onChange: (m: MascotOverride | null) => void;
  onPlay: (steps: MascotScript) => void;
}) {
  const e = useT().editor;
  const m = e.mascot;
  const own = value ?? {};
  const from = mergeMascot(base, {})!;
  const now = mergeMascot(from, own)!;
  const set = (next: MascotOverride) => {
    const { moments: mm, ...rest } = next;
    const clean: MascotOverride = { ...rest, ...(mm && Object.keys(mm).length ? { moments: mm } : {}) };
    onChange(Object.keys(clean).length ? clean : null);
  };
  const setMoment = (k: MascotMoment, scripts: MascotScript[] | undefined) => {
    const { [k]: _, ...rest } = own.moments ?? {};
    set({ ...own, moments: scripts ? { ...rest, [k]: scripts } : rest });
  };
  const changed = Object.keys(own).length > 0 || answers.some((a) => a.mascot?.length);
  return (
    <details className="more-options" open={changed || undefined}>
      <summary>
        {m.title}
        {changed && <span className="badge">{e.customBadge}</span>}
      </summary>
      <section className="panel-section">
        <Field label={m.shown}>
          <select
            value={own.on === undefined ? "" : own.on ? "on" : "off"}
            onChange={(ev) => {
              const { on: _, ...rest } = own;
              set(ev.target.value ? { ...rest, on: ev.target.value === "on" } : rest);
            }}
          >
            <option value="">{m.inherit(from.on)}</option>
            <option value="on">{m.show}</option>
            <option value="off">{m.hide}</option>
          </select>
        </Field>
        {!now.on && <p className="muted hint">{m.hiddenHere}</p>}
      </section>
      {now.on && (
        <>
          {question && (
            <section className="panel-section">
              <Field label={m.answers}>
                <select
                  value={now.answersWait ? "wait" : "along"}
                  onChange={(ev) => {
                    const { answersWait: _, ...rest } = own;
                    set(ev.target.value === "wait" ? { ...rest, answersWait: true } : rest);
                  }}
                >
                  <option value="along">{m.answersAlong}</option>
                  <option value="wait">{m.answersWait}</option>
                </select>
              </Field>
              <p className="muted hint">{m.clipHint}</p>
            </section>
          )}
          <section className="panel-section">
            <h3>{m.whatItSays}</h3>
            <p className="muted hint">{m.overrideHint}</p>
            {moments.map((k) => {
              const scripts = own.moments?.[k];
              return (
                <div key={k} className="stack" style={{ gap: 8 }}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!!scripts}
                      onChange={(ev) => {
                        const inherited = from.moments[k];
                        setMoment(k, ev.target.checked ? (inherited?.length ? structuredClone(inherited) : [[{ ...EMPTY_STEP }]]) : undefined);
                      }}
                    />
                    <span>{m.change(m.moments[k])}</span>
                  </label>
                  {scripts && (
                    <>
                      <ScriptsEditor scripts={scripts} mascot={now} media={media} onUpload={onUpload} onChange={(s) => setMoment(k, s)} onPlay={onPlay} />
                      {!scripts.length && <p className="muted hint">{k === "noAnswer" ? m.noAnswerFallback : m.silentHere}</p>}
                    </>
                  )}
                </div>
              );
            })}
          </section>
          {onAnswer && (
            <section className="panel-section">
              <h3>{m.picks}</h3>
              <p className="muted hint">{m.picksHint}</p>
              {answers.map((a, i) => (
                <div key={i} className="stack" style={{ gap: 8 }} role="group" aria-label={`${OPTION_LETTERS[i]}. ${a.text}`}>
                  <strong className="mascot-answer">{OPTION_LETTERS[i]}. <bdi>{a.text}</bdi>{!a.text && a.mediaId && "🖼"}</strong>
                  <ScriptsEditor scripts={a.mascot ?? []} mascot={now} media={media} onUpload={onUpload} onChange={(s) => onAnswer(i, s.length ? s : null)} onPlay={onPlay} />
                </div>
              ))}
            </section>
          )}
          <section className="panel-section">
            <h3>{m.character}</h3>
            <MascotCharacter value={own} base={from} media={media} onUpload={onUpload} onChange={set} onPlay={onPlay} />
          </section>
        </>
      )}
    </details>
  );
}
