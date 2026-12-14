import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { signInUrl, signOut, useMe } from "../lib";

export function TopBar({ children }: { children?: React.ReactNode }) {
  return (
    <div className="topbar">
      <Link to="/" className="logo">
        Aud<span>Quiz</span>
      </Link>
      <div className="spacer" />
      {children}
      <AccountChip />
    </div>
  );
}

/** Sign in with GitHub, or the signed-in account with a small menu. */
function AccountChip() {
  const me = useMe();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  if (!me) return null;
  const user = me.user;
  if (!user) {
    if (!me.github && !me.devLogin) return null;
    return (
      <a className="btn account-signin" href={me.github ? signInUrl() : `/api/auth/dev?return=${encodeURIComponent(window.location.pathname)}`}>
        {me.github ? "Sign in with GitHub" : "Sign in (dev)"}
      </a>
    );
  }
  return (
    <div className="account" ref={box}>
      <button className="account-chip" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : <span className="account-initial">{user.login.slice(0, 1).toUpperCase()}</span>}
        <span>{user.login}</span>
      </button>
      {open && (
        <div className="account-menu">
          <div className="muted">
            {user.quizLimit === null ? `${user.quizCount} quizzes` : `${user.quizCount} of ${user.quizLimit} quizzes`}
            <br />
            {user.storageLimit === null ? `${megabytes(user.storageUsed)} of files` : `${megabytes(user.storageUsed)} of ${megabytes(user.storageLimit)} of files`}
          </div>
          <Link to="/create" onClick={() => setOpen(false)}>My quizzes</Link>
          {user.isAdmin && <Link to="/admin" onClick={() => setOpen(false)}>Admin</Link>}
          <button
            onClick={async () => {
              setOpen(false);
              await signOut();
              navigate("/");
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

/** Bytes as "12.3 MB". */
export function megabytes(bytes: number) {
  const mb = bytes / 1024 / 1024;
  return `${mb < 10 && mb > 0 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

export default function Home() {
  return (
    <div className="page">
      <TopBar />
      <div className="home-hero">
        <h1>
          Aud<span style={{ color: "var(--brand-2)" }}>Quiz</span>
        </h1>
        <p className="muted">Live quizzes for a room full of people: one big screen, everyone plays from their phone.</p>
      </div>
      <div className="home-choices">
        <Link to="/play" className="card">
          <h2>🎮 Join a game</h2>
          <p className="muted">Enter the room code shown on the big screen.</p>
        </Link>
        <Link to="/host" className="card">
          <h2>📽️ Host a game</h2>
          <p className="muted">Pick a quiz and run it on the projector.</p>
        </Link>
        <Link to="/create" className="card">
          <h2>✏️ My quizzes</h2>
          <p className="muted">Create and edit quizzes: questions, music, themes and transitions.</p>
        </Link>
      </div>
    </div>
  );
}
