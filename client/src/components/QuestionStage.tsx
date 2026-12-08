import { OPTION_LETTERS, OPTION_SHAPES } from "../lib";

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
}

/** The projector view of a question. Colors come from the --aq-* CSS variables. */
export default function QuestionStage({ text, options, secondsLeft, totalSeconds, reveal, sideInfo, media }: Props) {
  // The number is rounded up, so the time really left is between N-1 and N: the bar
  // slides toward N-1 over each second, which keeps it moving smoothly.
  const fraction =
    secondsLeft !== null && totalSeconds ? Math.min(1, Math.max(0, (secondsLeft - 1) / totalSeconds)) : null;
  return (
    <>
      <div className="question-head">
        {secondsLeft !== null && <div className="timer">{secondsLeft}</div>}
        <div className="question-text">{text}</div>
        {sideInfo && <div className="question-side">{sideInfo}</div>}
        {fraction !== null && (
          <div className="timer-bar" aria-hidden>
            <div style={{ width: `${fraction * 100}%` }} />
          </div>
        )}
      </div>
      {media}
      <div className={`answers ${media ? "compact" : ""}`}>
        {options.map((o, i) => {
          const cls = reveal ? (o.isCorrect ? "correct" : "dim") : "";
          return (
            <div key={i} className={`answer ${cls}`} style={{ background: `var(--aq-option-${i + 1})` }}>
              <span className="shape" aria-hidden>{OPTION_SHAPES[i]}</span>
              {o.mediaUrl && <img className="answer-img" src={o.mediaUrl} alt="" />}
              <span>
                <small style={{ opacity: 0.8 }}>{OPTION_LETTERS[i]}.</small> {o.text}
              </span>
              {reveal?.counts && <span className="count">{reveal.counts[i] ?? 0}</span>}
            </div>
          );
        })}
      </div>
    </>
  );
}
