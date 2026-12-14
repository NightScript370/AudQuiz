import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { TopBar, SignInTerms } from "./Home";
import { api, getMyQuizzes, forgetMyQuiz, parseQuizLink, refreshMe, signInUrl, useMe, type MyQuiz } from "../lib";
import { createLocalQuiz, deleteLocalQuiz, listLocalQuizzes, saveLocalToAccount, type LocalQuizMeta } from "../localQuizzes";
import type { QuizSummary } from "../../../shared/types";

const plural = (n: number, word: string) => `${n} ${n === 1 ? word : word.endsWith("quiz") ? `${word}zes` : `${word}s`}`;

/** "My quizzes": the account's quizzes, quizzes kept on this device, and importing from this browser. */
export default function Create() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const me = useMe();
  const user = me?.user ?? null;
  const [mine, setMine] = useState<QuizSummary[] | null>(null);
  const [locals, setLocals] = useState<LocalQuizMeta[]>([]);
  const [remembered, setRemembered] = useState<MyQuiz[]>(getMyQuizzes());
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(params.get("signin") ?? "");
  const [pasted, setPasted] = useState("");

  const reload = async () => {
    setLocals(await listLocalQuizzes());
    setRemembered(getMyQuizzes());
    if (user) setMine(await api.myQuizzes().catch(() => []));
  };
  useEffect(() => {
    reload();
  }, [user?.login]);
  useEffect(() => {
    if (params.has("signin")) setParams({}, { replace: true });
  }, []);

  const room = user ? (user.quizLimit === null ? Infinity : Math.max(0, user.quizLimit - user.quizCount)) : 0;

  async function create(onDevice: boolean) {
    setBusy(true);
    setError("");
    try {
      const name = title.trim() || "Untitled quiz";
      if (onDevice) {
        navigate(`/edit/${await createLocalQuiz(name)}`);
      } else {
        const q = await api.createQuiz(name);
        refreshMe();
        navigate(`/edit/${q.id}`);
      }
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
            {(!user || room > 0) && (
              <button className="primary" onClick={() => create(!user)} disabled={busy || !me}>Create</button>
            )}
          </div>
          {me && !user && (
            <p className="muted flush">
              Without an account, a new quiz is kept on this device only.
              {me.github && <> <a href={signInUrl()}>Sign in with GitHub</a> to keep quizzes online, open them anywhere and share them.</>}
            </p>
          )}
          {me?.github && !user && (
            <SignInTerms />
          )}
          {user && room === 0 && (
            <div className="row spread">
              <span className="muted">Your account keeps {user.quizLimit} quizzes, the most it can. Delete one, or make this one on this device only.</span>
              <button onClick={() => create(true)} disabled={busy}>Create on this device</button>
            </div>
          )}
          {error && <div className="error">{error}</div>}
        </div>

        {user && (remembered.length > 0 || locals.length > 0) && (
          <ImportCard remembered={remembered} locals={locals} room={room} onDone={reload} />
        )}

        {user && (
          <div className="card stack">
            <h2>
              Your quizzes <span className="muted">({user.quizLimit === null ? user.quizCount : `${user.quizCount} of ${user.quizLimit}`})</span>
            </h2>
            {mine === null && <p className="muted">Loading…</p>}
            {mine?.length === 0 && <p className="muted">None yet.</p>}
            {mine?.map((q) => (
              <div key={q.id} className="quiz-list-row">
                <span>
                  <strong>{q.title}</strong> <span className="muted meta">{plural(q.questionCount, "question")}{q.isPublic ? ` · ${publicLabel(q)}` : ""}</span>
                </span>
                <div className="row">
                  <Link className="btn" to={`/edit/${q.id}`}>Edit</Link>
                  <Link className="btn" to={`/host/${q.id}`}>Host</Link>
                  <Link className="btn" to={`/reports?quiz=${q.id}`}>Reports</Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {locals.length > 0 && (
          <div className="card stack">
            <h2>On this device only</h2>
            <p className="muted flush">Kept in this browser and nowhere else. Clearing this browser's site data deletes them.</p>
            {locals.map((q) => (
              <LocalRow key={q.id} q={q} canMove={!!user && room > 0} onChange={reload} />
            ))}
          </div>
        )}

        {remembered.length > 0 && (
          <div className="card stack">
            <h2>Made before accounts</h2>
            <p className="muted flush">
              This browser remembers these quizzes' edit links.{" "}
              {user ? "Add them to your account to keep them." : "Sign in to add them to your account."}
            </p>
            {remembered.map((q) => (
              <RememberedRow key={q.id} q={q} canClaim={!!user && room > 0} onChange={reload} />
            ))}
          </div>
        )}

        <div className="card stack">
          <h2>Open with an edit link</h2>
          <p className="muted flush">For a quiz someone shared with you.</p>
          <div className="row">
            <input placeholder="Paste an edit link" value={pasted} onChange={(e) => setPasted(e.target.value)} style={{ flex: 1 }} />
            <button onClick={openPasted}>Open</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** "public", with where it stands in the review. */
function publicLabel(q: QuizSummary) {
  const status = q.review?.status;
  return status === "approved" ? "public" : status === "rejected" ? "public: not approved" : "public: waiting for approval";
}

function LocalRow({ q, canMove, onChange }: { q: LocalQuizMeta; canMove: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="quiz-list-row">
        <span>
          <strong>{q.title}</strong> <span className="muted meta">{plural(q.questionCount, "question")}</span>
        </span>
        <div className="row">
          <Link className="btn" to={`/edit/${q.id}`}>Edit</Link>
          <Link className="btn" to={`/host/${q.id}`}>Host</Link>
          {canMove && (
            <button
              disabled={!!busy}
              onClick={async () => {
                setError("");
                try {
                  await saveLocalToAccount(q.id, setBusy);
                  await refreshMe();
                  onChange();
                } catch (e: any) {
                  setError(e.message);
                } finally {
                  setBusy("");
                }
              }}
            >
              {busy || "Save to my account"}
            </button>
          )}
          <button
            className="danger"
            disabled={!!busy}
            onClick={async () => {
              if (!confirm(`Delete "${q.title}" from this device? This cannot be undone.`)) return;
              await deleteLocalQuiz(q.id);
              onChange();
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
    </div>
  );
}

function RememberedRow({ q, canClaim, onChange }: { q: MyQuiz; canClaim: boolean; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="quiz-list-row">
        <strong>{q.title}</strong>
        <div className="row">
          <Link className="btn" to={`/edit/${q.id}#key=${encodeURIComponent(q.editKey)}`}>Edit</Link>
          {canClaim && (
            <button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await api.claimQuiz(q.id, q.editKey);
                  forgetMyQuiz(q.id);
                  await refreshMe();
                  onChange();
                } catch (e: any) {
                  setError(e.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Add to my account
            </button>
          )}
          <button
            title="Remove from this list (does not delete the quiz)"
            onClick={() => {
              forgetMyQuiz(q.id);
              onChange();
            }}
          >
            Forget
          </button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
    </div>
  );
}

type ImportItem = { kind: "remembered"; q: MyQuiz } | { kind: "local"; q: LocalQuizMeta };
const DISMISSED = "audquiz.importDismissed";

/** After signing in: pick which quizzes this browser has to put into the account (up to its cap). */
function ImportCard({ remembered, locals, room, onDone }: { remembered: MyQuiz[]; locals: LocalQuizMeta[]; room: number; onDone: () => void }) {
  const items: ImportItem[] = [...remembered.map((q) => ({ kind: "remembered" as const, q })), ...locals.map((q) => ({ kind: "local" as const, q }))];
  const signature = items.map((i) => i.q.id).sort().join(",");
  const [hidden, setHidden] = useState(() => localStorage.getItem(DISMISSED) === signature);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(items.slice(0, room).map((i) => i.q.id)));
  const [progress, setProgress] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  if (hidden) return null;

  async function run() {
    const errs: string[] = [];
    for (const item of items.filter((i) => picked.has(i.q.id))) {
      setProgress(`Adding "${item.q.title}"…`);
      try {
        if (item.kind === "remembered") {
          await api.claimQuiz(item.q.id, item.q.editKey);
          forgetMyQuiz(item.q.id);
        } else {
          await saveLocalToAccount(item.q.id, (t) => setProgress(`"${item.q.title}": ${t}`));
        }
      } catch (e: any) {
        errs.push(`"${item.q.title}": ${e.message}`);
      }
    }
    setProgress("");
    setErrors(errs);
    setPicked(new Set());
    await refreshMe();
    onDone();
  }

  const toggle = (id: string, on: boolean) =>
    setPicked((p) => {
      const n = new Set(p);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  return (
    <div className="card stack">
      <h2>Add this browser's quizzes to your account</h2>
      <p className="muted flush">
        {room === Infinity
          ? "Pick the ones to keep in your account."
          : room === 0
            ? "Your account is full. Delete a quiz there to make room."
            : `Your account has room for ${plural(room, "more quiz")}. Pick which ones to add; the rest stay where they are.`}
      </p>
      <div className="import-list">
        {items.map((i) => (
          <label key={i.q.id} className="check">
            <input
              type="checkbox"
              checked={picked.has(i.q.id)}
              disabled={!!progress || (!picked.has(i.q.id) && picked.size >= room)}
              onChange={(e) => toggle(i.q.id, e.target.checked)}
            />
            <span>
              <strong>{i.q.title}</strong> <span className="muted">— {i.kind === "local" ? "on this device only" : "made before accounts"}</span>
            </span>
          </label>
        ))}
      </div>
      {errors.map((e) => <div key={e} className="error">{e}</div>)}
      <div className="row">
        <button className="primary" disabled={!!progress || picked.size === 0} onClick={run}>
          {progress || `Add ${plural(picked.size, "quiz")}`}
        </button>
        <button
          disabled={!!progress}
          onClick={() => {
            localStorage.setItem(DISMISSED, signature);
            setHidden(true);
          }}
        >
          Not now
        </button>
      </div>
    </div>
  );
}
