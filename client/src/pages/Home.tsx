import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { signInUrl, signOut, useMe } from "../lib";
import LandingDemo from "../components/LandingDemo";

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
      <div className="account" ref={box}>
        <button className="account-signin" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {me.github ? "Sign in" : "Sign in (dev)"}
        </button>
        {open && (
          <div className="account-menu account-signin-menu">
            <a className="btn primary" href={me.github ? signInUrl() : `/api/auth/dev?return=${encodeURIComponent(window.location.pathname)}`}>
              {me.github ? "Continue with GitHub" : "Sign in (dev)"}
            </a>
            <SignInTerms />
          </div>
        )}
      </div>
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
          <Link to="/reports" onClick={() => setOpen(false)}>Reports</Link>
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

/** Shown beside every way of signing in. */
export function SignInTerms() {
  return (
    <p className="muted sign-in-terms">
      By signing in, you agree to the <Link to="/terms">Terms of Service</Link> and <Link to="/privacy">Privacy Policy</Link>.
    </p>
  );
}

/** Bytes as "12.3 MB". */
export function megabytes(bytes: number) {
  const mb = bytes / 1024 / 1024;
  return `${mb < 10 && mb > 0 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

const STEPS = [
  { icon: "✏️", title: "Create", text: "Write your questions, add pictures, clips and music, and pick a look. Sign in with GitHub to keep quizzes online, or keep one on this device without an account." },
  { icon: "📽️", title: "Host", text: "Open a room on the projector or a shared screen. A room code and QR code appear in the lobby." },
  { icon: "📱", title: "Play", text: "Everyone joins from their phone's browser. No app and no account, just the code and a name." },
];

const FEATURES = [
  { icon: "🧩", title: "Rounds", text: "Group questions into segments with their own title screen, points multiplier, music and look." },
  { icon: "⚔️", title: "Battle Royale", text: "Knock players out between rounds by rank, score or percentage until the finalists remain." },
  { icon: "👥", title: "Teams", text: "Split the room into teams automatically or let players choose; team scores show beside the players'." },
  { icon: "🎵", title: "Music", text: "A track for every screen, crossfading as the game moves on, overridable per round and question." },
  { icon: "🎨", title: "Themes", text: "Colors, fonts, falling pictures, patterns and celebrations, with ready-made presets." },
  { icon: "🖼️", title: "Pictures and clips", text: "Pictures, videos and audio clips on questions and answers. The timer can wait for a clip to end." },
  { icon: "🔥", title: "Streaks and speed", text: "Faster answers earn more, and answers in a row build a streak bonus." },
  { icon: "✎", title: "Fix on the fly", text: "Accept another answer or void a question mid-game, and jump to any question or round." },
  { icon: "🙋", title: "Solo play", text: "Nobody joined? Play through the quiz yourself on the big screen." },
];

const USES = [
  { icon: "🏫", title: "Classrooms", text: "Review a lesson with the whole class answering from their phones." },
  { icon: "🏢", title: "Company events", text: "Onboarding, training check-ins and team-building games." },
  { icon: "🎉", title: "Parties and family", text: "Birthdays, holidays and game nights on the living-room TV." },
  { icon: "🍻", title: "Trivia nights", text: "Rounds, music and a leaderboard on the big screen for a pub or club." },
];

/** Room code box: players who typed the address instead of scanning the QR code get in from here. */
function JoinBox() {
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  return (
    <form
      className="landing-join"
      onSubmit={(e) => {
        e.preventDefault();
        navigate(code.trim() ? `/play?code=${encodeURIComponent(code.trim().toUpperCase())}` : "/play");
      }}
    >
      <label htmlFor="landing-code">Got a code?</label>
      <input id="landing-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Room code" autoComplete="off" autoCapitalize="characters" maxLength={12} />
      <button className="primary" type="submit">Join</button>
    </form>
  );
}

function Cards({ items, className }: { items: { icon: string; title: string; text: string }[]; className: string }) {
  return (
    <ul className={className}>
      {items.map((x) => (
        <li key={x.title} className="card">
          <span className="landing-icon" aria-hidden="true">{x.icon}</span>
          <h3>{x.title}</h3>
          <p className="muted">{x.text}</p>
        </li>
      ))}
    </ul>
  );
}

export default function Home() {
  return (
    <div className="page landing">
      <TopBar />
      <section className="landing-hero">
        <div className="landing-hero-text">
          <h1>Quiz night for the whole room</h1>
          <p className="landing-lead">One big screen, everyone playing from their phone. Build a quiz with music, pictures and rounds, then run it live.</p>
          <JoinBox />
          <div className="row landing-ctas">
            <Link to="/create" className="btn primary big">Create a quiz</Link>
            <Link to="/host" className="btn big">Host a game</Link>
          </div>
        </div>
        <LandingDemo />
      </section>

      <section aria-labelledby="how">
        <h2 id="how">How it works</h2>
        <ol className="landing-steps">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card">
              <span className="landing-step-number" aria-hidden="true">{i + 1}</span>
              <span className="landing-icon" aria-hidden="true">{s.icon}</span>
              <h3>{s.title}</h3>
              <p className="muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="features">
        <h2 id="features">What's in it</h2>
        <Cards items={FEATURES} className="landing-grid" />
      </section>

      <section aria-labelledby="uses">
        <h2 id="uses">Made for</h2>
        <Cards items={USES} className="landing-grid" />
      </section>

      <section className="landing-cta card">
        <h2>Ready when you are</h2>
        <div className="row">
          <Link to="/create" className="btn primary big">Create a quiz</Link>
          <Link to="/host" className="btn big">Host a game</Link>
          <Link to="/play" className="btn big">Join a game</Link>
        </div>
      </section>

      <footer className="landing-footer muted">
        <span>Made by NightScript</span>
        <Link to="/terms">Terms</Link>
        <Link to="/privacy">Privacy</Link>
        <Link to="/copyright">Copyright</Link>
        <a href="https://github.com/NightScript370/AudQuiz" target="_blank" rel="noreferrer">GitHub</a>
      </footer>
    </div>
  );
}
