// Saved game results: every report this account may see (or one quiz's, with its hardest questions),
// and one report, printable. Reports hold no player names and are deleted after 90 days.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { TopBar } from "./Home";
import { ReportView } from "../components/ReportView";
import { api, signInUrl, useMe } from "../lib";
import { REPORT_RETENTION_DAYS, type GameReport, type QuizReports, type ReportSummary } from "../../../shared/types";

function SignInFirst() {
  const me = useMe();
  return (
    <div className="card">
      Reports are kept in your account. {me?.github ? <a href={signInUrl()}>Sign in with GitHub</a> : "Sign in"} to see the results of games you hosted.
    </div>
  );
}

function ReportRow({ r }: { r: ReportSummary }) {
  return (
    <li className="quiz-list-row card">
      <div>
        <Link to={`/reports/${r.id}`}><strong>{r.quizTitle}</strong></Link>{" "}
        <span className="muted meta">
          {new Date(r.playedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} · {r.playerCount} {r.playerCount === 1 ? "player" : "players"} ·{" "}
          {r.questionCount} questions{r.correctRate !== null ? ` · ${Math.round(r.correctRate * 100)}% right` : ""}
          {r.hostedByYou ? "" : " · hosted by someone else"}
        </span>
      </div>
      <Link className="btn" to={`/reports/${r.id}`}>View</Link>
    </li>
  );
}

/** /reports, or /reports?quiz=<id> for one quiz. */
export function ReportsList() {
  const me = useMe();
  const [params] = useSearchParams();
  const quizId = params.get("quiz");
  const [all, setAll] = useState<ReportSummary[] | null>(null);
  const [forQuiz, setForQuiz] = useState<QuizReports | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!me?.user) return;
    setError("");
    if (quizId) api.quizReports(quizId).then(setForQuiz, (e) => setError(e.message));
    else api.reports().then(setAll, (e) => setError(e.message));
  }, [me?.user?.login, quizId]);

  const list = quizId ? forQuiz?.reports : all;
  const title = quizId ? (list?.[0]?.quizTitle ? `Reports: ${list[0].quizTitle}` : "Reports for this quiz") : "Reports";
  return (
    <div className="page">
      <TopBar />
      <h1>{title}</h1>
      <p className="muted">
        Results of finished games hosted while signed in, and of games others played with your quizzes. No player names are kept; reports are deleted {REPORT_RETENTION_DAYS} days after the game.
        {quizId && <> <Link to="/reports">All reports</Link></>}
      </p>
      {!me ? <p className="muted">Loading…</p> : !me.user ? <SignInFirst /> : error ? <p className="error">{error}</p> : !list ? <p className="muted">Loading…</p> : (
        <>
          {quizId && forQuiz && forQuiz.hardest.length > 0 && (
            <section className="card stack">
              <h2>Hardest questions</h2>
              <p className="muted flush">Across these games, fewest right answers first.</p>
              <ol className="report-hardest">
                {forQuiz.hardest.map((h) => (
                  <li key={h.text}>
                    {h.text} <span className="muted">— {Math.round((h.correct / h.players) * 100)}% right ({h.correct} of {h.players}, {h.games} {h.games === 1 ? "game" : "games"})</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {list.length === 0 ? (
            <p className="muted">No reports yet. When a game you host reaches the final results, its report appears here.</p>
          ) : (
            <ul className="stack report-list">{list.map((r) => <ReportRow key={r.id} r={r} />)}</ul>
          )}
        </>
      )}
    </div>
  );
}

/** /reports/:id */
export function ReportPage() {
  const { id = "" } = useParams();
  const me = useMe();
  const navigate = useNavigate();
  const [report, setReport] = useState<GameReport | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!me?.user) return;
    api.report(id).then(setReport, (e) => setError(e.message));
  }, [id, me?.user?.login]);

  const remove = async () => {
    if (!confirm("Delete this report? This can't be undone.")) return;
    try {
      await api.deleteReport(id);
      navigate(report?.quizId ? `/reports?quiz=${report.quizId}` : "/reports");
    } catch (e: any) {
      setError(e.message);
    }
  };

  return (
    <div className="page report-page">
      <TopBar />
      {!me ? <p className="muted">Loading…</p> : !me.user ? <SignInFirst /> : error ? <p className="error">{error}</p> : !report ? <p className="muted">Loading…</p> : (
        <>
          <div className="row spread no-print">
            <Link to={report.quizId ? `/reports?quiz=${report.quizId}` : "/reports"}>← {report.quizId ? "This quiz's reports" : "All reports"}</Link>
            <div className="row">
              <span className="muted">Deleted on {new Date(report.expiresAt).toLocaleDateString()}</span>
              <button className="primary" onClick={() => window.print()}>🖨 Print or save as PDF</button>
              <button className="danger" onClick={remove}>Delete</button>
            </div>
          </div>
          <ReportView quizTitle={report.quizTitle} mode={report.mode} playedAt={report.playedAt} data={report.data} />
        </>
      )}
    </div>
  );
}
