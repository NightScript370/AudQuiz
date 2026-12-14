import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { TopBar } from "./Home";
import { api, parseQuizLink, useMe } from "../lib";
import { listLocalQuizzes, type LocalQuizMeta } from "../localQuizzes";
import type { QuizSummary } from "../../../shared/types";

export default function HostSelect() {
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
    if (!parsed) return setError("That doesn't look like a host link.");
    navigate(`/host/${parsed.id}${parsed.key ? `#key=${encodeURIComponent(parsed.key)}` : ""}`);
  }

  return (
    <div className="page">
      <TopBar />
      <div className="stack" style={{ gap: 24 }}>
        <div className="card stack">
          <h2>Host a private quiz</h2>
          <div className="row">
            <input placeholder="Paste the quiz's host link" value={pasted} onChange={(e) => setPasted(e.target.value)} style={{ flex: 1 }} />
            <button className="primary" onClick={openPasted}>Open</button>
          </div>
          {error && <div className="error">{error}</div>}
        </div>

        {mine.length > 0 && (
          <div className="stack">
            <h2>Your quizzes</h2>
            <div className="grid-cards">
              {mine.map((q) => (
                <Link key={q.id} className="card" style={{ textDecoration: "none", color: "inherit" }} to={`/host/${q.id}`}>
                  <h3>{q.title}</h3>
                  <span className="muted">{q.questionCount} question{q.questionCount === 1 ? "" : "s"} · Host →</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        {locals.length > 0 && (
          <div className="stack">
            <h2>On this device only</h2>
            <div className="grid-cards">
              {locals.map((q) => (
                <Link key={q.id} className="card" style={{ textDecoration: "none", color: "inherit" }} to={`/host/${q.id}`}>
                  <h3>{q.title}</h3>
                  <span className="muted">{q.questionCount} question{q.questionCount === 1 ? "" : "s"} · Host →</span>
                </Link>
              ))}
            </div>
          </div>
        )}

        <div className="stack">
          <h2>Public quizzes</h2>
          {publicQuizzes === null && !error && <p className="muted">Loading…</p>}
          {publicQuizzes?.length === 0 && <p className="muted">No public quizzes yet.</p>}
          <div className="grid-cards">
            {publicQuizzes?.map((q) => (
              <Link key={q.id} className="card" style={{ textDecoration: "none", color: "inherit" }} to={`/host/${q.id}`}>
                <h3>{q.title}</h3>
                {q.description && <p className="muted">{q.description}</p>}
                <span className="muted">{q.questionCount} question{q.questionCount === 1 ? "" : "s"}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
