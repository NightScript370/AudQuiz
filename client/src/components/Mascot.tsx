import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import LiveRegion from "./LiveRegion";
import MascotModel from "./MascotModel";
import { langNow, tNow } from "../i18n";
import { mediaSrc } from "../lib";
import {
  MASCOT_LIMITS,
  WINNER_TOKEN,
  mascotMediaIds,
  mascotScripts,
  mascotStepSeconds,
  playableScripts,
  type Mascot,
  type MascotMoment,
  type MascotScript,
  type MascotStep,
} from "../../../shared/types";

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const TYPE_MS = 24;

/** What the mascot is playing right now. */
export interface MascotPlayer {
  mascot: Mascot | null;
  steps: MascotScript;
  runKey: string;
  /** Number of the step showing (counts past the last one when done). */
  index: number;
  /** The step on screen; null = idle. */
  step: MascotStep | null;
  /** The whole text at once (a press while it was still typing). */
  full: boolean;
  typed: MutableRefObject<boolean>;
  /** The host's key press or click: finishes typing the line, then moves on. */
  press: () => void;
}

/**
 * Plays `steps` one after the other, from the start whenever `runKey` changes. `hold` keeps the
 * mascot idle before the first step (a question's clip is still playing). `extra` scripts may play
 * later: their pictures load ahead too.
 */
export function useMascotPlayer(mascot: Mascot | null | undefined, steps: MascotScript, runKey: string, hold = false, extra?: MascotScript[]): MascotPlayer {
  const [pos, setPos] = useState({ key: runKey, index: 0, full: false });
  // A new run starts at once, without first showing the old run's step.
  const { index, full } = pos.key === runKey ? pos : { index: 0, full: false };
  const on = !!mascot?.on;
  const step = on && !hold ? steps[index] ?? null : null;
  const typed = useRef(false);
  const auto = mascot?.advance !== "key";
  const seconds = step ? mascotStepSeconds(step) : 0;

  useEffect(() => {
    if (!seconds || !auto) return;
    const id = setTimeout(() => setPos({ key: runKey, index: index + 1, full: false }), seconds * 1000);
    return () => clearTimeout(id);
  }, [runKey, index, seconds, auto]);

  // Load its pictures ahead, so a step never starts with an empty space.
  const ids = mascotMediaIds(mascot, extra).join(" ");
  useEffect(() => {
    const loading = ids ? ids.split(" ").map((id) => Object.assign(new Image(), { src: mediaSrc(`/media/${id}`) })) : [];
    return () => { loading.length = 0; };
  }, [ids]);

  const press = () => {
    if (!step) return;
    if (step.text.trim() && !typed.current && !full) setPos({ key: runKey, index, full: true });
    else setPos({ key: runKey, index: index + 1, full: false });
  };
  return { mascot: on ? mascot! : null, steps, runKey, index, step, full, typed, press };
}

/** Picks one of the moment's scripts (or of `own`, played instead) for each run, not the same one twice in a row. */
export function useMascotScript(mascot: Mascot | null | undefined, moment: MascotMoment | null, runKey: string, own: MascotScript[] | null = null): MascotScript {
  const picked = useRef<{ key: string; steps: MascotScript } | null>(null);
  const last = useRef(new Map<MascotMoment, string>());
  if (picked.current?.key !== runKey) {
    const scripts = own ? playableScripts(mascot, own) : moment ? mascotScripts(mascot, moment) : [];
    const fresh = scripts.filter((s) => JSON.stringify(s) !== last.current.get(moment!));
    const pool = fresh.length ? fresh : scripts;
    const steps = pool[Math.floor(Math.random() * pool.length)] ?? [];
    if (steps.length) last.current.set(moment!, JSON.stringify(steps));
    picked.current = { key: runKey, steps };
  }
  return picked.current.steps;
}

/**
 * Final results: writes the winners' names where a text says {winner} ("you" in solo play). Without
 * any winner, those steps are left out.
 */
export function fillWinner(steps: MascotScript, names: string[], solo = false): MascotScript {
  if (!steps.some((s) => s.text.includes(WINNER_TOKEN))) return steps;
  // Isolated, so a Hebrew name doesn't reorder an English sentence (or the other way round).
  const who = solo ? tNow().editor.mascot.winnerYou
    : new Intl.ListFormat(langNow(), { type: "conjunction" }).format(names.map((n) => `\u2068${n}\u2069`));
  return steps.flatMap((s) => {
    if (!s.text.includes(WINNER_TOKEN)) return [s];
    return who ? [{ ...s, text: s.text.split(WINNER_TOKEN).join(who) }] : [];
  });
}

/** Class and style for the stage body, so its content leaves room for the mascot's picture. */
export function mascotRoom({ mascot, steps }: MascotPlayer): { className: string; style?: CSSProperties } {
  if (!mascot || !(mascot.idleMediaId || mascot.modelId || steps.some((s) => s.mediaId))) return { className: "" };
  return { className: `mascot-${mascot.side}`, style: { "--aq-mascot": mascot.size } as CSSProperties };
}

/** The mascot's picture and speech bubble, in its corner of the stage (above the QR code when there is one). */
export function MascotView({ player, qr }: { player: MascotPlayer; qr: boolean }) {
  const { mascot, step, steps, runKey, index, full, typed, press } = player;
  /** A model that couldn't be shown: the idle picture takes its place. */
  const [failed, setFailed] = useState<string | null>(null);
  if (!mascot) return null;
  const model = mascot.modelId && mascot.modelId !== failed ? mascot.modelId : null;
  const picture = step?.mediaId ?? (model ? null : mascot.idleMediaId);
  const byKey = mascot.advance === "key";
  const text = step?.text.trim() ?? "";
  return (
    <div
      className={`aq-mascot side-${mascot.side} ${qr && mascot.side === "end" ? "above-qr" : ""} ${byKey && step ? "clickable" : ""}`}
      style={{ "--aq-mascot": mascot.size } as CSSProperties}
      onClick={byKey && step ? press : undefined}
    >
      <LiveRegion message={text} />
      {model && (
        // Stays loaded behind a step's picture, ready for the next step.
        <div className={`aq-mascot-model ${picture ? "behind" : ""}`}>
          <MascotModel
            url={mediaSrc(`/media/${model}`)}
            animation={step?.animation}
            idle={mascot.idleAnimation}
            once={!!step?.animation && !!step.once}
            turn={mascot.turn}
            playKey={`${runKey}-${index}`}
            hidden={!!picture}
            onFail={() => setFailed(model)}
          />
        </div>
      )}
      {picture && <img key={`${picture}-${step ? index : "idle"}`} className={step ? "hop" : ""} src={mediaSrc(`/media/${picture}`)} alt="" />}
      {text && (
        <div className={`aq-mascot-bubble ${picture || model ? "" : "alone"} ${text.length > MASCOT_LIMITS.textLength ? "long" : ""}`} dir={textDir(text)} aria-hidden="true">
          <Typing key={`${index}-${text}-${steps.length}`} text={text} full={full} typed={typed} maxMs={byKey ? Infinity : mascotStepSeconds(step!) * 600} />
          {byKey && <span className="aq-mascot-more">▼</span>}
        </div>
      )}
    </div>
  );
}

/** The text's direction by its first letter outside the winners' names (see `fillWinner`), which dir="auto" would count. */
function textDir(text: string): "ltr" | "rtl" | "auto" {
  if (!text.includes("\u2068")) return "auto";
  const first = text.replace(/\u2068[^\u2069]*\u2069/g, "").match(/\p{L}/u)?.[0];
  return !first ? "auto" : /[\u0590-\u08ff\ufb1d-\ufefc]/.test(first) ? "rtl" : "ltr";
}

/** Types the text out; the part not typed yet is there but transparent, so the bubble doesn't grow. */
function Typing({ text, full, typed, maxMs }: { text: string; full: boolean; typed: MutableRefObject<boolean>; maxMs: number }) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? text.length : 0));
  const n = full ? text.length : shown;
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const start = performance.now();
    const each = Math.min(TYPE_MS, maxMs / text.length);
    const id = setInterval(() => {
      const k = Math.min(text.length, Math.floor((performance.now() - start) / each));
      setShown(k);
      if (k >= text.length) clearInterval(id);
    }, TYPE_MS);
    return () => clearInterval(id);
  }, [text, maxMs]);
  useEffect(() => {
    typed.current = n >= text.length;
  }, [n, text, typed]);
  return <>{text.slice(0, n)}{n < text.length && <span className="aq-untyped">{text.slice(n)}</span>}</>;
}
