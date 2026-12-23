// A game's report (anonymous: no player names): score spread, each question, eliminations.
// Used for saved reports and for the print-only report of a device-only quiz.
import CodeText from "./CodeText";
import type { GameReportData, QuizMode } from "../../../shared/types";
import { OPTION_LETTERS } from "../lib";
import { ruleText, useLang, useT } from "../i18n";

const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

export function ReportView({ quizTitle, mode, playedAt, data }: { quizTitle: string; mode: QuizMode; playedAt: string; data: GameReportData }) {
  const t = useT();
  const r = t.report;
  const lang = useLang();
  const secs = (ms: number | null) => (ms === null ? "—" : t.common.seconds(Number((ms / 1000).toFixed(1))));
  const { scores, questions, eliminations } = data;
  const counted = questions.filter((q) => !q.voided);
  const players = counted.reduce((n, q) => n + q.players, 0);
  const right = counted.reduce((n, q) => n + q.correct, 0);
  const maxBucket = Math.max(1, ...scores.buckets.map((b) => b.count));
  return (
    <article className="report">
      <div className="report-summary">
      <header className="report-head">
        <h1 dir="auto">{quizTitle}</h1>
        <p className="muted">
          {new Date(playedAt).toLocaleString(lang, { dateStyle: "full", timeStyle: "short" })} · {t.common.players(scores.players)} ·{" "}
          {t.common.questions(questions.length)}{mode === "battle_royale" ? ` · ${t.host.battleRoyale}` : ""}
        </p>
      </header>

      <section className="report-cards" aria-label={r.summary}>
        <div className="card"><span className="report-big">{players ? `${pct(right, players)}%` : "—"}</span><span className="muted">{r.rightAnswers}</span></div>
        <div className="card"><span className="report-big">{scores.average}</span><span className="muted">{r.average}</span></div>
        <div className="card"><span className="report-big">{scores.median}</span><span className="muted">{r.median}</span></div>
        <div className="card"><span className="report-big">{scores.top}</span><span className="muted">{r.top}</span></div>
      </section>

      {scores.buckets.length > 1 && (
        <section>
          <h2>{r.spread}</h2>
          <p className="muted">{r.spreadHelp}</p>
          <div className="report-histogram" aria-hidden="true">
            {scores.buckets.map((b) => (
              <div key={b.from} className="report-bar-col">
                <span className="report-bar-count">{b.count}</span>
                <div className="report-bar" style={{ height: `${(b.count / maxBucket) * 100}%` }} />
                <span className="report-bar-label"><bdi>{b.from}–{b.to}</bdi></span>
              </div>
            ))}
          </div>
          {/* The same numbers as a table, for screen readers. */}
          <table className="sr-only">
            <caption>{r.spreadTable}</caption>
            <thead><tr><th scope="col">{r.points}</th><th scope="col">{r.playersCol}</th></tr></thead>
            <tbody>{scores.buckets.map((b) => <tr key={b.from}><td>{b.from}–{b.to}</td><td>{b.count}</td></tr>)}</tbody>
          </table>
        </section>
      )}

      {eliminations.length > 0 && (
        <section>
          <h2>{r.eliminations}</h2>
          <ul className="report-elims">
            {eliminations.map((e, i) => (
              <li key={i}>
                {r.elimLine(e.afterQuestion, ruleText(t, e.rule), e.eliminated, e.remaining)}
              </li>
            ))}
          </ul>
        </section>
      )}

      </div>

      <section className="report-main">
        <h2>{r.questions}</h2>
        <p className="muted">{r.questionsHelp}</p>
        <ol className="report-questions">
          {questions.map((q) => (
            <li key={q.number} className="card report-question">
              <div className="report-q-head">
                <span className="report-q-num">{q.number}</span>
                <div>
                  {q.segment && <div className="muted report-q-seg" dir="auto">{q.segment}</div>}
                  <strong dir="auto"><CodeText text={q.text} /></strong>
                  {q.voided && <span className="badge report-flag">{r.voided}</span>}
                  {q.fixed && <span className="badge report-flag">{r.fixed}</span>}
                  {q.selectAll && <span className="badge report-flag">{r.selectAll}</span>}
                  {q.selectAll && !q.voided && !q.options.some((o) => o.correct) && <div className="muted">{r.noneCorrect}</div>}
                </div>
                <div className="report-q-rate"><span className="sr-only">{r.rightAnswers}: </span>{q.voided ? "—" : `${pct(q.correct, q.players)}%`}</div>
              </div>
              <ul className="report-options">
                {q.options.map((o, k) => (
                  <li key={k} className={o.correct ? "right" : ""}>
                    <span className="report-opt-text" dir="auto">{OPTION_LETTERS[k]}. <CodeText text={o.text || t.play.pictureAnswer(OPTION_LETTERS[k])} />{o.correct ? <> <span aria-hidden="true">✔</span><span className="sr-only">({t.stage.correct})</span></> : ""}</span>
                    <span className="report-opt-bar" aria-hidden="true"><span style={{ width: `${pct(o.count, q.players)}%` }} /></span>
                    <span className="report-opt-count">{o.count}<span className="sr-only"> {r.picked}</span></span>
                  </li>
                ))}
              </ul>
              <p className="muted report-q-foot">
                {r.qFoot(q.correct, q.players, q.players - q.answered, secs(q.avgMs), q.timeLimitSec)}
                {q.avgCorrectMs !== null ? ` · ${r.rightIn(secs(q.avgCorrectMs))}` : ""}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}
