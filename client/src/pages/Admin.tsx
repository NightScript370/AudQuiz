import CodeText from "../components/CodeText";
import { useEffect, useState } from "react";
import MascotModel from "../components/MascotModel";
import { Link } from "react-router-dom";
import { TopBar, megabytes } from "./Home";
import { api, useMe, type AdminQuizPayload, type AdminUserPatch, type AdminMediaLookup } from "../lib";
import { mascotLines, scriptLines, type AdminQuizRow, type AdminUsersResponse, type AdminUserRow, type AdminStatus, type FinaleMoment, type MascotMoment, type MascotOverride, type ReviewStatus } from "../../../shared/types";
import Field from "../components/Field";

type Tab = ReviewStatus | "files" | "accounts" | "status";
const TABS: { id: Tab; label: string }[] = [
  { id: "pending", label: "Waiting for approval" },
  { id: "approved", label: "Listed" },
  { id: "rejected", label: "Not approved" },
  { id: "files", label: "Files" },
  { id: "accounts", label: "Accounts" },
  { id: "status", label: "Status" },
];

/** Admins only: approve public quizzes, and set each account's limits. */
export default function Admin() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>("pending");

  if (!me) return <div className="page"><TopBar /><p className="muted">Loading…</p></div>;
  if (!me.user?.isAdmin) {
    return (
      <div className="page">
        <TopBar />
        <div className="card">This page is for admins only. <Link to="/">Back home</Link></div>
      </div>
    );
  }
  return (
    <div className="page admin-page ltr-page" lang="en" dir="ltr">
      <TopBar />
      <h1>Admin</h1>
      <nav className="tabs" role="tablist" data-reveal="">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
      {tab === "status" ? <Status /> : tab === "accounts" ? <Accounts /> : tab === "files" ? <Files /> : <ReviewList key={tab} status={tab} />}
    </div>
  );
}

// ---------- public quizzes ----------

function ReviewList({ status }: { status: ReviewStatus }) {
  const [rows, setRows] = useState<AdminQuizRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = () => api.admin.quizzes(status).then(setRows, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, [status]);

  if (error) return <p className="error">{error}</p>;
  if (!rows) return <p className="muted">Loading…</p>;
  if (!rows.length) {
    return <p className="muted">{status === "pending" ? "Nothing is waiting for approval." : status === "approved" ? "No quizzes are listed yet." : "No quizzes were turned down."}</p>;
  }
  return (
    <div className="stack">
      {rows.map((q) => (
        <div key={q.id} className="card stack">
          <div className="quiz-list-row">
            <div>
              <strong>{q.title}</strong>{" "}
              <span className="muted meta">
                {q.questionCount} {q.questionCount === 1 ? "question" : "questions"} · by {q.owner ?? "nobody (made before accounts)"} · saved {new Date(q.updatedAt).toLocaleString()}
              </span>
              {q.description && <div className="muted">{q.description}</div>}
              {q.note && <div className="muted">Note to the owner: <em>{q.note}</em></div>}
            </div>
            <button onClick={() => setOpen(open === q.id ? null : q.id)} aria-expanded={open === q.id}>
              {open === q.id ? "Close" : "Review"}
            </button>
          </div>
          {q.flags.length > 0 && <Flags flags={q.flags} />}
          {open === q.id && (
            <QuizReader
              id={q.id}
              status={status}
              onDone={() => {
                setOpen(null);
                load();
              }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function Flags({ flags }: { flags: AdminQuizRow["flags"] }) {
  return (
    <div className="admin-flags" role="note">
      <strong>⚠ Words to check:</strong>
      <ul>
        {flags.map((f, i) => (
          <li key={i}>
            {f.where}: {f.words.join(", ")}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The whole quiz as text with its pictures, then approve or turn down. */
function QuizReader({ id, status, onDone }: { id: string; status: ReviewStatus; onDone: () => void }) {
  const [data, setData] = useState<AdminQuizPayload | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    api.admin.quiz(id).then(setData, (e) => setError(e.message));
  }, [id]);

  const decide = async (approve: boolean) => {
    setBusy(true);
    setError("");
    try {
      await api.admin.review(id, approve, note);
      onDone();
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  /** Takes a file out of the quiz (e.g. after a copyright notice); the owner sees the reason. */
  const removeFile = async (mediaId: string, name: string) => {
    const reason = prompt(`Remove "${name}" from this quiz? The owner will see this reason:`, "Removed after a copyright notice.");
    if (!reason?.trim()) return;
    try {
      await api.admin.removeMedia(mediaId, reason.trim());
      setData(await api.admin.quiz(id));
    } catch (e: any) {
      setError(e.message);
    }
  };

  if (error && !data) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  const { quiz } = data;
  const files = data.media.filter((m) => !m.mimeType.startsWith("image/"));
  return (
    <div className="admin-reader stack">
      {quiz.theme.lobby?.message && <p><strong>Lobby message:</strong> {quiz.theme.lobby.message}</p>}
      <MascotLines title="Mascot" mascot={quiz.theme.mascot} />
      <ol className="admin-questions">
        {quiz.questions.map((q, i) => {
          const seg = quiz.segments.find((s) => s.start === i && s.count > 0);
          return (
            <li key={q.id}>
              {seg && <div className="admin-segment">Segment: {seg.name}{seg.description ? ` — ${seg.description}` : ""}</div>}
              {seg && <MascotLines title="Mascot in this segment" mascot={seg.theme?.mascot} />}
              <div><CodeText text={q.text} /></div>
              {q.selectAll && (
                <div className="muted">
                  Select all correct answers (scoring: {q.scoring ?? "exact"}){q.options.some((o) => o.isCorrect) ? "" : " — none is correct"}
                </div>
              )}
              {q.mediaId && <MediaPreview id={q.mediaId} kind={q.mediaKind} />}
              <ul>
                {q.options.map((o) => (
                  <li key={o.id} className={o.isCorrect ? "correct" : ""}>
                    {o.isCorrect ? "✔ " : ""}
                    <CodeText text={o.text} />
                    {o.mediaId && <MediaPreview id={o.mediaId} kind="image" />}
                    <ScriptLines title="Mascot when most picked" versions={scriptLines(o.mascot).map((lines) => ({ lines }))} />
                  </li>
                ))}
              </ul>
              <MascotLines title="Mascot on this question" mascot={q.theme?.mascot} />
            </li>
          );
        })}
      </ol>
      {data.media.some((m) => m.mimeType.startsWith("image/")) && (
        <details>
          <summary>All pictures ({data.media.filter((m) => m.mimeType.startsWith("image/")).length})</summary>
          <div className="row">
            {data.media.filter((m) => m.mimeType.startsWith("image/")).map((m) => (
              <figure key={m.id} className="admin-file">
                <img className="admin-thumb" src={m.url} alt={m.originalName} />
                <button className="danger" onClick={() => removeFile(m.id, m.originalName)}>Remove</button>
              </figure>
            ))}
          </div>
        </details>
      )}
      {files.length > 0 && (
        <details>
          <summary>Music, videos, fonts and 3D models ({files.length})</summary>
          <ul>
            {files.map((m) => (
              <li key={m.id}>
                <a href={m.url} target="_blank" rel="noreferrer">{m.originalName}</a> <span className="muted">({m.mimeType}, {megabytes(m.size)})</span>{" "}
                <button className="danger" onClick={() => removeFile(m.id, m.originalName)}>Remove</button>
                {m.mimeType.startsWith("model/") && <MediaPreview id={m.id} kind="model" />}
              </li>
            ))}
          </ul>
        </details>
      )}
      <Field label="Note to the owner if you turn it down (optional)">
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Please remove the song in question 3" />
      </Field>
      <div className="row">
        {status !== "approved" && <button className="primary" disabled={busy} onClick={() => decide(true)}>Approve and list</button>}
        {status !== "rejected" && <button className="danger" disabled={busy} onClick={() => decide(false)}>{status === "approved" ? "Remove from the list" : "Turn down"}</button>}
        {error && <span className="error">{error}</span>}
      </div>
    </div>
  );
}

const MOMENT_NAMES: Record<MascotMoment | FinaleMoment, string> = {
  lobby: "Lobby",
  teams: "Team reveal",
  intro: "Segment title",
  question: "Question",
  right: "Right answer",
  wrong: "Wrong answer",
  noAnswer: "Nobody answered",
  leaderboard: "Leaderboard",
  elimination: "Elimination",
  final: "Final results",
  tie: "Final results, tie",
  close: "Final results, close win",
  runaway: "Final results, runaway win",
  range: "Final results, score range",
};

/** What the mascot says, in order; each version of a moment on its own row. */
function MascotLines({ title, mascot }: { title: string; mascot: MascotOverride | null | undefined }) {
  return <ScriptLines title={title} versions={mascotLines(mascot).map((v) => ({ name: MOMENT_NAMES[v.moment], lines: v.lines }))} />;
}

/** The mascot's lines, one item per version; nothing when there are none. */
function ScriptLines({ title, versions }: { title: string; versions: { name?: string; lines: string[] }[] }) {
  if (!versions.length) return null;
  return (
    <div className="admin-mascot">
      <strong>{title}:</strong>
      <ul>
        {versions.map((v, i) => (
          <li key={i}>
            {v.name && <span className="muted">{v.name}: </span>}{v.lines.map((line, j) => <span key={j}>{j > 0 && " → "}<bdi>{line}</bdi></span>)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function MediaPreview({ id, kind }: { id: string; kind: string | null }) {
  const url = `/media/${id}`;
  if (kind === "image") return <img className="admin-thumb" src={url} alt="" />;
  if (kind === "video") return <video className="admin-thumb" src={url} controls preload="none" />;
  if (kind === "audio") return <audio src={url} controls preload="none" />;
  if (kind === "model") return <div className="admin-thumb model-thumb"><MascotModel url={url} /></div>;
  return null;
}

// ---------- files (copyright notices) ----------

/** The file id from a /media/… address (or the id itself). */
function mediaIdFrom(text: string): string {
  const t = text.trim();
  const m = t.match(/\/media\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : t.replace(/[^A-Za-z0-9_-]/g, "");
}

function Files() {
  const [address, setAddress] = useState("");
  const [found, setFound] = useState<AdminMediaLookup | null>(null);
  const [reason, setReason] = useState("Removed after a copyright notice.");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const look = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMessage("");
    setFound(null);
    const id = mediaIdFrom(address);
    if (!id) return setError("Paste a file address (it contains /media/) or its id.");
    try {
      setFound(await api.admin.media(id));
    } catch (err: any) {
      setError(err.message);
    }
  };
  const remove = async () => {
    if (!found) return;
    setBusy(true);
    setError("");
    try {
      await api.admin.removeMedia(found.media.id, reason.trim());
      setMessage(`Removed "${found.media.originalName}" from "${found.quiz.title}". Its owner sees the reason in the editor.`);
      setFound(null);
      setAddress("");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <p className="muted">For a copyright notice or another complaint about a file: paste its address (for example https://…/media/abc123) to see where it's used, then remove it with a reason the quiz's owner will see.</p>
      <form className="row" onSubmit={look}>
        <Field label="File address or id" style={{ flex: 1, minWidth: "16em" }}>
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://…/media/…" />
        </Field>
        <button type="submit">Find</button>
      </form>
      {error && <p className="error">{error}</p>}
      {message && <p role="status">{message}</p>}
      {found && (
        <div className="card stack">
          <div>
            <strong>{found.media.originalName}</strong>{" "}
            <span className="muted">({found.media.mimeType}, {megabytes(found.media.size)}, uploaded {new Date(found.media.createdAt).toLocaleDateString()})</span>
          </div>
          <MediaPreview id={found.media.id} kind={found.media.mimeType.split("/")[0]} />
          <div className="muted">
            In "{found.quiz.title}" by {found.quiz.owner ?? "nobody (made before accounts)"}{found.quiz.isPublic ? ", marked public" : ""}.
          </div>
          <Field label="Reason shown to the owner">
            <input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="row">
            <button className="danger" disabled={busy || !reason.trim()} onClick={remove}>Remove this file</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------- accounts ----------

/** How long ago, roughly ("3 h 5 min"). */
function duration(sec: number): string {
  const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}
const since = (iso: string) => duration(Math.max(0, (Date.now() - Date.parse(iso)) / 1000));

/** The server's health and live games, refreshed every few seconds while open. */
function Status() {
  const [s, setS] = useState<AdminStatus | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let on = true;
    const load = () => api.admin.status().then((d) => { if (on) { setS(d); setError(""); } }, (e) => on && setError(e.message));
    load();
    const t = setInterval(load, 5000);
    return () => { on = false; clearInterval(t); };
  }, []);
  if (!s) return error ? <p className="error">{error}</p> : <p className="muted">Loading…</p>;
  const ok = (good: boolean, text: string) => <span className={`status-pill ${good ? "good" : "bad"}`}>{text}</span>;
  return (
    <div className="stack">
      {error && <p className="error" role="alert">Can't reach the server: {error}</p>}
      <div className="status-grid">
        <div className="card"><h3>Server</h3><p>Up {duration(s.uptimeSec)}</p><p className="muted">Version {s.release} · Node {s.node}</p></div>
        <div className="card"><h3>Memory</h3><p>{s.memory.rssMb} MB used ({s.memory.heapMb} MB heap)</p><p className="muted">Machine: {s.memory.systemFreeMb} of {s.memory.systemTotalMb} MB free</p></div>
        <div className="card"><h3>CPU</h3><p>{Math.round(s.cpu.process * 100)}% of one core</p><p className="muted">Load {s.cpu.load1} on {s.cpu.cores} cores</p></div>
        <div className="card"><h3>Database</h3><p>{ok(s.database.ok, s.database.ok ? "OK" : "Down")}</p><p className="muted">{s.database.ms !== null && `${s.database.ms} ms`}</p></div>
        <div className="card">
          <h3>Redis</h3>
          <p>{s.redis.on ? ok(s.redis.ok, s.redis.ok ? "OK" : "Down") : <span className="status-pill">Off</span>}</p>
          <p className="muted">{!s.redis.on ? "Games end if the server restarts" : s.redis.lastSaveAt ? `Last save ${since(s.redis.lastSaveAt)} ago` : "Nothing saved yet"}</p>
        </div>
        <div className="card"><h3>Error reports</h3><p>{s.sentry ? ok(true, "Sentry on") : <span className="status-pill">Off</span>}</p></div>
      </div>

      <h2>Live games ({s.games.length}) · {s.players} players</h2>
      {s.games.length === 0 ? <p className="muted">No games right now.</p> : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr><th scope="col">Code</th><th scope="col">Quiz</th><th scope="col">Stage</th><th scope="col">Players</th><th scope="col">Host</th><th scope="col">Running</th></tr>
            </thead>
            <tbody>
              {s.games.map((g) => (
                <tr key={g.code}>
                  <td><code>{g.code}</code></td>
                  <td><bdi>{g.quizTitle}</bdi>{g.solo && " (solo)"}</td>
                  <td>{g.phase}</td>
                  <td>{g.connected} of {g.players} connected</td>
                  <td>{ok(g.hostConnected, g.hostConnected ? "Connected" : "Away")} {g.signedIn ? "signed in" : "guest"}</td>
                  <td>{g.startedAt ? since(g.startedAt) : "In the lobby"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2>Recent errors</h2>
      {s.errors.length === 0 ? <p className="muted">None since the server started.</p> : (
        <ul className="status-errors">
          {s.errors.map((e, i) => (
            <li key={i}><span className="muted">{since(e.at)} ago</span> <code>{e.event}</code> {e.message}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Accounts() {
  const [data, setData] = useState<AdminUsersResponse | null>(null);
  const [error, setError] = useState("");
  const load = () => api.admin.users().then(setData, (e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  if (error && !data) return <p className="error">{error}</p>;
  if (!data) return <p className="muted">Loading…</p>;
  const change = async (u: AdminUserRow, patch: AdminUserPatch) => {
    setError("");
    try {
      await api.admin.setUser(u.id, patch);
      await load();
    } catch (e: any) {
      setError(e.message);
    }
  };
  const d = data.defaults;
  return (
    <div className="stack">
      <p className="muted">
        Leave a limit empty for the free default ({d.quizLimit} quizzes, {d.storageLimitMb} MB of files, {d.liveGameLimit} games at once). "No caps" lifts all three.
      </p>
      {error && <p className="error">{error}</p>}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col">Quizzes</th>
              <th scope="col">Files</th>
              <th scope="col">Live games</th>
              <th scope="col">No caps</th>
              <th scope="col">Admin</th>
              <th scope="col">Last sign-in</th>
            </tr>
          </thead>
          <tbody>
            {data.users.map((u) => (
              <tr key={u.id}>
                <th scope="row">
                  {u.avatarUrl && <img className="admin-avatar" src={u.avatarUrl} alt="" />} {u.login}
                  {u.name && u.name !== u.login && <div className="muted meta">{u.name}</div>}
                </th>
                <td>
                  {u.quizCount} of <LimitInput label={`Quiz limit for ${u.login}`} value={u.quizLimit} fallback={d.quizLimit} disabled={u.unlimited} onSave={(v) => change(u, { quizLimit: v })} />
                </td>
                <td>
                  {megabytes(u.storageUsed)} of <LimitInput label={`File limit in MB for ${u.login}`} value={u.storageLimitMb} fallback={d.storageLimitMb} disabled={u.unlimited} onSave={(v) => change(u, { storageLimitMb: v })} />{u.unlimited ? "" : " MB"}
                </td>
                <td>
                  {u.liveGames} of <LimitInput label={`Live game limit for ${u.login}`} value={u.liveGameLimit} fallback={d.liveGameLimit} disabled={u.unlimited} onSave={(v) => change(u, { liveGameLimit: v })} />
                </td>
                <td>
                  <input type="checkbox" aria-label={`No caps for ${u.login}`} checked={u.unlimited} onChange={(e) => change(u, { unlimited: e.target.checked })} />
                </td>
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${u.login} is an admin`}
                    checked={u.isAdmin}
                    onChange={(e) => {
                      if (!e.target.checked || confirm(`Make ${u.login} an admin? They can approve public quizzes and change every account's limits.`)) change(u, { isAdmin: e.target.checked });
                    }}
                  />
                </td>
                <td className="muted">{new Date(u.lastLoginAt).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** A limit: empty = the free default (shown as the placeholder). Saves when the field loses focus or on Enter. */
function LimitInput({ label, value, fallback, disabled, onSave }: { label: string; value: number | null; fallback: number; disabled: boolean; onSave: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => setText(value === null ? "" : String(value)), [value]);
  const commit = () => {
    const v = text.trim() === "" ? null : Number(text);
    if (v !== null && (!Number.isInteger(v) || v < 0)) return setText(value === null ? "" : String(value));
    if (v !== value) onSave(v);
  };
  if (disabled) return <span>∞</span>;
  return (
    <input
      className="admin-limit"
      inputMode="numeric"
      aria-label={label}
      value={text}
      placeholder={String(fallback)}
      onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ""))}
      onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}
