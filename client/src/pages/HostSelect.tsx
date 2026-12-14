import { useEffect, useState } from "react";
import Field from "../components/Field";
import { Link, useNavigate } from "react-router-dom";
import { TopBar } from "./Home";
import { api, parseQuizLink, useMe } from "../lib";
import { listLocalQuizzes, type LocalQuizMeta } from "../localQuizzes";
import type { QuizSummary } from "../../../shared/types";
import { useT } from "../i18n";

export default function HostSelect() {
  const t = useT();
  const hs = t.hostSelect;
  const navigate = useNavigate();
  const [publicQuizzes, setPublicQuizzes] = useState<QuizSummary[] | null>(null);
  const [error, setError] = useState("");
  const [pasted, setPasted] = useState("");
  const me = useMe();
  const [mine, setMine] = useState<QuizSummary[]>([]);
  const [locals, setLocals] = useState<LocalQuizMeta[]>([]);

  useEffect(() => {
    api.publicQuizzes().then(setPublicQuizzes).catch((e) => setError(e.message));
    listLocalQuizzes().then(setLocals);
  }, []);
  useEffect(() => {
    if (me?.user) api.myQuizzes().then(setMine).catch(() => {});
    else setMine([]);
  }, [me?.user?.login]);

  function openPasted() {
    const parsed = parseQuizLink(pasted);
    if (!parsed) return setError(hs.badLink);
    navigate(`/host/${parsed.id}${parsed.key ? `#key=${encodeURIComponent(parsed.key)}` : ""}`);
  }

  return (
    <div className="page">
      <TopBar />
      <h1 className="sr-only">{t.home.host}</h1>
      <div className="stack" style={{ gap: 24 }}>
        <div className="card stack">
          <h2>{hs.private}</h2>
          <div className="row">
            <Field label={hs.pasteLink} style={{ flex: 1 }}>
              <input value={pasted} onChange={(e) => setPasted(e.target.value)} />
            </Field>
            <button className="primary" onClick={openPasted}>{hs.open}</button>
          </div>
          {error && <div className="error" role="alert">{error}</div>}
        </div>

        {mine.length > 0 && (
          <div className="stack">
            <h2>{hs.yours}</h2>
            <div className="grid-cards">
              {mine.map((q) => (
                <Link key={q.id} className="card" style={{ textDecoration: "none", color: "inherit" }} to={`/host/${q.id}`}>
                  <h3 dir="auto">{q.title}</h3>
                  <span className="muted">{t.common.questions(q.questionCount)} · {hs.hostArrow}</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {locals.length > 0 && (
          <div className="stack">
            <h2>{hs.device}</h2>
            <div className="grid-cards">
              {locals.map((q) => (
                <Link key={q.id} className="card" style={{ textDecoration: "none", color: "inherit" }} to={`/host/${q.id}`}>
                  <h3 dir="auto">{q.title}</h3>
                  <span className="muted">{t.common.questions(q.questionCount)} · {hs.hostArrow}</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        <div className="stack">
          <h2>{hs.public}</h2>
          {publicQuizzes === null && !error && <p className="muted">{t.common.loading}</p>}
          {publicQuizzes?.length === 0 && <p className="muted">{hs.noPublic}</p>}
          <div className="grid-cards">
            {publicQuizzes?.map((q) => (
              <Link key={q.id} className="card" style={{ textDecoration: "none", color: "inherit" }} to={`/host/${q.id}`}>
                <h3 dir="auto">{q.title}</h3>
                {q.description && <p className="muted" dir="auto">{q.description}</p>}
                <span className="muted">{t.common.questions(q.questionCount)}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
