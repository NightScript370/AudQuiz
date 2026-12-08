import { OPTION_LETTERS, OPTION_SHAPES } from "../lib";

interface Props {
  text: string;
  options: { text: string; isCorrect: boolean; mediaUrl?: string | null }[];
  secondsLeft: number | null;
  /** When set, highlights correct options and shows per-option counts. */
  reveal?: { counts: number[] | null } | null;
  sideInfo?: React.ReactNode;
  /** The question's picture / clip (see QuestionMedia). */
  media?: React.ReactNode;
}

/** The projector view of a question. Colors come from the --aq-* CSS variables. */
export default function QuestionStage({ text, options, secondsLeft, reveal, sideInfo, media }: Props) {
  return (
    <>
      <div className="question-text">{text}</div>
      {media}
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        {secondsLeft !== null ? <div className="timer">{secondsLeft}</div> : <div />}
        {sideInfo}
      </div>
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
