import { useEffect, useState } from "react";
import Field from "../components/Field";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { TopBar, SignInTerms } from "./Home";
import { api, getMyQuizzes, forgetMyQuiz, parseQuizLink, refreshMe, signInUrl, useMe, type MyQuiz } from "../lib";
import { createLocalQuiz, deleteLocalQuiz, listLocalQuizzes, saveLocalToAccount, type LocalQuizMeta } from "../localQuizzes";
import type { QuizSummary } from "../../../shared/types";
import { useT, type Messages } from "../i18n";

/** "My quizzes": the account's quizzes, quizzes kept on this device, and importing from this browser. */
export default function Create() {
  const t = useT();
  const c = t.create;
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
      const name = title.trim() || t.editor.untitled;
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
    if (!parsed || !parsed.key) return setError(c.badLink);
    navigate(`/edit/${parsed.id}#key=${encodeURIComponent(parsed.key)}`);
  }

  return (
    <div className="page">
      <TopBar />
      <h1 className="sr-only">{t.account.myQuizzes}</h1>
      <div className="stack" style={{ gap: 24 }}>
        <div className="card stack">
          <h2>{c.newQuiz}</h2>
          <div className="row">
            <Field label={c.quizTitle} style={{ flex: 1 }}>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} dir="auto" />
            </Field>
            {(!user || room > 0) && (
              <button className="primary" onClick={() => create(!user)} disabled={busy || !me}>{c.create}</button>
            )}
          </div>
          {me && !user && (
            <p className="muted flush">
              {c.deviceOnlyNote}
              {me.github && <> <a href={signInUrl()}>{c.signInGithub}</a> {c.signInWhy}</>}
            </p>
          )}
          {me?.github && !user && (
            <SignInTerms />
          )}
          {user && room === 0 && (
            <div className="row spread">
              <span className="muted">{c.atCap(user.quizLimit ?? 0)}</span>
              <button onClick={() => create(true)} disabled={busy}>{c.createOnDevice}</button>
            </div>
          )}
          {error && <div className="error" role="alert">{error}</div>}
        </div>

        {user && (remembered.length > 0 || locals.length > 0) && (
          <ImportCard remembered={remembered} locals={locals} room={room} onDone={reload} />
        )}

        {user && (
          <div className="card stack">
            <h2>
              {c.yours} <span className="muted">({user.quizLimit === null ? user.quizCount : c.countOf(user.quizCount, user.quizLimit)})</span>
            </h2>
            {mine === null && <p className="muted">{t.common.loading}</p>}
            {mine?.length === 0 && <p className="muted">{c.noneYet}</p>}
            {mine?.map((q) => (
              <div key={q.id} className="quiz-list-row">
                <span>
                  <strong dir="auto">{q.title}</strong> <span className="muted meta">{t.common.questions(q.questionCount)}{q.isPublic ? ` · ${publicLabel(t, q)}` : ""}</span>
                </span>
                <div className="row">
                  <Link className="btn" to={`/edit/${q.id}`} aria-label={c.actionOn(t.common.edit, q.title)}>{t.common.edit}</Link>
                  <Link className="btn" to={`/host/${q.id}`} aria-label={c.actionOn(t.common.host, q.title)}>{t.common.host}</Link>
                  <Link className="btn" to={`/reports?quiz=${q.id}`} aria-label={c.actionOn(t.account.reports, q.title)}>{t.account.reports}</Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {locals.length > 0 && (
          <div className="card stack">
            <h2>{t.hostSelect.device}</h2>
            <p className="muted flush">{c.deviceHelp}</p>
            {locals.map((q) => (
              <LocalRow key={q.id} q={q} canMove={!!user && room > 0} onChange={reload} />
            ))}
          </div>
        )}

        {remembered.length > 0 && (
          <div className="card stack">
            <h2>{c.beforeAccounts}</h2>
            <p className="muted flush">
              {c.remembers}{" "}
              {user ? c.addToKeep : c.signInToAdd}
            </p>
            {remembered.map((q) => (
              <RememberedRow key={q.id} q={q} canClaim={!!user && room > 0} onChange={reload} />
            ))}
          </div>
        )}

        <div className="card stack">
          <h2>{c.openEditLink}</h2>
          <p className="muted flush">{c.sharedWithYou}</p>
          <div className="row">
            <Field label={c.pasteEditLink} style={{ flex: 1 }}>
              <input value={pasted} onChange={(e) => setPasted(e.target.value)} />
            </Field>
            <button onClick={openPasted}>{t.hostSelect.open}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** "public", with where it stands in the review. */
export function publicLabel(t: Messages, q: QuizSummary) {
  const status = q.review?.status;
  return status === "approved" ? t.create.public : status === "rejected" ? t.create.publicRejected : t.create.publicWaiting;
}

function LocalRow({ q, canMove, onChange }: { q: LocalQuizMeta; canMove: boolean; onChange: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="quiz-list-row">
        <span>
          <strong dir="auto">{q.title}</strong> <span className="muted meta">{t.common.questions(q.questionCount)}</span>
        </span>
        <div className="row">
          <Link className="btn" to={`/edit/${q.id}`} aria-label={t.create.actionOn(t.common.edit, q.title)}>{t.common.edit}</Link>
          <Link className="btn" to={`/host/${q.id}`} aria-label={t.create.actionOn(t.common.host, q.title)}>{t.common.host}</Link>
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
              {busy || t.create.saveToAccount}
            </button>
          )}
          <button
            className="danger"
            disabled={!!busy}
            onClick={async () => {
              if (!confirm(t.create.deleteLocalConfirm(q.title))) return;
              await deleteLocalQuiz(q.id);
              onChange();
            }}
            aria-label={t.create.actionOn(t.common.delete, q.title)}
          >
            {t.common.delete}
          </button>
        </div>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}

function RememberedRow({ q, canClaim, onChange }: { q: MyQuiz; canClaim: boolean; onChange: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="quiz-list-row">
        <strong dir="auto">{q.title}</strong>
        <div className="row">
          <Link className="btn" to={`/edit/${q.id}#key=${encodeURIComponent(q.editKey)}`}>{t.common.edit}</Link>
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
              {t.create.addToAccount}
            </button>
          )}
          <button
            title={t.create.forgetHint}
            onClick={() => {
              forgetMyQuiz(q.id);
              onChange();
            }}
          >
            {t.create.forget}
          </button>
        </div>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}

type ImportItem = { kind: "remembered"; q: MyQuiz } | { kind: "local"; q: LocalQuizMeta };
const DISMISSED = "audquiz.importDismissed";

/** After signing in: pick which quizzes this browser has to put into the account (up to its cap). */
function ImportCard({ remembered, locals, room, onDone }: { remembered: MyQuiz[]; locals: LocalQuizMeta[]; room: number; onDone: () => void }) {
  const t = useT();
  const c = t.create;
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
      setProgress(c.adding(item.q.title));
      try {
        if (item.kind === "remembered") {
          await api.claimQuiz(item.q.id, item.q.editKey);
          forgetMyQuiz(item.q.id);
        } else {
          await saveLocalToAccount(item.q.id, (p) => setProgress(`"${item.q.title}": ${p}`));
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
      <h2>{c.importTitle}</h2>
      <p className="muted flush">
        {room === Infinity ? c.importPick : room === 0 ? c.importFull : c.importRoom(room)}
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
              <strong dir="auto">{i.q.title}</strong> <span className="muted">— {i.kind === "local" ? c.onDeviceShort : c.beforeAccountsShort}</span>
            </span>
          </label>
        ))}
      </div>
      {errors.map((e) => <div key={e} className="error" role="alert">{e}</div>)}
      <div className="row">
        <button className="primary" disabled={!!progress || picked.size === 0} onClick={run}>
          {progress || c.addN(picked.size)}
        </button>
        <button
          disabled={!!progress}
          onClick={() => {
            localStorage.setItem(DISMISSED, signature);
            setHidden(true);
          }}
        >
          {c.notNow}
        </button>
      </div>
    </div>
  );
}
