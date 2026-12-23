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
  type MascotMove,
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
  /** The step playing; null = idle, or done. */
  step: MascotStep | null;
  /** The last step, still up after it finished (see MascotStep.stay). */
  stayed: MascotStep | null;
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
  const last = steps.at(-1);
  const stayed = on && !hold && index >= steps.length && last?.stay ? last : null;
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
  return { mascot: on ? mascot! : null, steps, runKey, index, step, stayed, full, typed, press };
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
  const { mascot, steps, runKey, typed, press, stayed } = player;
  const active = player.step;
  const step = active ?? stayed;
  const index = stayed ? steps.length - 1 : player.index;
  const full = player.full || !!stayed;
  /** A model that couldn't be shown: the idle picture takes its place. */
  const [failed, setFailed] = useState<string | null>(null);
  if (!mascot) return null;
  const model = mascot.modelId && mascot.modelId !== failed ? mascot.modelId : null;
  const picture = step?.mediaId ?? (model ? null : mascot.idleMediaId);
  const byKey = mascot.advance === "key";
  const text = step?.text.trim() ?? "";
  return (
    <div
      className={`aq-mascot side-${mascot.side} ${qr && mascot.side === "end" ? "above-qr" : ""} ${byKey && active ? "clickable" : ""}`}
      style={{ "--aq-mascot": mascot.size } as CSSProperties}
      onClick={byKey && active ? press : undefined}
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
      {picture && (
        <MascotPicture
          url={mediaSrc(`/media/${picture}`)}
          playKey={step ? `${runKey}-${index}` : "idle"}
          move={step?.move ?? mascot.move ?? "hop"}
          squash={mascot.squash ?? 100}
        />
      )}
      {text && (
        <div className={`aq-mascot-bubble ${picture || model ? "" : "alone"} ${text.length > MASCOT_LIMITS.textLength ? "long" : ""}`} dir={textDir(text)} aria-hidden="true">
          <Typing key={`${index}-${text}-${steps.length}`} text={text} full={full} typed={typed} maxMs={byKey ? Infinity : mascotStepSeconds(step!) * 600} />
          {byKey && active && <span className="aq-mascot-more">▼</span>}
        </div>
      )}
    </div>
  );
}

/**
 * The picture, moving whenever it changes or a new step starts. The old picture stays under the new
 * one for the moves that swap them partway (squash, spin) or blend them (fade).
 */
function MascotPicture({ url, playKey, move, squash }: { url: string; playKey: string; move: MascotMove; squash: number }) {
  const [now, setNow] = useState<{ url: string; playKey: string; n: number; move: MascotMove; old: string | null }>(
    () => ({ url, playKey, n: 0, move: playKey === "idle" ? "none" : move, old: null }),
  );
  if (now.url !== url || now.playKey !== playKey) {
    const same = now.url === url;
    // Fading a picture into itself would only make it blink.
    setNow({ url, playKey, n: now.n + 1, move: same && move === "fade" ? "none" : move, old: same ? null : now.url });
  }
  const both = now.old && ["squash", "spin", "fade"].includes(now.move);
  return (
    <div key={now.n} className={`aq-mascot-pic move-${now.move} ${both ? "both" : ""}`} style={{ "--aq-squash": squash / 100 } as CSSProperties}>
      {both && <img className="old" src={now.old!} alt="" decoding="sync" />}
      <img className="new" src={now.url} alt="" decoding="sync" />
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
