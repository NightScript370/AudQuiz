import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CROSS_LIMIT, type WrongMarks } from "../../../shared/types";
import { plainText, tidyLineBreaks } from "../../../shared/richText";
import { useT } from "../i18n";
import CodeText from "./CodeText";
import { OPTION_LETTERS, OPTION_SHAPES, mediaSrc } from "../lib";

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The question text, typed out letter by letter with a blinking terminal cursor after the last letter.
 * `instant` skips the typing (the reveal screen shows the already-asked question right away).
 */
function TypedText({ text, instant }: { text: string; instant?: boolean }) {
  const length = plainText(text).length;
  const [shown, setShown] = useState(instant || prefersReducedMotion() ? length : 0);
  useEffect(() => {
    if (instant || prefersReducedMotion()) {
      setShown(length);
      return;
    }
    setShown(0);
    let i = 0;
    const id = setInterval(() => {
      i++;
      setShown(i);
      if (i >= length) clearInterval(id);
    }, 16);
    return () => clearInterval(id);
  }, [text, length, instant]);
  // The whole question is laid out from the start, the part not typed yet transparent: the box has
  // its final height at once (the answers below don't move) and words don't jump between lines.
  // The cursor hangs on a zero-width anchor so it doesn't push the text along.
  return (
    <CodeText text={text} upTo={shown} cursor={<span className="aq-cursor-anchor" aria-hidden="true"><span className="aq-cursor">█</span></span>} />
  );
}

/** Editor-only: makes the stage editable in place (the quiz editor's WYSIWYG view). */
export interface StageEdit {
  onText: (text: string) => void;
  onOptionText: (i: number, text: string) => void;
  onToggleCorrect: (i: number) => void;
  /** Null when the question's answers aren't shuffled (pinning means nothing then). */
  onTogglePin: ((i: number) => void) | null;
  pinned: boolean[];
  /** Null when the question already has the fewest answers allowed. */
  onRemoveOption: ((i: number) => void) | null;
  /** Null when the question already has the most answers allowed. */
  onAddOption: (() => void) | null;
  /** An answer's picture, clickable to change or remove it (null when it has none). */
  optionPicture: (i: number) => React.ReactNode;
  /** The small "add a picture" button in an answer's toolbar (null when it has one). */
  optionPictureAdd: (i: number) => React.ReactNode;
  /** Shown where the question's picture or clip goes when it has none. */
  mediaSlot: React.ReactNode;
}

interface Props {
  text: string;
  options: { text: string; isCorrect: boolean; mediaUrl?: string | null }[];
  secondsLeft: number | null;
  /** The question's full time, for the shrinking bar. Without it only the number shows. */
  totalSeconds?: number;
  /** When set, highlights correct options and shows per-option counts. */
  reveal?: { counts: number[] | null } | null;
  sideInfo?: React.ReactNode;
  /** The question's picture / clip (see QuestionMedia). */
  media?: React.ReactNode;
  edit?: StageEdit;
  /** Solo play: the answers are buttons the presenter clicks. */
  onPick?: (i: number) => void;
  /** Solo play: what the presenter picked, marked at the reveal. */
  picked?: number[] | null;
  /** "Select all correct answers": says so above the answers. */
  selectAll?: boolean;
  /** Solo select-all: the answers ticked but not confirmed yet (the answers are then toggles). */
  ticked?: number[] | null;
  /** At the reveal of a select-all question: no answer was correct. */
  noneCorrect?: boolean;
  /** Shows the whole text at once, without the typing effect. */
  typed?: boolean;
  /** The theme's look for wrong answers at the reveal. */
  wrongMarks?: WrongMarks | null;
}

/** Browsers that size a textarea to its text themselves (.stage-input in styles.css). */
const SIZES_ITSELF = typeof CSS !== "undefined" && CSS.supports("field-sizing", "content");

/** A textarea that grows with its text, so it looks like the text it replaces. */
function AutoText(props: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fit = () => {
    const el = ref.current;
    if (!el || SIZES_ITSELF) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fit);
  // Also when its width changes or a (theme) font finishes loading.
  useEffect(() => {
    const el = ref.current;
    if (!el || SIZES_ITSELF) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        fit();
      }
    });
    ro.observe(el);
    document.fonts?.addEventListener("loadingdone", fit);
    return () => {
      ro.disconnect();
      document.fonts?.removeEventListener("loadingdone", fit);
    };
  }, []);
  return <textarea ref={ref} rows={1} {...props} />;
}

/** Counts up from 0 to `to` (at once when reduced motion is on). */
function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(() => (to === 0 || prefersReducedMotion() ? to : 0));
  useEffect(() => {
    if (to === 0 || prefersReducedMotion()) return setN(to);
    const start = performance.now() + COUNT_DELAY_MS;
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
      setN(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{n}</>;
}
const COUNT_DELAY_MS = 350;
const COUNT_MS = 700;

/** The projector view of a question. Colors come from the --aq-* CSS variables. */
export default function QuestionStage({ text, options, secondsLeft, totalSeconds, reveal, sideInfo, media, edit, onPick, picked, selectAll, ticked, noneCorrect, typed, wrongMarks }: Props) {
  // The number is rounded up, so the time really left is between N-1 and N: the bar
  // slides toward N-1 over each second, which keeps it moving smoothly.
  const strings = useT();
  const t = strings.stage;
  // A voided question has no right answer, so nothing is marked wrong.
  const crosses = !!reveal && wrongMarks === "crosses" && (options.some((o) => o.isCorrect) || !!noneCorrect);
  const fraction =
    secondsLeft !== null && totalSeconds ? Math.min(1, Math.max(0, (secondsLeft - 1) / totalSeconds)) : null;
  // At the reveal the timer and its bar fade out where they were, so nothing jumps.
  const lastSeconds = useRef<number | null>(null);
  if (secondsLeft !== null) lastSeconds.current = secondsLeft;
  const fading = !!reveal && lastSeconds.current !== null;
  const shownSeconds = secondsLeft ?? (fading ? lastSeconds.current : null);
  return (
    <>
      <div className="question-head">
        {shownSeconds !== null && <div className={`timer ${fading ? "timer-out" : ""}`} aria-hidden={fading || undefined}>{shownSeconds}</div>}
        {edit ? (
          <AutoText
            className="question-text stage-input"
            value={text}
            maxLength={500}
            placeholder={t.typeQuestion}
            aria-label={t.question}
            dir="auto"
            onChange={(e) => edit.onText(tidyLineBreaks(e.target.value))}
          />
        ) : (
          <div className="question-text" dir="auto"><TypedText text={text} instant={!!reveal || typed} /></div>
        )}
        {sideInfo ? (
          <div className="question-side">{sideInfo}</div>
        ) : (
          // Nothing beside the question: an invisible twin of the timer keeps it centered.
          shownSeconds !== null && <div className="timer timer-twin" aria-hidden="true">{shownSeconds}</div>
        )}
        {(fraction !== null || fading) && (
          <div className={`timer-bar ${fading ? "timer-out" : ""}`} aria-hidden>
            <div style={{ width: `${(fraction ?? 0) * 100}%` }} />
          </div>
        )}
      </div>
      {media ?? edit?.mediaSlot}
      {noneCorrect ? <div className="none-correct count-in" role="status">{t.noneCorrect}</div>
        : selectAll && !reveal && <div className="select-all-note">{t.selectAll}</div>}
      <div className={`answers ${media ? "compact" : ""}`}>
        {options.map((o, i) => {
          const cls = reveal ? (o.isCorrect ? "correct" : "dim") : edit && o.isCorrect ? "marked" : "";
          const Tile = onPick ? "button" : "div";
          // Solo play has no counts: the presenter's own wrong pick gets the one X.
          const mine = !!picked?.includes(i);
          const on = !!ticked?.includes(i);
          const misses = !crosses || o.isCorrect ? 0 : reveal?.counts ? reveal.counts[i] ?? 0 : mine ? 1 : 0;
          return (
            <Tile
              key={i}
              {...(onPick ? { type: "button" as const, onClick: () => onPick(i), "aria-pressed": ticked ? on : undefined } : {})}
              className={`answer ${cls} ${crosses && !o.isCorrect ? "crossed" : ""} ${onPick ? "pickable" : ""} ${mine ? "picked" : ""} ${on ? "ticked" : ""}`}
              style={{ backgroundColor: `var(--aq-option-${i + 1})`, color: `var(--aq-option-${i + 1}-text)` }}
            >
              <span className="shape" aria-hidden>{OPTION_SHAPES[i]}</span>
              {edit ? edit.optionPicture(i) : o.mediaUrl && <img className="answer-img" src={mediaSrc(o.mediaUrl)} alt="" />}
              {edit ? (
                <span className="answer-edit">
                  <small className="answer-letter">{OPTION_LETTERS[i]}.</small>
                  <input
                    className="stage-input"
                    value={o.text}
                    maxLength={200}
                    placeholder={o.mediaUrl ? t.textOptional : t.answer(OPTION_LETTERS[i])}
                    aria-label={t.answer(OPTION_LETTERS[i])}
                    dir="auto"
                    onChange={(e) => edit.onOptionText(i, e.target.value)}
                  />
                </span>
              ) : (
                <span>
                  <small className="answer-letter">{OPTION_LETTERS[i]}.</small> <bdi><CodeText text={o.text} /></bdi>
                  {reveal && o.isCorrect && <span className="sr-only"> — {t.correct}</span>}
                </span>
              )}
              {misses > 0 && (
                <span className="crosses count-in">
                  <span aria-hidden="true">
                    {"✖".repeat(Math.min(misses, CROSS_LIMIT))}
                    {misses > CROSS_LIMIT && <small> ×{misses}</small>}
                  </span>
                  {reveal?.counts && <span className="sr-only">{strings.host.picked(misses)}</span>}
                </span>
              )}
              {reveal?.counts && !(crosses && !o.isCorrect) && <span className="count count-in"><CountUp to={reveal.counts[i] ?? 0} /></span>}
              {mine && <span className="count count-in">{t.yourAnswer}</span>}
              {ticked && <span className="tick-box" aria-hidden="true">{on ? "✓" : ""}</span>}
              {edit && (
                <span className="answer-tools">
                  {edit.optionPictureAdd(i)}
                  <button
                    type="button"
                    className={o.isCorrect ? "on" : ""}
                    aria-pressed={o.isCorrect}
                    aria-label={t.isCorrect(OPTION_LETTERS[i])}
                    title={o.isCorrect ? t.correctUnmark : t.markCorrect}
                    onClick={() => edit.onToggleCorrect(i)}
                  >
                    ✓
                  </button>
                  {edit.onTogglePin && (
                    <button
                      type="button"
                      className={edit.pinned[i] ? "on" : ""}
                      aria-pressed={edit.pinned[i]}
                      aria-label={t.keepInPlace(OPTION_LETTERS[i])}
                      title={edit.pinned[i] ? t.keptInPlace : t.keepInPlaceHint}
                      onClick={() => edit.onTogglePin!(i)}
                    >
                      📌
                    </button>
                  )}
                  {edit.onRemoveOption && (
                    <button type="button" title={t.removeAnswerTitle} aria-label={t.removeAnswer(OPTION_LETTERS[i])} onClick={() => edit.onRemoveOption!(i)}>
                      ✕
                    </button>
                  )}
                </span>
              )}
            </Tile>
          );
        })}
        {edit?.onAddOption && (
          <button type="button" className="answer answer-add" onClick={edit.onAddOption}>
            ＋ {t.addAnswer}
          </button>
        )}
      </div>
    </>
  );
}
