import { useState, type ReactNode } from "react";
import Field from "../components/Field";
import { ACCEPT, MediaPicker, Slider } from "./fields";
import { MediaMenu } from "./MediaMenu";
import type { MascotPlay } from "./preview";
import { useT } from "../i18n";
import {
  DEFAULT_MASCOT,
  MASCOT_ADVANCE,
  MASCOT_LIMITS,
  MASCOT_SIDES,
  mascotStepSeconds,
  mergeMascot,
  type Mascot,
  type MascotAdvance,
  type MascotMoment,
  type MascotOverride,
  type MascotScript,
  type MascotSide,
  type MascotStep,
  type MediaInfo,
} from "../../../shared/types";

type Upload = (file: File) => Promise<MediaInfo>;
const EMPTY_STEP: MascotStep = { mediaId: null, text: "", seconds: null };
const L = MASCOT_LIMITS;
const says = (s: MascotStep) => !!s.text.trim() || !!s.mediaId;

/** Steps being tried out on the stage, with functions to (re)start and stop them. */
export function useMascotPlay(): [MascotPlay | null, (steps: MascotScript) => void, () => void] {
  const [play, setPlay] = useState<MascotPlay | null>(null);
  return [
    play,
    (steps) => setPlay((p) => ({ n: (p?.n ?? 0) + 1, steps: steps.filter(says) })),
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
              <button type="button" disabled={!script.some(says)} onClick={() => onPlay(script)}>{m.play}</button>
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
                      {own ? <img src={own} alt="" /> : idle ? <img className="inherited" src={idle} alt="" /> : "🖼"}
                    </MediaMenu>
                    <Field label={m.says}>
                      <textarea rows={2} maxLength={L.textLength} value={step.text} dir="auto" onChange={(e) => setStep(i, { text: e.target.value })} />
                    </Field>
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

/**
 * The character's settings (picture, corner, size, how steps move on, when it's happy). With `base`
 * it edits overrides: each setting has a switch, and without it the inherited one stays.
 */
export function MascotCharacter({ value, base, media, onUpload, onChange }: {
  value: MascotOverride;
  base?: Mascot;
  media: MediaInfo[];
  onUpload: Upload;
  onChange: (m: MascotOverride) => void;
}) {
  const t = useT();
  const m = t.editor.mascot;
  const now = mergeMascot(base ?? DEFAULT_MASCOT, value)!;
  const set = (patch: MascotOverride) => onChange({ ...value, ...patch });
  // One setting: as is for the quiz-wide mascot, behind a "change it here" switch for overrides.
  const item = (key: "idleMediaId" | "side" | "size" | "advance" | "happyPercent", name: string, control: ReactNode) => {
    if (!base) return <div>{control}</div>;
    const changed = value[key] !== undefined;
    return (
      <div className="stack" style={{ gap: 6 }}>
        <label className="check">
          <input
            type="checkbox"
            checked={changed}
            onChange={(e) => {
              if (e.target.checked) return set({ [key]: now[key] });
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
      {item("idleMediaId", m.idlePicture,
        <MediaPicker floatLabel={m.idlePicture} value={now.idleMediaId} media={media} kinds={["image"]} accept={ACCEPT.image} emptyLabel={t.editor.noPicture} onChange={(idleMediaId) => set({ idleMediaId })} onUpload={onUpload} />)}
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
export function MascotOverrideFields({ value, base, moments, question = false, media, onUpload, onChange, onPlay }: {
  value: MascotOverride | null | undefined;
  /** The mascot this segment or question would have without its own changes. */
  base: Mascot | null | undefined;
  moments: readonly MascotMoment[];
  /** Also offers when the answers open. */
  question?: boolean;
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
  const changed = Object.keys(own).length > 0;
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
          <section className="panel-section">
            <h3>{m.character}</h3>
            <MascotCharacter value={own} base={from} media={media} onUpload={onUpload} onChange={set} />
          </section>
        </>
      )}
    </details>
  );
}
