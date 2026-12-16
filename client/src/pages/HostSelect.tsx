import { useEffect, useState } from "react";
import Field from "../components/Field";
import QuizCard from "../components/QuizCard";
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
      <div className="stack" style={{ gap: 24 }}>
        <h1 className="page-title">{t.home.host}</h1>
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

        {mine.length > 0 && <HostSection title={hs.yours} quizzes={mine} />}
        {locals.length > 0 && <HostSection title={hs.device} quizzes={locals} />}
        <HostSection title={hs.public} quizzes={publicQuizzes ?? []}>
          {publicQuizzes === null && !error && <p className="muted">{t.common.loading}</p>}
          {publicQuizzes?.length === 0 && <p className="muted">{hs.noPublic}</p>}
        </HostSection>
      </div>
    </div>
  );
}

type Hostable = { id: string; title: string; questionCount: number; description?: string };

/** One group of quizzes to run a game from: the only action is Host. */
function HostSection({ title, quizzes, children }: { title: string; quizzes: Hostable[]; children?: React.ReactNode }) {
  const t = useT();
  return (
    <section className="stack">
      <h2 className="section-head">{title}</h2>
      {children}
      <div className="quiz-grid">
        {quizzes.map((q) => (
          <QuizCard key={q.id} title={q.title} meta={t.common.questions(q.questionCount)} description={q.description}>
            <Link className="btn primary" to={`/host/${q.id}`} aria-label={t.create.actionOn(t.common.host, q.title)}>{t.common.host}</Link>
          </QuizCard>
        ))}
      </div>
    </section>
  );
}
