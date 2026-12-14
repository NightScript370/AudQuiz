// A game's report (anonymous: no player names): score spread, each question, eliminations.
// Used for saved reports and for the print-only report of a device-only quiz.
import { describeRule, type GameReportData, type QuizMode } from "../../../shared/types";
import { OPTION_LETTERS } from "../lib";

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
const secs = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} s`);

export function ReportView({ quizTitle, mode, playedAt, data }: { quizTitle: string; mode: QuizMode; playedAt: string; data: GameReportData }) {
  const { scores, questions, eliminations } = data;
  const counted = questions.filter((q) => !q.voided);
  const players = counted.reduce((n, q) => n + q.players, 0);
  const right = counted.reduce((n, q) => n + q.correct, 0);
  const maxBucket = Math.max(1, ...scores.buckets.map((b) => b.count));
  return (
    <article className="report">
      <header className="report-head">
        <h1>{quizTitle}</h1>
        <p className="muted">
          {new Date(playedAt).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" })} · {scores.players} {scores.players === 1 ? "player" : "players"} ·{" "}
          {questions.length} {questions.length === 1 ? "question" : "questions"}{mode === "battle_royale" ? " · Battle Royale" : ""}
        </p>
      </header>

      <section className="report-cards" aria-label="Summary">
        <div className="card"><span className="report-big">{players ? `${pct(right, players)}%` : "—"}</span><span className="muted">right answers</span></div>
        <div className="card"><span className="report-big">{scores.average}</span><span className="muted">average score</span></div>
        <div className="card"><span className="report-big">{scores.median}</span><span className="muted">median score</span></div>
        <div className="card"><span className="report-big">{scores.top}</span><span className="muted">top score</span></div>
      </section>

      {scores.buckets.length > 1 && (
        <section>
          <h2>Score spread</h2>
          <p className="muted">How many players finished in each range of points.</p>
          <div className="report-histogram" role="table" aria-label="Players per score range">
            {scores.buckets.map((b) => (
              <div key={b.from} className="report-bar-col" role="row">
                <span className="report-bar-count" role="cell">{b.count}</span>
                <div className="report-bar" style={{ height: `${(b.count / maxBucket) * 100}%` }} aria-hidden="true" />
                <span className="report-bar-label" role="rowheader">{b.from}–{b.to}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {eliminations.length > 0 && (
        <section>
          <h2>Eliminations</h2>
          <ul className="report-elims">
            {eliminations.map((e, i) => (
              <li key={i}>
                After question {e.afterQuestion}: {describeRule(e.rule)}. <strong>{e.eliminated}</strong> out, {e.remaining} left.
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Questions</h2>
        <p className="muted">In the order they were played. Players = everyone who could answer (late joiners and eliminated players aren't counted).</p>
        <ol className="report-questions">
          {questions.map((q) => (
            <li key={q.number} className="card report-question">
              <div className="report-q-head">
                <span className="report-q-num">{q.number}</span>
                <div>
                  {q.segment && <div className="muted report-q-seg">{q.segment}</div>}
                  <strong>{q.text}</strong>
                  {q.voided && <span className="badge report-flag">Voided</span>}
                  {q.fixed && <span className="badge report-flag">Answer fixed</span>}
                </div>
                <div className="report-q-rate" aria-label="Share of right answers">{q.voided ? "—" : `${pct(q.correct, q.players)}%`}</div>
              </div>
              <ul className="report-options">
                {q.options.map((o, k) => (
                  <li key={k} className={o.correct ? "right" : ""}>
                    <span className="report-opt-text">{OPTION_LETTERS[k]}. {o.text}{o.correct ? " ✔" : ""}</span>
                    <span className="report-opt-bar" aria-hidden="true"><span style={{ width: `${pct(o.count, q.players)}%` }} /></span>
                    <span className="report-opt-count">{o.count}</span>
                  </li>
                ))}
              </ul>
              <p className="muted report-q-foot">
                {q.correct} of {q.players} right · {q.players - q.answered} didn't answer · average {secs(q.avgMs)} of {q.timeLimitSec} s
                {q.avgCorrectMs !== null ? ` · right answers in ${secs(q.avgCorrectMs)}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}
