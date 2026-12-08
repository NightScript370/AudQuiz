import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { TopBar } from "./Home";
import { api, getMyQuizzes, saveMyQuiz, forgetMyQuiz, parseQuizLink } from "../lib";

export default function Create() {
  const navigate = useNavigate();
  const [mine, setMine] = useState(getMyQuizzes());
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pasted, setPasted] = useState("");

  async function create() {
    setBusy(true);
    setError("");
    try {
      const q = await api.createQuiz(title || "Untitled quiz");
      saveMyQuiz({ id: q.id, title: q.title, editKey: q.editKey, hostKey: q.hostKey });
      navigate(`/edit/${q.id}#key=${encodeURIComponent(q.editKey)}`);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }

  function openPasted() {
    const parsed = parseQuizLink(pasted);
    if (!parsed || !parsed.key) return setError("That doesn't look like an edit link.");
    navigate(`/edit/${parsed.id}#key=${encodeURIComponent(parsed.key)}`);
  }

  return (
    <div className="page">
      <TopBar />
      <div className="stack" style={{ gap: 24 }}>
        <div className="card stack">
          <h2>New quiz</h2>
          <div className="row">
            <input placeholder="Quiz title" value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 1 }} maxLength={200} />
            <button className="primary" onClick={create} disabled={busy}>Create</button>
          </div>
          {error && <div className="error">{error}</div>}
        </div>

        <div className="card stack">
          <h2>Your quizzes on this browser</h2>
          <p className="muted" style={{ margin: 0 }}>
            There are no accounts yet. Quizzes you create are remembered by this browser; keep the edit link to open them anywhere else.
          </p>
          {mine.length === 0 && <p className="muted">None yet.</p>}
          {mine.map((q) => (
            <div key={q.id} className="row" style={{ justifyContent: "space-between" }}>
              <strong>{q.title}</strong>
              <div className="row">
                <Link className="btn" to={`/edit/${q.id}#key=${encodeURIComponent(q.editKey)}`}>Edit</Link>
                <Link className="btn" to={`/host/${q.id}#key=${encodeURIComponent(q.hostKey)}`}>Host</Link>
                <button
                  title="Remove from this list (does not delete the quiz)"
                  onClick={() => {
                    forgetMyQuiz(q.id);
                    setMine(getMyQuizzes());
                  }}
                >
                  Forget
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="card stack">
          <h2>Open with an edit link</h2>
          <div className="row">
            <input placeholder="Paste an edit link" value={pasted} onChange={(e) => setPasted(e.target.value)} style={{ flex: 1 }} />
            <button onClick={openPasted}>Open</button>
          </div>
        </div>
      </div>
    </div>
  );
}
