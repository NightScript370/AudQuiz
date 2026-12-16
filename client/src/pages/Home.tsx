import { useEffect, useRef, useState } from "react";
import Field from "../components/Field";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { signInUrl, signOut, useMe } from "../lib";
import LandingDemo from "../components/LandingDemo";
import { LanguageMenu, useT } from "../i18n";

export function TopBar({ children }: { children?: React.ReactNode }) {
  const t = useT();
  // Jumps keyboard and screen reader users past the bar to what follows it.
  const skip = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const next = e.currentTarget.closest(".topbar")?.nextElementSibling as HTMLElement | null;
    if (!next) return;
    e.preventDefault();
    next.tabIndex = -1;
    next.focus();
  };
  return (
    <header className="topbar">
      <a href="#" className="skip-link" onClick={skip}>{t.common.skipToContent}</a>
      <Link to="/" className="logo" aria-label="AudQuiz">
        Aud<span>Quiz</span>
      </Link>
      <SiteNav />
      <div className="spacer" />
      {children}
      <LanguageMenu />
      <AccountChip />
    </header>
  );
}

/** The main places, in the top bar; a bottom bar on phones. */
function SiteNav() {
  const t = useT();
  const me = useMe();
  const items = [
    { to: "/play", icon: "🎮", label: t.common.join },
    { to: "/host", icon: "📽️", label: t.common.host },
    { to: "/create", icon: "📚", label: t.account.myQuizzes },
    ...(me?.user ? [{ to: "/reports", icon: "📊", label: t.account.reports }] : []),
  ];
  return (
    <nav className="site-nav" aria-label={t.common.mainNav} data-reveal="">
      {items.map((x) => (
        <NavLink key={x.to} to={x.to}>
          <span className="nav-icon" aria-hidden="true">{x.icon}</span>
          {x.label}
        </NavLink>
      ))}
    </nav>
  );
}

/** Sign in with GitHub, or the signed-in account with a small menu. */
function AccountChip() {
  const me = useMe();
  const t = useT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    // Escape closes the menu and puts focus back on its button.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      box.current?.querySelector<HTMLButtonElement>("button")?.focus();
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  if (!me) return null;
  const user = me.user;
  if (!user) {
    if (!me.github && !me.devLogin) return null;
    return (
      <div className="account" ref={box}>
        <button className="account-signin" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {me.github ? t.account.signIn : t.account.signInDev}
        </button>
        {open && (
          <div className="account-menu account-signin-menu">
            <a className="btn primary" href={me.github ? signInUrl() : `/api/auth/dev?return=${encodeURIComponent(window.location.pathname)}`}>
              {me.github ? t.account.continueGithub : t.account.signInDev}
            </a>
            <SignInTerms />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="account" ref={box}>
      <button className="account-chip" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label={`${user.login} — ${t.account.menu}`}>
        {user.avatarUrl ? <img src={user.avatarUrl} alt="" /> : <span className="account-initial">{user.login.slice(0, 1).toUpperCase()}</span>}
        <span>{user.login}</span>
      </button>
      {open && (
        <div className="account-menu" data-reveal="">
          <div className="muted">
            {t.account.quizCount(user.quizCount, user.quizLimit)}
            <br />
            {t.account.storage(megabytes(user.storageUsed), user.storageLimit === null ? null : megabytes(user.storageLimit))}
          </div>
          {user.isAdmin && <Link to="/admin" onClick={() => setOpen(false)}>{t.account.admin}</Link>}
          <button
            onClick={async () => {
              setOpen(false);
              await signOut();
              navigate("/");
            }}
          >
            {t.account.signOut}
          </button>
        </div>
      )}
    </div>
  );
}

/** Shown beside every way of signing in. */
export function SignInTerms() {
  const t = useT().account;
  return (
    <p className="muted sign-in-terms">
      {t.termsBefore}<Link to="/terms">{t.terms}</Link>{t.and}<Link to="/privacy">{t.privacy}</Link>{t.termsAfter}
    </p>
  );
}

/** Bytes as "12.3 MB". */
export function megabytes(bytes: number) {
  const mb = bytes / 1024 / 1024;
  return `${mb < 10 && mb > 0 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** Room code box: players who typed the address instead of scanning the QR code get in from here. */
function JoinBox() {
  const navigate = useNavigate();
  const all = useT();
  const t = all.home;
  const [code, setCode] = useState("");
  return (
    <form
      className="landing-join"
      onSubmit={(e) => {
        e.preventDefault();
        navigate(code.trim() ? `/play?code=${encodeURIComponent(code.trim().toUpperCase())}` : "/play");
      }}
    >
      <Field label={t.roomCode}>
        <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} autoComplete="off" autoCapitalize="characters" maxLength={12} />
      </Field>
      <button className="primary" type="submit">{all.common.join}</button>
    </form>
  );
}

function Item({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <li>
      <span className="landing-icon" aria-hidden="true">{icon}</span>
      <h3>{title}</h3>
      <p className="muted">{text}</p>
    </li>
  );
}

export default function Home() {
  const t = useT().home;
  return (
    <div className="page landing">
      <TopBar />
      <section className="landing-hero">
        <div className="landing-hero-text">
          <h1>{t.heroTitle}</h1>
          <p className="landing-lead">{t.heroLead}</p>
          <JoinBox />
          <div className="row landing-ctas" data-reveal="">
            <Link to="/host" className="btn big">{t.host}</Link>
            <Link to="/create" className="btn big">{t.create}</Link>
          </div>
        </div>
        <LandingDemo />
      </section>

      <section className="landing-overview card" aria-labelledby="features">
        <h2 id="features">{t.whatsInIt}</h2>
        <ol className="landing-steps" aria-label={t.howItWorks}>
          {t.steps.map((s) => <Item key={s.title} {...s} />)}
        </ol>
        <ul className="landing-grid">
          {t.features.map((f) => <Item key={f.title} {...f} />)}
        </ul>
        <div className="landing-uses">
          <strong>{t.madeFor}</strong>
          <ul className="landing-uses">
            {t.uses.map((u) => <li key={u.title} title={u.text}>{u.icon} {u.title}</li>)}
          </ul>
        </div>
      </section>

      <section className="landing-cta card">
        <h2>{t.ready}</h2>
        <div className="row" data-reveal="">
          <Link to="/create" className="btn primary big">{t.create}</Link>
          <Link to="/host" className="btn big">{t.host}</Link>
          <Link to="/play" className="btn big">{t.join}</Link>
        </div>
      </section>

      <footer className="landing-footer muted">
        <span>{t.madeBy}</span>
        <Link to="/terms">{t.footerTerms}</Link>
        <Link to="/privacy">{t.footerPrivacy}</Link>
        <Link to="/copyright">{t.footerCopyright}</Link>
        <Link to="/accessibility">{t.footerAccessibility}</Link>
        <a href="https://github.com/NightScript370/AudQuiz" target="_blank" rel="noreferrer">GitHub</a>
      </footer>
    </div>
  );
}
