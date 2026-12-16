// Saved game results: every report this account may see (or one quiz's, with its hardest questions),
// and one report, printable. Reports hold no player names and are deleted after 90 days.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { TopBar } from "./Home";
import { ReportView } from "../components/ReportView";
import { api, signInUrl, useMe } from "../lib";
import { REPORT_RETENTION_DAYS, type GameReport, type QuizReports, type ReportSummary } from "../../../shared/types";
import { useLang, useT } from "../i18n";

function SignInFirst() {
  const me = useMe();
  const r = useT().report;
  return (
    <div className="card">
      {r.signInFirst} {me?.github ? <a href={signInUrl()}>{r.signInLink}</a> : r.signIn} {r.signInAfter}
    </div>
  );
}

function ReportRow({ r }: { r: ReportSummary }) {
  const t = useT();
  const lang = useLang();
  return (
    <li className="quiz-list-row">
      <div>
        <Link to={`/reports/${r.id}`}><strong>{new Date(r.playedAt).toLocaleString(lang, { dateStyle: "medium", timeStyle: "short" })}</strong></Link>{" "}
        <span className="muted meta">
          {t.report.rowMeta(t.common.players(r.playerCount), t.common.questions(r.questionCount), r.correctRate === null ? null : Math.round(r.correctRate * 100), !r.hostedByYou)}
        </span>
      </div>
      <Link className="btn" to={`/reports/${r.id}`} aria-label={t.report.viewOf(r.quizTitle)}>{t.report.view}</Link>
    </li>
  );
}

/** Games of one quiz together, newest first; a deleted quiz's games go by its title. */
function groupByQuiz(list: ReportSummary[]) {
  const groups = new Map<string, ReportSummary[]>();
  for (const r of list) {
    const key = r.quizId ?? `title:${r.quizTitle}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups];
}

/** /reports, or /reports?quiz=<id> for one quiz. */
export function ReportsList() {
  const t = useT();
  const rt = t.report;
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
  const title = quizId ? (list?.[0]?.quizTitle ? rt.forQuiz(list[0].quizTitle) : rt.forThisQuiz) : rt.title;
  return (
    <div className="page">
      <TopBar />
      <h1 dir="auto">{title}</h1>
      <p className="muted">
        {rt.intro(REPORT_RETENTION_DAYS)}
        {quizId && <> <Link to="/reports">{rt.allReports}</Link></>}
      </p>
      {!me ? <p className="muted">{t.common.loading}</p> : !me.user ? <SignInFirst /> : error ? <p className="error" role="alert">{error}</p> : !list ? <p className="muted">{t.common.loading}</p> : (
        <>
          {quizId && forQuiz && forQuiz.hardest.length > 0 && (
            <section className="card stack">
              <h2>{rt.hardest}</h2>
              <p className="muted flush">{rt.hardestHelp}</p>
              <ol className="report-hardest">
                {forQuiz.hardest.map((h) => (
                  <li key={h.text}>
                    <bdi>{h.text}</bdi> <span className="muted">— {rt.hardestLine(Math.round((h.correct / h.players) * 100), h.correct, h.players, h.games)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {list.length === 0 ? (
            <p className="muted">{rt.none}</p>
          ) : (
            groupByQuiz(list).map(([key, games]) => (
              <section key={key} className="card report-group">
                <h2 dir="auto">{games[0].quizTitle}</h2>
                <ul className="report-list" data-reveal="">{games.map((r) => <ReportRow key={r.id} r={r} />)}</ul>
              </section>
            ))
          )}
        </>
      )}
    </div>
  );
}

/** /reports/:id */
export function ReportPage() {
  const t = useT();
  const rt = t.report;
  const lang = useLang();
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
    if (!confirm(rt.deleteConfirm)) return;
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
      {!me ? <p className="muted">{t.common.loading}</p> : !me.user ? <SignInFirst /> : error ? <p className="error" role="alert">{error}</p> : !report ? <p className="muted">{t.common.loading}</p> : (
        <>
          <div className="row spread no-print">
            <Link to={report.quizId ? `/reports?quiz=${report.quizId}` : "/reports"}>{report.quizId ? rt.backQuiz : rt.backAll}</Link>
            <div className="row">
              <span className="muted">{rt.deletedOn(new Date(report.expiresAt).toLocaleDateString(lang))}</span>
              <button className="primary" onClick={() => window.print()}>{rt.print}</button>
              <button className="danger" onClick={remove}>{t.common.delete}</button>
            </div>
          </div>
          <ReportView quizTitle={report.quizTitle} mode={report.mode} playedAt={report.playedAt} data={report.data} />
        </>
      )}
    </div>
  );
}
