import { Link } from "react-router-dom";

export function TopBar({ children }: { children?: React.ReactNode }) {
  return (
    <div className="topbar">
      <Link to="/" className="logo">
        Aud<span>Quiz</span>
      </Link>
      <div className="spacer" />
      {children}
    </div>
  );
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
          <h2>✏️ Create a quiz</h2>
          <p className="muted">Write questions, add music, themes and transitions.</p>
        </Link>
      </div>
    </div>
  );
}
